const CANONICAL_SCHEMA = {
  candidate_id: { type: 'string', required: true },
  full_name:    { type: 'string', required: false },
  emails:       { type: 'array',  items: 'string', required: false },
  phones:       { type: 'array',  items: 'string', required: false },  // E.164
  location: {
    type: 'object',
    shape: { city: 'string', region: 'string', country: 'string' }  // country: ISO-3166 alpha-2
  },
  links: {
    type: 'object',
    shape: { linkedin: 'string', github: 'string', portfolio: 'string', other: 'array' }
  },
  headline:          { type: 'string',  required: false },
  years_experience:  { type: 'number',  required: false },
  skills: {
    type: 'array',
    items: { name: 'string', confidence: 'number', sources: 'array' }
  },
  experience: {
    type: 'array',
    items: { company: 'string', title: 'string', start: 'string', end: 'string', summary: 'string' }
    // dates as YYYY-MM
  },
  education: {
    type: 'array',
    items: { institution: 'string', degree: 'string', field: 'string', end_year: 'string' }
  },
  provenance: {
    type: 'array',
    items: { field: 'string', source: 'string', method: 'string' }
  },
  overall_confidence: { type: 'number', required: false }
};


const SOURCE_TRUST = {
  'resume':          5,
  'resume_text':     5,
  'resume_pdf':      5,
  'ats_json':        4,
  'recruiter_csv':   3,
  'github':          2,
  'recruiter_notes': 1
};


const SKILL_CANONICAL = {
  'node':         'Node.js',
  'nodejs':       'Node.js',
  'node.js':      'Node.js',
  'react':        'React',
  'reactjs':      'React',
  'react.js':     'React',
  'js':           'JavaScript',
  'javascript':   'JavaScript',
  'ts':           'TypeScript',
  'typescript':   'TypeScript',
  'py':           'Python',
  'python':       'Python',
  'postgres':     'PostgreSQL',
  'postgresql':   'PostgreSQL',
  'mongo':        'MongoDB',
  'mongodb':      'MongoDB',
  'aws':          'AWS',
  'amazon web services': 'AWS',
  'gcp':          'GCP',
  'google cloud': 'GCP',
  'k8s':          'Kubernetes',
  'kubernetes':   'Kubernetes',
  'docker':       'Docker',
  'java':         'Java',
  'spring':       'Spring Boot',
  'spring boot':  'Spring Boot',
  'springboot':   'Spring Boot',
  'express':      'Express.js',
  'expressjs':    'Express.js',
  'express.js':   'Express.js',
  'c++':          'C++',
  'cpp':          'C++',
  'git':          'Git',
  'redis':        'Redis',
  'mysql':        'MySQL',
  'sql':          'SQL',
  'html':         'HTML',
  'css':          'CSS',
  'rest':         'REST APIs',
  'rest api':     'REST APIs',
  'graphql':      'GraphQL',
};

module.exports = { CANONICAL_SCHEMA, SOURCE_TRUST, SKILL_CANONICAL };