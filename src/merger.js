const { SOURCE_TRUST } = require('./schema');
const crypto = require('crypto');


function trustOf(sourceName) {
  return SOURCE_TRUST[sourceName] || 0;
}


function generateCandidateId(name, emails) {
  const seed = `${(name || '').toLowerCase()}|${(emails && emails[0]) || 'unknown'}`;
  return 'cand_' + crypto.createHash('md5').update(seed).digest('hex').slice(0, 12);
}


function mergeScalar(partials, fieldName) {
  const candidates = [];

  for (const partial of partials) {
    const fieldData = partial.fields[fieldName];
    if (!fieldData) continue;

    candidates.push({
      value:      fieldData.value,
      confidence: fieldData.confidence,
      trust:      trustOf(partial._source),
      source:     partial._source,
      method:     partial._method
    });
  }

  if (candidates.length === 0) return null;

  // Sort: higher trust first, then higher confidence
  candidates.sort((a, b) =>
    b.trust !== a.trust
      ? b.trust - a.trust
      : b.confidence - a.confidence
  );

  const winner = candidates[0];
  return {
    value:      winner.value,
    confidence: winner.confidence,
    source:     winner.source,
    method:     winner.method
  };
}


function mergeArray(partials, fieldName, keyFn = v => String(v).toLowerCase()) {
  const seen = new Map(); // key -> best entry

  for (const partial of partials) {
    const fieldData = partial.fields[fieldName];
    if (!fieldData || !Array.isArray(fieldData)) continue;

    for (const item of fieldData) {
      const val  = item.value;
      const key  = keyFn(val);
      const conf = item.confidence;
      const trust = trustOf(partial._source);

      if (!seen.has(key)) {
        seen.set(key, { value: val, confidence: conf, trust, source: partial._source, method: partial._method });
      } else {
        // Keep the one with higher trust/confidence
        const existing = seen.get(key);
        if (trust > existing.trust || (trust === existing.trust && conf > existing.confidence)) {
          seen.set(key, { value: val, confidence: conf, trust, source: partial._source, method: partial._method });
        }
      }
    }
  }

  if (seen.size === 0) return null;

  const items = [...seen.values()].sort((a, b) => b.confidence - a.confidence);
  return {
    values:     items.map(i => i.value),
    confidence: items[0].confidence,
    source:     items.map(i => i.source).join('+'),
    method:     items[0].method
  };
}


function mergeSkills(partials) {
  const skillMap = new Map(); // canonical name -> best entry

  for (const partial of partials) {
    const skillData = partial.fields.skills;
    if (!skillData || !Array.isArray(skillData)) continue;

    for (const item of skillData) {
      const skill = item.value;
      const key   = skill.name.toLowerCase();

      if (!skillMap.has(key)) {
        skillMap.set(key, {
          name:       skill.name,
          confidence: skill.confidence,
          sources:    [...skill.sources]
        });
      } else {
        // Skill seen in multiple sources → boost confidence, merge sources
        const existing = skillMap.get(key);
        const newSources = [...new Set([...existing.sources, ...skill.sources])];
        // Multi-source confirmation boosts confidence (cap at 0.98)
        const boostedConf = Math.min(existing.confidence + 0.12, 0.98);
        skillMap.set(key, {
          name:       existing.name,
          confidence: boostedConf,
          sources:    newSources
        });
      }
    }
  }

  if (skillMap.size === 0) return null;

  return {
    values:     [...skillMap.values()].sort((a, b) => b.confidence - a.confidence),
    confidence: 0.85,
    source:     'merged',
    method:     'union_with_boost'
  };
}


function mergeObject(partials, fieldName) {
  const result = {};
  const sourceMeta = {};

  // Process in REVERSE trust order so higher trust overwrites lower
  const sorted = [...partials].sort((a, b) => trustOf(a._source) - trustOf(b._source));

  for (const partial of sorted) {
    const fieldData = partial.fields[fieldName];
    if (!fieldData || typeof fieldData.value !== 'object') continue;

    for (const [key, val] of Object.entries(fieldData.value)) {
      if (val !== null && val !== undefined && val !== '') {
        result[key]     = val;
        sourceMeta[key] = partial._source;
      }
    }
  }

  if (Object.keys(result).length === 0) return null;

  return {
    value:      result,
    confidence: 0.85,
    source:     Object.values(sourceMeta).join('+'),
    method:     'object_merge'
  };
}

/**
 * Merge arrays of objects like experience or education.
 * Deduplicates by company+title (experience) or institution+degree (education).
 * Richer entry wins (more non-null fields).
 */
function mergeStructuredArray(partials, fieldName, keyFn) {
  const entryMap = new Map();

  for (const partial of partials) {
    const fieldData = partial.fields[fieldName];
    if (!fieldData || !Array.isArray(fieldData)) continue;

    const trust = trustOf(partial._source);

    for (const item of fieldData) {
      const key = keyFn(item.value);
      if (!key) continue;

      if (!entryMap.has(key)) {
        entryMap.set(key, { ...item, trust, source: partial._source, method: partial._method });
      } else {
        const existing = entryMap.get(key);
        // If same key but this one is richer (more non-null fields), or higher trust
        const existingNulls = Object.values(existing.value).filter(v => v === null).length;
        const newNulls      = Object.values(item.value).filter(v => v === null).length;

        if (trust > existing.trust || (trust === existing.trust && newNulls < existingNulls)) {
          // Merge: take non-null fields from the richer one
          const merged = { ...existing.value };
          for (const [k, v] of Object.entries(item.value)) {
            if (v !== null && v !== undefined) merged[k] = v;
          }
          entryMap.set(key, {
            value:      merged,
            confidence: Math.max(existing.confidence, item.confidence),
            trust:      Math.max(trust, existing.trust),
            source:     `${existing.source}+${partial._source}`,
            method:     existing.method
          });
        }
      }
    }
  }

  if (entryMap.size === 0) return null;

  return {
    values:     [...entryMap.values()].map(e => e.value),
    confidence: 0.8,
    source:     'merged',
    method:     'structured_dedup'
  };
}


function calculateOverallConfidence(profile, sourceCount) {
  const keyFields = ['full_name', 'emails', 'phones', 'skills', 'experience', 'education'];
  const presentKeyFields = keyFields.filter(f => {
    const v = profile[f];
    return v !== null && v !== undefined && (Array.isArray(v) ? v.length > 0 : true);
  });

  const coverage   = presentKeyFields.length / keyFields.length;
  const sourceBonus = Math.min((sourceCount - 1) * 0.05, 0.2);

  return Math.min(coverage * 0.7 + sourceBonus + 0.2, 0.99);
}


function mergePartials(partials) {
  if (!partials || partials.length === 0) {
    throw new Error('No partial profiles to merge');
  }

  const provenance = [];

  function track(field, result) {
    if (!result) return null;
    provenance.push({
      field,
      source: result.source,
      method: result.method
    });
    return result;
  }

  // ── Scalar fields ──────────────────────────────────────────
  const nameResult     = track('full_name',        mergeScalar(partials, 'full_name'));
  const headlineResult = track('headline',          mergeScalar(partials, 'headline'));
  const yoeResult      = track('years_experience',  mergeScalar(partials, 'years_experience'));

  // ── Array fields ───────────────────────────────────────────
  const emailsResult = track('emails', mergeArray(partials, 'emails', v => v.toLowerCase()));
  const phonesResult = track('phones', mergeArray(partials, 'phones', v => v.replace(/\s/g, '')));

  // ── Object fields ──────────────────────────────────────────
  const locationResult = track('location', mergeObject(partials, 'location'));
  const linksResult    = track('links',    mergeObject(partials, 'links'));

  // ── Skills ─────────────────────────────────────────────────
  const skillsResult = track('skills', mergeSkills(partials));

  // ── Structured arrays ──────────────────────────────────────
  const experienceResult = track('experience', mergeStructuredArray(
    partials, 'experience',
    v => `${(v.company || '').toLowerCase()}|${(v.title || '').toLowerCase()}`
  ));

  const educationResult = track('education', mergeStructuredArray(
    partials, 'education',
    v => `${(v.institution || '').toLowerCase()}|${(v.degree || '').toLowerCase()}`
  ));


  const profile = {
    candidate_id:      generateCandidateId(
      nameResult?.value,
      emailsResult?.values
    ),
    full_name:         nameResult?.value         ?? null,
    emails:            emailsResult?.values       ?? [],
    phones:            phonesResult?.values       ?? [],
    location:          locationResult?.value      ?? null,
    links:             linksResult?.value         ?? {},
    headline:          headlineResult?.value      ?? null,
    years_experience:  yoeResult?.value           ?? null,
    skills:            skillsResult?.values       ?? [],
    experience:        experienceResult?.values   ?? [],
    education:         educationResult?.values    ?? [],
    provenance,
    overall_confidence: calculateOverallConfidence(
      { full_name: nameResult, emails: emailsResult?.values, phones: phonesResult?.values,
        skills: skillsResult?.values, experience: experienceResult?.values,
        education: educationResult?.values },
      partials.length
    )
  };

  return profile;
}

module.exports = { mergePartials };