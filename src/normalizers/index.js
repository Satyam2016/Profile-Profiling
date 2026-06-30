/**
 * normalizers/index.js
 * 
 * Pure functions that convert raw messy values into canonical forms.
 * Every function returns { value, confidence } so the caller knows
 * how sure we are. If we can't normalize, we return null (never crash).
 * 
 * WHY pure functions?
 * - Easy to test individually
 * - No side effects - same input always gives same output (deterministic)
 * - Easy to swap/improve one normalizer without touching others
 */

const { SKILL_CANONICAL } = require('../schema');

// ─────────────────────────────────────────────
// PHONE → E.164
// E.164 format: +[country code][number], e.g. +14155552671
// ─────────────────────────────────────────────

/**
 * Strip everything except digits and leading +
 * Then try to detect and build E.164
 * 
 * We handle the most common case (10-digit US/IN numbers)
 * and flag uncertainty for others.
 */
function normalizePhone(raw) {
  if (!raw || typeof raw !== 'string') return null;

  const cleaned = raw.trim().replace(/[\s\-().]/g, '');

  // Already looks like E.164
  if (/^\+\d{7,15}$/.test(cleaned)) {
    return { value: cleaned, confidence: 0.95 };
  }

  // 11 digits starting with 1 — US with country code
  if (/^1\d{10}$/.test(cleaned)) {
    return { value: `+${cleaned}`, confidence: 0.85 };
  }

  // 10 digits starting with common Indian mobile prefixes (6,7,8,9)
  // Check BEFORE generic 10-digit US rule — Indian numbers are common in recruiting data
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return { value: `+91${cleaned}`, confidence: 0.75 };
  }

  // 10 digits — assume US (+1) as fallback
  if (/^\d{10}$/.test(cleaned)) {
    return { value: `+1${cleaned}`, confidence: 0.75 };
  }

  // Has digits but we can't confidently format it
  if (/\d{7,}/.test(cleaned)) {
    return { value: cleaned, confidence: 0.4 };
  }

  return null;
}

// ─────────────────────────────────────────────
// DATE → YYYY-MM
// ─────────────────────────────────────────────

/**
 * Convert various date formats to YYYY-MM
 * Handles: "Jan 2022", "2022-01", "01/2022", "January 2022", "2022"
 */
const MONTH_MAP = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  january: '01', february: '02', march: '03', april: '04', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12'
};

function normalizeDate(raw) {
  if (!raw || typeof raw !== 'string') return null;

  const s = raw.trim().toLowerCase();

  // Already YYYY-MM
  if (/^\d{4}-\d{2}$/.test(s)) return { value: s, confidence: 1.0 };

  // YYYY only
  if (/^\d{4}$/.test(s)) return { value: `${s}-01`, confidence: 0.7 };

  // "Jan 2022" or "January 2022"
  const monthYear = s.match(/^([a-z]+)\s+(\d{4})$/);
  if (monthYear) {
    const month = MONTH_MAP[monthYear[1]];
    if (month) return { value: `${monthYear[2]}-${month}`, confidence: 0.95 };
  }

  // "2022 Jan" or "2022 January"
  const yearMonth = s.match(/^(\d{4})\s+([a-z]+)$/);
  if (yearMonth) {
    const month = MONTH_MAP[yearMonth[2]];
    if (month) return { value: `${yearMonth[1]}-${month}`, confidence: 0.95 };
  }

  // MM/YYYY or MM-YYYY
  const slashFormat = s.match(/^(\d{1,2})[\/\-](\d{4})$/);
  if (slashFormat) {
    const month = slashFormat[1].padStart(2, '0');
    return { value: `${slashFormat[2]}-${month}`, confidence: 0.9 };
  }

  // "Present" or "Current"
  if (s === 'present' || s === 'current' || s === 'now') {
    return { value: 'present', confidence: 1.0 };
  }

  return null;
}

// ─────────────────────────────────────────────
// SKILL → Canonical name
// ─────────────────────────────────────────────

function normalizeSkill(raw) {
  if (!raw || typeof raw !== 'string') return null;

  const lower = raw.trim().toLowerCase();
  const canonical = SKILL_CANONICAL[lower];

  if (canonical) {
    return { value: canonical, confidence: 1.0 };
  }

  // Not in our map, but still a real skill — return title-cased version
  const titleCased = raw.trim().split(' ')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

  return { value: titleCased, confidence: 0.7 };
}

// ─────────────────────────────────────────────
// LOCATION → { city, region, country }
// ─────────────────────────────────────────────

// Country name → ISO-3166 alpha-2
const COUNTRY_CODES = {
  'united states': 'US', 'usa': 'US', 'us': 'US', 'america': 'US',
  'india': 'IN', 'in': 'IN',
  'united kingdom': 'GB', 'uk': 'GB', 'england': 'GB',
  'canada': 'CA', 'ca': 'CA',
  'australia': 'AU', 'au': 'AU',
  'germany': 'DE', 'de': 'DE',
  'france': 'FR', 'fr': 'FR',
  'singapore': 'SG', 'sg': 'SG',
  'uae': 'AE', 'dubai': 'AE',
};

function normalizeLocation(raw) {
  if (!raw || typeof raw !== 'string') return null;

  const parts = raw.split(',').map(p => p.trim());
  const result = { city: null, region: null, country: null };
  let confidence = 0.6;

  if (parts.length === 1) {
    // Could be just a city or country
    const lower = parts[0].toLowerCase();
    if (COUNTRY_CODES[lower]) {
      result.country = COUNTRY_CODES[lower];
      confidence = 0.8;
    } else {
      result.city = parts[0];
    }
  } else if (parts.length === 2) {
    result.city = parts[0];
    const lower = parts[1].toLowerCase();
    result.country = COUNTRY_CODES[lower] || parts[1];
    confidence = 0.8;
  } else if (parts.length >= 3) {
    result.city = parts[0];
    result.region = parts[1];
    const lower = parts[2].toLowerCase();
    result.country = COUNTRY_CODES[lower] || parts[2];
    confidence = 0.9;
  }

  return { value: result, confidence };
}

// ─────────────────────────────────────────────
// EMAIL - basic validation + lowercase
// ─────────────────────────────────────────────

function normalizeEmail(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleaned)) return null;
  return { value: cleaned, confidence: 0.95 };
}

// ─────────────────────────────────────────────
// NAME - trim + title case
// ─────────────────────────────────────────────

function normalizeName(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (cleaned.length < 2) return null;
  // Title case: "john doe" → "John Doe"
  const titled = cleaned.split(' ')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
  return { value: titled, confidence: 0.9 };
}

// ─────────────────────────────────────────────
// YEARS EXPERIENCE - extract number from text
// ─────────────────────────────────────────────

function normalizeYearsExperience(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return { value: raw, confidence: 0.9 };
  if (typeof raw === 'string') {
    const match = raw.match(/(\d+(?:\.\d+)?)/);
    if (match) return { value: parseFloat(match[1]), confidence: 0.8 };
  }
  return null;
}

module.exports = {
  normalizePhone,
  normalizeDate,
  normalizeSkill,
  normalizeLocation,
  normalizeEmail,
  normalizeName,
  normalizeYearsExperience,
  COUNTRY_CODES
};