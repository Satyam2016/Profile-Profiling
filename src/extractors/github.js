const fetch = require('node-fetch');
const {
  normalizeName, normalizeEmail, normalizeLocation, normalizeSkill
} = require('../normalizers');

const GITHUB_API = 'https://api.github.com';

function buildHeaders() {
  const headers = { 'User-Agent': 'candidate-transformer' };
  if (process.env.GITHUB_TOKEN) {
    headers['Authorization'] = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}


function extractUsername(input) {
  const match = input.match(/github\.com\/([a-zA-Z0-9-]+)/);
  if (match) return match[1];
  // Could be a raw username
  if (/^[a-zA-Z0-9-]+$/.test(input.trim())) return input.trim();
  return null;
}

/**
 * Fetch top languages from public repos and treat them as skills
 * We aggregate across up to 20 repos and sort by frequency.
 */
async function extractLanguagesAsSkills(username) {
  try {
    const res = await fetch(
      `${GITHUB_API}/users/${username}/repos?per_page=20&sort=pushed`,
      { headers: buildHeaders() }
    );
    if (!res.ok) return [];

    const repos = await res.json();
    const langCount = {};

    for (const repo of repos) {
      if (repo.language && !repo.fork) {  // skip forked repos
        langCount[repo.language] = (langCount[repo.language] || 0) + 1;
      }
    }

    // Sort by frequency, take top 8
    const sorted = Object.entries(langCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);

    return sorted.map(([lang, count]) => {
      const normalized = normalizeSkill(lang);
      // Confidence based on how many repos use this language
      const conf = Math.min(0.5 + (count * 0.05), 0.85);
      return {
        value: {
          name: normalized ? normalized.value : lang,
          confidence: conf,
          sources: ['github']
        },
        confidence: conf
      };
    });
  } catch {
    return []; 
  }
}

async function extractFromGithub(input) {
  const username = extractUsername(input);
  if (!username) {
    console.warn(`[GitHub] Could not extract username from: ${input}`);
    return null;
  }

  let userData;
  try {
    const res = await fetch(
      `${GITHUB_API}/users/${username}`,
      { headers: buildHeaders() }
    );

    if (res.status === 404) {
      console.warn(`[GitHub] User not found: ${username}`);
      return null;
    }
    if (res.status === 403) {
      const remaining = res.headers.get('x-ratelimit-remaining');
      const resetEpoch = res.headers.get('x-ratelimit-reset');
      const resetIn = resetEpoch
        ? Math.max(0, Math.ceil((resetEpoch * 1000 - Date.now()) / 60000))
        : '?';
      console.warn(
        `[GitHub] Rate limit hit (remaining: ${remaining}). Resets in ~${resetIn} min. ` +
        `Set GITHUB_TOKEN env var to raise the limit from 60/hr to 5000/hr.`
      );
      return null;
    }
    if (!res.ok) {
      console.warn(`[GitHub] API error ${res.status} for: ${username}`);
      return null;
    }

    userData = await res.json();
  } catch (err) {
    console.warn(`[GitHub] Network error: ${err.message}`);
    return null;
  }

  const partial = {
    _source: 'github',
    _method: 'api_fetch',
    _raw: userData,
    fields: {}
  };

  if (userData.name) {
    const n = normalizeName(userData.name);
    // Lower confidence — GitHub name is user-set, not verified
    if (n) partial.fields.full_name = { ...n, confidence: 0.75 };
  }

 
  if (userData.email) {
    const e = normalizeEmail(userData.email);
    if (e) partial.fields.emails = [{ ...e, confidence: 0.7 }];
  }

  // ── location ────────────────────────────────────────────
  if (userData.location) {
    const l = normalizeLocation(userData.location);
    if (l) partial.fields.location = { ...l, confidence: l.confidence * 0.8 };
    // Slightly lower confidence - GitHub location is freeform user input
  }

  // ── headline / bio ──────────────────────────────────────
  if (userData.bio) {
    partial.fields.headline = { value: userData.bio.trim(), confidence: 0.65 };
  }

  // ── links ───────────────────────────────────────────────
  const links = {
    github: `https://github.com/${username}`
  };
  if (userData.blog) {
    // Could be portfolio, personal site, or LinkedIn
    if (userData.blog.includes('linkedin.com')) {
      links.linkedin = userData.blog;
    } else {
      links.portfolio = userData.blog;
    }
  }
  partial.fields.links = { value: links, confidence: 0.95 };

 
  if (userData.company) {
    const company = userData.company.replace(/^@/, '').trim();
    partial.fields.experience = [{
      value: {
        company,
        title:   null,
        start:   null,
        end:     'present',
        summary: null
      },
      confidence: 0.5  // Low - might be outdated or just their employer affiliation
    }];
  }

  // ── skills from repo languages ───────────────────────────
  // This is the most valuable thing GitHub gives us!
  console.log(`[GitHub] Fetching repos for ${username}...`);
  const skills = await extractLanguagesAsSkills(username);
  if (skills.length > 0) {
    partial.fields.skills = skills;
  }

  // ── metadata ────────────────────────────────────────────
  partial._githubMeta = {
    username,
    public_repos: userData.public_repos,
    followers: userData.followers,
    joined: userData.created_at
  };

  console.log(`[GitHub] Extracted profile for ${username} (${skills.length} skills from repos)`);
  return partial;
}

module.exports = { extractFromGithub };