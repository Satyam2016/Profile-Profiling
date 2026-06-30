// Type checkers
const TYPE_CHECKERS = {
  'string':   v => typeof v === 'string',
  'string[]': v => Array.isArray(v) && v.every(i => typeof i === 'string'),
  'number':   v => typeof v === 'number' && !isNaN(v),
  'object':   v => typeof v === 'object' && v !== null && !Array.isArray(v),
  'array':    v => Array.isArray(v),
  'boolean':  v => typeof v === 'boolean',
};


function validate(output, config = null) {
  const errors   = [];
  const warnings = [];

  //1. Required fields from config
  if (config && config.fields) {
    for (const fieldDef of config.fields) {
      const { path, required, type } = fieldDef;
      const value = output[path];
      const isMissing = value === null || value === undefined;

      if (required && isMissing) {
        errors.push(`Required field "${path}" is null or missing in output`);
        continue;
      }

      // Type check (only if value is present and type is declared)
      if (!isMissing && type && TYPE_CHECKERS[type]) {
        if (!TYPE_CHECKERS[type](value)) {
          warnings.push(`Field "${path}" expected type "${type}" but got ${typeof value}`);
        }
      }
    }
  }

  // ── 2. Core field checks (always run) ──────────────────────

  // candidate_id should always be present
  if (!output.candidate_id) {
    errors.push('candidate_id is missing — cannot identify the candidate');
  }

  // emails: should be an array
  if ('emails' in output && output.emails !== null && !Array.isArray(output.emails)) {
    errors.push('emails must be an array');
  }

  // phones: should be E.164 if present
  if (output.phones && Array.isArray(output.phones)) {
    for (const phone of output.phones) {
      if (typeof phone === 'string' && phone.length > 0 && !phone.startsWith('+')) {
        warnings.push(`Phone "${phone}" may not be in E.164 format (should start with +)`);
      }
    }
  }

  // years_experience: should be a non-negative number
  if (output.years_experience !== null && output.years_experience !== undefined) {
    if (typeof output.years_experience !== 'number' || output.years_experience < 0) {
      warnings.push(`years_experience "${output.years_experience}" is not a valid non-negative number`);
    }
    if (output.years_experience > 60) {
      warnings.push(`years_experience "${output.years_experience}" seems unrealistically high`);
    }
  }

  // experience: dates should be YYYY-MM
  if (output.experience && Array.isArray(output.experience)) {
    const datePattern = /^\d{4}-\d{2}$|^present$/i;
    output.experience.forEach((exp, i) => {
      if (exp.start && !datePattern.test(exp.start)) {
        warnings.push(`experience[${i}].start "${exp.start}" is not in YYYY-MM format`);
      }
      if (exp.end && !datePattern.test(exp.end)) {
        warnings.push(`experience[${i}].end "${exp.end}" is not in YYYY-MM format`);
      }
    });
  }


  // location.country: should be ISO-3166 alpha-2 (2 uppercase letters)
  if (output.location && output.location.country) {
    if (!/^[A-Z]{2}$/.test(output.location.country)) {
      warnings.push(`location.country "${output.location.country}" is not ISO-3166 alpha-2`);
    }
  }

  // overall_confidence: should be 0–1
  if (output.overall_confidence !== null && output.overall_confidence !== undefined) {
    if (typeof output.overall_confidence !== 'number' ||
        output.overall_confidence < 0 || output.overall_confidence > 1) {
      warnings.push(`overall_confidence "${output.overall_confidence}" should be a number between 0 and 1`);
    }
  }

  // skills: each should have a name
  if (output.skills && Array.isArray(output.skills)) {
    output.skills.forEach((skill, i) => {
      if (typeof skill === 'object' && !skill.name) {
        warnings.push(`skills[${i}] is missing "name" field`);
      }
    });
  }

  // 3. Summary
  const valid = errors.length === 0;

  return { valid, errors, warnings };
}

/**
 * Print validation report to console
 */
function printValidationReport(report, verbose = false) {
  if (report.valid && report.warnings.length === 0) {
    console.log('** Validation passed — output is schema-valid');
    return;
  }

  if (!report.valid) {
    console.error('Validation FAILED:');
    report.errors.forEach(e => console.error(`   ERROR: ${e}`));
  } else {
    console.log(' ! Validation passed with warnings:');
  }

  if (report.warnings.length > 0 ) {
    report.warnings.forEach(w => console.warn(`   WARN:  ${w}`));
  }
}

module.exports = { validate, printValidationReport };