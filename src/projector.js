
function resolvePath(profile, path) {
  if (!path) return null;

  const parts = path
    .replace(/\[(\d+)\]/g, '.$1')    // "emails[0]" → "emails.0"
    .replace(/\[\]/g, '.__ALL__')     // "skills[].name" → "skills.__ALL__.name"
    .split('.');

  let current = profile;

  for (const part of parts) {
    if (current === null || current === undefined) return null;

    if (part === '__ALL__') {
      // Map remaining path over array elements
      if (!Array.isArray(current)) return null;
      const remaining = parts.slice(parts.indexOf('__ALL__') + 1).join('.');
      return current.map(item => remaining ? resolvePath(item, remaining) : item).filter(v => v !== null);
    }

    current = current[part];
  }

  return current !== undefined ? current : null;
}

const POST_NORMALIZERS = {
  'E164': (v) => {
    if (typeof v === 'string') return v; // already normalized by pipeline
    if (Array.isArray(v)) return v.map(p => typeof p === 'string' ? p : null).filter(Boolean);
    return null;
  },
  'canonical': (v) => {
    // Skills are already canonical from the pipeline
    return v;
  },
  'upper': (v) => {
    if (typeof v === 'string') return v.toUpperCase();
    if (Array.isArray(v)) return v.map(i => typeof i === 'string' ? i.toUpperCase() : i);
    return v;
  },
  'lower': (v) => {
    if (typeof v === 'string') return v.toLowerCase();
    if (Array.isArray(v)) return v.map(i => typeof i === 'string' ? i.toLowerCase() : i);
    return v;
  }
};

// ─────────────────────────────────────────────
// Type coercion
// ─────────────────────────────────────────────

function coerceType(value, type) {
  if (value === null || value === undefined) return null;

  switch (type) {
    case 'string':
      if (Array.isArray(value)) return String(value[0] ?? '');
      return String(value);

    case 'string[]':
      if (Array.isArray(value)) return value.map(String);
      return [String(value)];

    case 'number':
      const n = parseFloat(value);
      return isNaN(n) ? null : n;

    case 'object':
      if (typeof value === 'object' && !Array.isArray(value)) return value;
      return null;

    default:
      return value;
  }
}


const DEFAULT_CONFIG = {
  fields: [
    { path: 'candidate_id' },
    { path: 'full_name' },
    { path: 'emails' },
    { path: 'phones' },
    { path: 'location' },
    { path: 'links' },
    { path: 'headline' },
    { path: 'years_experience' },
    { path: 'skills' },
    { path: 'experience' },
    { path: 'education' },
    { path: 'provenance' },
    { path: 'overall_confidence' }
  ],
  include_confidence: true,
  include_provenance: true,
  on_missing: 'null'
};


function project(canonicalProfile, config = null) {
  const cfg = config || DEFAULT_CONFIG;

  const fields      = cfg.fields        || DEFAULT_CONFIG.fields;
  const onMissing   = cfg.on_missing    ?? 'null';
  const inclConf    = cfg.include_confidence ?? true;
  const inclProv    = cfg.include_provenance ?? true;
  const errors      = [];

  const output = {};

  for (const fieldDef of fields) {
    const outputPath = fieldDef.path;
    const sourcePath = fieldDef.from || fieldDef.path; // "from" is the remapping key
    const required   = fieldDef.required ?? false;
    const normalize  = fieldDef.normalize;
    const type       = fieldDef.type;

    // 1. Resolve value from canonical profile
    let value = resolvePath(canonicalProfile, sourcePath);

    // 2. Apply post-projection normalizer if specified
    if (normalize && POST_NORMALIZERS[normalize] && value !== null) {
      value = POST_NORMALIZERS[normalize](value);
    }

    // 3. Apply type coercion if specified
    if (type && value !== null) {
      value = coerceType(value, type);
    }

    // 4. Handle missing values
    if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
      if (required) {
        if (onMissing === 'error') {
          errors.push(`Required field "${outputPath}" is missing`);
          continue;
        }
      }

      if (onMissing === 'omit') {
        continue;
      }

      // Default: null
      output[outputPath] = null;
      continue;
    }

    output[outputPath] = value;
  }

  // Handle errors
  if (errors.length > 0) {
    output._errors = errors;
  }

  // Optionally strip provenance
  if (!inclProv && output.provenance) {
    delete output.provenance;
  }

  // Optionally strip confidence from skills
  if (!inclConf) {
    if (output.skills && Array.isArray(output.skills)) {
      output.skills = output.skills.map(s => {
        const { confidence, ...rest } = s;
        return rest;
      });
    }
    if ('overall_confidence' in output) {
      delete output.overall_confidence;
    }
  }

  return output;
}

/**
 * Load and validate a config file
 * @param {string} configPath - path to config JSON
 * @returns {Object|null} parsed config or null
 */
function loadConfig(configPath) {
  if (!configPath) return null;

  const fs = require('fs');
  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    const cfg = JSON.parse(raw);

    // Basic validation
    if (cfg.fields && !Array.isArray(cfg.fields)) {
      console.warn('[CONFIG] "fields" must be an array. Using default config.');
      return null;
    }

    const validOnMissing = ['null', 'omit', 'error'];
    if (cfg.on_missing && !validOnMissing.includes(cfg.on_missing)) {
      console.warn(`[CONFIG] "on_missing" must be one of: ${validOnMissing.join(', ')}. Defaulting to "null".`);
      cfg.on_missing = 'null';
    }

    return cfg;
  } catch (err) {
    console.warn(`[CONFIG] Could not load config ${configPath}: ${err.message}`);
    return null;
  }
}

module.exports = { project, loadConfig, DEFAULT_CONFIG };