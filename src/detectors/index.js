const fs = require('fs');
const path = require('path');

function detectSourceType(input) {

  if (!input || typeof input !== 'string') return null;

  const trimmed = input.trim();

  // Url detection
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    if (trimmed.includes('github.com')) {
      return { type: 'github', input: trimmed };
    }
    if (trimmed.includes('linkedin.com')) {
      return { type: 'linkedin', input: trimmed };
    }
    return { type: 'unknown_url', input: trimmed };
  }

  // file path detection
  if (fs.existsSync(trimmed)) {
    const ext = path.extname(trimmed).toLowerCase();

    if (ext === '.csv') {
      return { type: 'recruiter_csv', input: trimmed };
    }

    if (ext === '.json') {
      try {
        const content = fs.readFileSync(trimmed, 'utf-8');
        JSON.parse(content);
        return { type: 'ats_json', input: trimmed };
      } catch {
        return null;
      }
    }

    if (ext === '.txt') {
      try {
        const content = fs.readFileSync(trimmed, 'utf-8').toUpperCase();
        const resumeKeywords = ['EXPERIENCE', 'EDUCATION', 'SKILLS', 'OBJECTIVE', 'SUMMARY'];
        const hits = resumeKeywords.filter(kw => content.includes(kw)).length;
        if (hits >= 2) {
          return { type: 'resume_text', input: trimmed };
        }
        return { type: 'recruiter_notes', input: trimmed };
      } catch {
        return { type: 'recruiter_notes', input: trimmed };
      }
    }

    if (ext === '.pdf') {
      return { type: 'resume_pdf', input: trimmed };
    }
    
    return null;
  }

  return null;
}



function detectAllSources(inputs) {
  const results = [];
  for (const input of inputs) {
    const detected = detectSourceType(input);
    if (detected) {
      results.push(detected);
    } else {
      console.warn(`[WARN] Could not detect source type for: "${input}" — skipping`);
    }
  }
  return results;
}

module.exports = { detectSourceType, detectAllSources };