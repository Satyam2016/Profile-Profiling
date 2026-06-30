const fs = require('fs');
const { parse } = require('csv-parse/sync');
const {
  normalizeName, normalizeEmail, normalizePhone, normalizeLocation
} = require('../normalizers');


const HEADER_MAP = {
  'name':            'full_name',
  'full name':       'full_name',
  'fullname':        'full_name',
  'candidate name':  'full_name',
  'email':           'email',
  'email address':   'email',
  'e-mail':          'email',
  'phone':           'phone',
  'phone number':    'phone',
  'mobile':          'phone',
  'cell':            'phone',
  'current company': 'company',
  'company':         'company',
  'employer':        'company',
  'title':           'title',
  'job title':       'title',
  'position':        'title',
  'role':            'title',
  'location':        'location',
  'city':            'location',
  'linkedin':        'linkedin',
  'linkedin url':    'linkedin',
  'github':          'github',
  'github url':      'github',
  'years experience': 'years_experience',
  'experience':       'years_experience',
  'skills':           'skills',
};

function mapHeader(header) {
  return HEADER_MAP[header.trim().toLowerCase()] || null;
}


function extractFromRecruiterCsv(filePath) {
  let content;
  try {
    content = fs.readFileSync(filePath, 'utf-8');
  } catch (err) {
    console.warn(`[CSV] Could not read file: ${filePath}`);
    return [];
  }

  let records;
  try {
    records = parse(content, {
      columns: true,       // first row = headers
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true  // don't crash on extra/missing columns
    });
  } catch (err) {
    console.warn(`[CSV] Parse error in ${filePath}: ${err.message}`);
    return [];
  }

  const results = [];

  for (const row of records) {
    // Build a normalized row by mapping headers
    const mapped = {};
    for (const [rawKey, rawVal] of Object.entries(row)) {
      const canonicalKey = mapHeader(rawKey);
      if (canonicalKey && rawVal && rawVal.trim()) {
        mapped[canonicalKey] = rawVal.trim();
      }
    }

    // Now build the partial profile
    const partial = {
      _source: 'recruiter_csv',
      _method: 'structured_parse',
      _raw: row,
      fields: {}
    };

    // full_name
    if (mapped.full_name) {
      const n = normalizeName(mapped.full_name);
      if (n) partial.fields.full_name = n;
    }

    // emails (array)
    if (mapped.email) {
      const e = normalizeEmail(mapped.email);
      if (e) partial.fields.emails = [e];
    }

    // phones (array)
    if (mapped.phone) {
      const p = normalizePhone(mapped.phone);
      if (p) partial.fields.phones = [p];
    }

    // location
    if (mapped.location) {
      const l = normalizeLocation(mapped.location);
      if (l) partial.fields.location = l;
    }

    // current experience (company + title → experience[0])
    if (mapped.company || mapped.title) {
      partial.fields.experience = [{
        value: {
          company: mapped.company || null,
          title:   mapped.title   || null,
          start:   null,
          end:     'present',
          summary: null
        },
        confidence: 0.8
      }];
    }

    // links
    const links = {};
    if (mapped.linkedin) links.linkedin = mapped.linkedin;
    if (mapped.github)   links.github   = mapped.github;
    if (Object.keys(links).length > 0) {
      partial.fields.links = { value: links, confidence: 0.9 };
    }

    // years_experience
    if (mapped.years_experience) {
      const yoe = parseFloat(mapped.years_experience);
      if (!isNaN(yoe)) {
        partial.fields.years_experience = { value: yoe, confidence: 0.75 };
      }
    }

    // skills (comma-separated in CSV)
    if (mapped.skills) {
      const skillList = mapped.skills.split(/[,;|]/).map(s => s.trim()).filter(Boolean);
      if (skillList.length > 0) {
        partial.fields.skills = skillList.map(s => ({
          value: { name: s, confidence: 0.7, sources: ['recruiter_csv'] },
          confidence: 0.7
        }));
      }
    }

    results.push(partial);
  }

  console.log(`[CSV] Extracted ${results.length} candidate(s) from ${filePath}`);
  return results;
}

module.exports = { extractFromRecruiterCsv };