const fs = require('fs');
const {
  normalizeName, normalizeEmail, normalizePhone,
  normalizeLocation, normalizeDate, normalizeSkill,
  normalizeYearsExperience
} = require('../normalizers');

// ─────────────────────────────────────────────
// Section splitter
// Detects common resume section headers
// ─────────────────────────────────────────────

const SECTION_PATTERNS = {
  contact:    /^(contact|personal\s+info|about\s+me)/i,
  summary:    /^(summary|objective|profile|about|overview|professional\s+summary)/i,
  skills:     /^(skills|technical\s+skills|technologies|tech\s+stack|competencies|expertise|tools)/i,
  experience: /^(experience|work\s+experience|employment|work\s+history|professional\s+experience|career)/i,
  education:  /^(education|academic|qualification|degrees?)/i,
  projects:   /^(projects?|personal\s+projects?|side\s+projects?)/i,
  links:      /^(links?|profiles?|social|online)/i,
};

/**
 * Split raw text into labeled sections
 * Returns: { sectionName: textContent, ... }
 */
function splitIntoSections(text) {
  const lines = text.split('\n');
  const sections = { _header: [] }; // _header = everything before first section
  let currentSection = '_header';

  for (const line of lines) {
    const trimmed = line.trim();

    // Check if this line is a section header
    // Heuristics: short line, ALL CAPS or ends with ':', or matches known pattern
    const isHeader = trimmed.length > 0 && trimmed.length < 50 && (
      /^[A-Z\s]+$/.test(trimmed) ||       // ALL CAPS
      trimmed.endsWith(':') ||              // Ends with colon
      Object.values(SECTION_PATTERNS).some(p => p.test(trimmed))
    );

    if (isHeader) {
      const matchedSection = Object.entries(SECTION_PATTERNS)
        .find(([, pattern]) => pattern.test(trimmed));
      currentSection = matchedSection ? matchedSection[0] : trimmed.toLowerCase().replace(/\W+/g, '_');
      if (!sections[currentSection]) sections[currentSection] = [];
    } else {
      if (!sections[currentSection]) sections[currentSection] = [];
      sections[currentSection].push(line);
    }
  }

  // Join each section's lines back to text
  const result = {};
  for (const [key, lines] of Object.entries(sections)) {
    result[key] = lines.join('\n').trim();
  }
  return result;
}

// ─────────────────────────────────────────────
// Individual field extractors
// ─────────────────────────────────────────────

/** Extract email addresses from any text */
function extractEmails(text) {
  const matches = text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g) || [];
  return matches.map(e => normalizeEmail(e)).filter(Boolean);
}

/** Extract phone numbers from any text */
function extractPhones(text) {
  // Match common phone formats
  const matches = text.match(/(\+?[\d][\d\s\-().]{7,16}[\d])/g) || [];
  return matches
    .map(p => normalizePhone(p))
    .filter(Boolean)
    .filter(p => p.confidence > 0.5);
}

/** Try to extract candidate name from the very top of a resume */
function extractNameFromHeader(headerText) {
  if (!headerText) return null;
  const lines = headerText.split('\n').map(l => l.trim()).filter(Boolean);

  // The name is usually the very first non-empty line
  // Filter out lines that look like emails, phones, or URLs
  for (const line of lines.slice(0, 5)) {
    const isEmail = /[@]/.test(line);
    const isPhone = /^[\d\s\+\-().]+$/.test(line);
    const isUrl   = /https?:\/\/|www\./.test(line);
    const tooLong = line.length > 50;
    const hasNumbers = /\d{4,}/.test(line);

    if (!isEmail && !isPhone && !isUrl && !tooLong && !hasNumbers) {
      // Looks like a name - validate: 2-4 words, alphabetic
      const words = line.split(/\s+/);
      if (words.length >= 2 && words.length <= 4 && words.every(w => /^[a-zA-Z.\-']+$/.test(w))) {
        return normalizeName(line);
      }
    }
  }
  return null;
}

/** Extract GitHub/LinkedIn links from any text */
function extractLinks(text) {
  const links = {};

  const githubMatch = text.match(/https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9\-]+)/i);
  if (githubMatch) links.github = githubMatch[0];

  const linkedinMatch = text.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/([a-zA-Z0-9\-]+)/i);
  if (linkedinMatch) links.linkedin = linkedinMatch[0];

  const portfolioMatch = text.match(/https?:\/\/(?!github|linkedin)[^\s,]+/i);
  if (portfolioMatch) links.portfolio = portfolioMatch[0];

  return Object.keys(links).length > 0 ? links : null;
}

/** Extract skills from skills section text */
function extractSkills(text, sourceName) {
  if (!text) return [];

  // Skills are usually comma/bullet/pipe separated
  const cleaned = text
    .replace(/[•\-\*▪►]/g, ',')   // bullets → commas
    .replace(/\n/g, ',')           // newlines → commas
    .replace(/\s{2,}/g, ' ');

  const parts = cleaned.split(/[,;|\/]/).map(s => s.trim()).filter(s => s.length > 1 && s.length < 40);

  return parts.map(s => {
    const n = normalizeSkill(s);
    if (!n) return null;
    return {
      value: { name: n.value, confidence: n.confidence * 0.8, sources: [sourceName] },
      confidence: n.confidence * 0.8
    };
  }).filter(Boolean);
}

/**
 * Parse experience section into structured entries
 * Looks for patterns like:
 *   Company Name | Job Title | Jan 2020 – Present
 *   or
 *   Job Title at Company (2020 - 2022)
 */
function extractExperience(text) {
  if (!text) return [];

  const entries = [];
  // Split by blank lines or lines that look like new entries (dates)
  const blocks = text.split(/\n{2,}/).filter(b => b.trim().length > 0);

  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;

    const entry = { company: null, title: null, start: null, end: null, summary: null };

    // Look for dates in the block
    const datePattern = /(\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}|\d{4}[-\/]\d{2}|\d{4})\s*[-–—to]+\s*(\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}|\d{4}[-\/]\d{2}|\d{4}|present|current)/i;

    const dateMatch = block.match(datePattern);
    if (dateMatch) {
      const startNorm = normalizeDate(dateMatch[1]);
      const endNorm   = normalizeDate(dateMatch[2]);
      if (startNorm) entry.start = startNorm.value;
      if (endNorm)   entry.end   = endNorm.value;
    }

    // First line is usually title or company
    if (lines[0]) {
      // If it contains "at" → "Title at Company"
      const atMatch = lines[0].match(/^(.+?)\s+at\s+(.+)$/i);
      if (atMatch) {
        entry.title   = atMatch[1].trim();
        entry.company = atMatch[2].trim();
      } else {
        entry.title = lines[0];
      }
    }

    // Second line might be company
    if (lines[1] && !entry.company && !lines[1].match(datePattern)) {
      entry.company = lines[1];
    }

    // Summary: rest of lines
    const summaryLines = lines.slice(entry.company ? 2 : 1)
      .filter(l => !l.match(datePattern))
      .join(' ').trim();
    if (summaryLines.length > 10) entry.summary = summaryLines;

    // Only add if we got something meaningful
    if (entry.title || entry.company) {
      entries.push({ value: entry, confidence: 0.65 });
    }
  }

  return entries;
}

/** Parse education section */
function extractEducation(text) {
  if (!text) return [];

  const entries = [];
  const blocks = text.split(/\n{2,}/).filter(b => b.trim().length > 0);

  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;

    const entry = { institution: null, degree: null, field: null, end_year: null };

    // Find year
    const yearMatch = block.match(/\b(19|20)\d{2}\b/);
    if (yearMatch) {
      entry.end_year = yearMatch[0];
    }

    // Degree keywords
    const degreeMatch = block.match(
      /\b(b\.?tech|b\.?e|b\.?sc|b\.?s|m\.?tech|m\.?s|m\.?sc|m\.?b\.?a|ph\.?d|bachelor|master|doctorate|diploma|associate)[^\n,]*/i
    );
    if (degreeMatch) {
      entry.degree = degreeMatch[0].trim();
    }

    // Institution usually the first or second line
    if (lines[0] && lines[0].length < 80) {
      entry.institution = lines[0];
    }

    // Field / major
    const fieldMatch = block.match(/(?:in|of)\s+([A-Za-z\s]+(?:science|engineering|technology|arts|commerce|business|computer))/i);
    if (fieldMatch) entry.field = fieldMatch[1].trim();

    if (entry.institution || entry.degree) {
      entries.push({ value: entry, confidence: 0.7 });
    }
  }

  return entries;
}

/** Extract years of experience from summary section */
function extractYearsExperience(text) {
  if (!text) return null;
  const match = text.match(/(\d+(?:\.\d+)?)\s*\+?\s*years?\s+(?:of\s+)?experience/i);
  if (match) return normalizeYearsExperience(match[1]);
  return null;
}

// ─────────────────────────────────────────────
// Main extractor
// ─────────────────────────────────────────────

/**
 * @param {string} filePath - path to .txt file
 * @param {string} sourceType - 'resume_text' or 'recruiter_notes'
 */
function extractFromText(filePath, sourceType = 'resume_text') {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf-8');
  } catch (err) {
    console.warn(`[TEXT] Could not read ${filePath}: ${err.message}`);
    return null;
  }

  const sections = splitIntoSections(text);
  const allText  = text; // keep full text for global searches

  const partial = {
    _source: sourceType,
    _method: 'regex_parse',
    _raw: { text: text.slice(0, 500) + '...' }, // truncate for storage
    fields: {}
  };

  // ── name (from header) ─────────────────────────────────
  const name = extractNameFromHeader(sections._header || sections.contact || '');
  if (name) partial.fields.full_name = { ...name, confidence: 0.75 };

  // ── emails (anywhere in document) ─────────────────────
  const emails = extractEmails(allText);
  if (emails.length > 0) partial.fields.emails = emails;

  // ── phones (anywhere in document) ─────────────────────
  const phones = extractPhones(allText);
  if (phones.length > 0) partial.fields.phones = phones;

  // ── links (anywhere in document) ──────────────────────
  const links = extractLinks(allText);
  if (links) partial.fields.links = { value: links, confidence: 0.9 };

  // ── headline/summary ───────────────────────────────────
  if (sections.summary) {
    const summaryText = sections.summary.split('\n').slice(0, 3).join(' ').trim();
    if (summaryText.length > 20) {
      partial.fields.headline = { value: summaryText.slice(0, 200), confidence: 0.7 };
    }
  }

  // ── years experience ────────────────────────────────────
  const yoe = extractYearsExperience(sections.summary || sections._header || '');
  if (yoe) partial.fields.years_experience = yoe;

  // ── skills ──────────────────────────────────────────────
  if (sections.skills) {
    const skills = extractSkills(sections.skills, sourceType);
    if (skills.length > 0) partial.fields.skills = skills;
  }

  // ── experience ──────────────────────────────────────────
  if (sections.experience) {
    const exp = extractExperience(sections.experience);
    if (exp.length > 0) partial.fields.experience = exp;
  }

  // ── education ───────────────────────────────────────────
  if (sections.education) {
    const edu = extractEducation(sections.education);
    if (edu.length > 0) partial.fields.education = edu;
  }

  // ── location (from header or contact) ─────────────────
  const locText = sections.contact || sections._header || '';
  // Look for "City, Country" or "City, State, Country" patterns
  const locMatch = locText.match(/([A-Z][a-z]+(?:\s[A-Z][a-z]+)?),\s*([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/);
  if (locMatch) {
    const loc = normalizeLocation(`${locMatch[1]}, ${locMatch[2]}`);
    if (loc) partial.fields.location = loc;
  }

  const fieldCount = Object.keys(partial.fields).length;
  console.log(`[TEXT] Extracted ${fieldCount} fields from ${filePath} (${sourceType})`);
  return partial;
}

module.exports = { extractFromText };