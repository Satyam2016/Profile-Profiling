const { run }  = require('./src/pipeline');
const fs       = require('fs');
const path     = require('path');


function parseArgs(argv) {
  const args    = argv.slice(2);
  const inputs  = [];
  let configPath = null;
  let outPath    = null;
  let verbose    = false;
  let showHelp   = false;

  let i = 0;
  while (i < args.length) {
    const arg = args[i];

    if (arg === '--help' || arg === '-h') {
      showHelp = true;
    } else if (arg === '--verbose' || arg === '-v') {
      verbose = true;
    } else if ((arg === '--config' || arg === '-c') && args[i + 1]) {
      configPath = args[++i];
    } else if ((arg === '--out' || arg === '-o') && args[i + 1]) {
      outPath = args[++i];
    } else if (!arg.startsWith('--')) {
      inputs.push(arg);
    }

    i++;
  }
  return { inputs, configPath, outPath, verbose, showHelp };
}


function printHelp() {
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║         Multi-Source Candidate Data Transformer              ║
║         Eightfold Engineering Intern Assignment              ║
╚══════════════════════════════════════════════════════════════╝

USAGE:
  node index.js [sources...] [options]

SOURCES (provide at least 2 — one structured, one unstructured):
  ./path/to/recruiter.csv          Recruiter CSV export
  ./path/to/ats_export.json        ATS JSON blob
  https://github.com/<username>    Public GitHub profile
  ./path/to/resume.txt             Plain-text resume
  ./path/to/notes.txt              Recruiter notes

OPTIONS:
  --config, -c <path>    Output config JSON (reshapes output)
  --out,    -o <path>    Write JSON output to file
  --verbose, -v          Show detailed extraction logs
  --help,   -h           Show this message

EXAMPLES:
  # Basic run with CSV + GitHub
  node index.js ./samples/recruiter.csv https://github.com/satyam2016

  # ATS JSON + resume text with custom config
  node index.js ./samples/ats.json ./samples/resume.txt --config ./configs/minimal.json

  # Multiple sources, write output to file
  node index.js ./samples/recruiter.csv ./samples/ats.json ./samples/resume.txt --out ./output/result.json --verbose

CONFIG FORMAT (configs/example.config.json):
  {
    "fields": [
      { "path": "full_name", "type": "string", "required": true },
      { "path": "primary_email", "from": "emails[0]", "type": "string" },
      { "path": "phone", "from": "phones[0]", "type": "string", "normalize": "E164" },
      { "path": "skills", "from": "skills[].name", "type": "string[]", "normalize": "canonical" }
    ],
    "include_confidence": true,
    "include_provenance": false,
    "on_missing": "null"
  }
`);
}


async function main() {
  const { inputs, configPath, outPath, verbose, showHelp } = parseArgs(process.argv);

  if (showHelp || inputs.length === 0) {
    printHelp();
    process.exit(0);
  }

  // Validate config path if given
  if (configPath && !fs.existsSync(configPath)) {
    console.error(`[ERROR] Config file not found: ${configPath}`);
    process.exit(1);
  }

  // Validate output directory if given
  if (outPath) {
    const dir = path.dirname(outPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  try {
    const results = await run({ inputs, configPath, verbose });

    // Format output
    const output = {
      run_at:          new Date().toISOString(),
      sources_used:    inputs,
      config_used:     configPath || 'default',
      candidate_count: results.length,
      candidates:      results
    };

    const json = JSON.stringify(output, null, 2);

    if (outPath) {
      fs.writeFileSync(outPath, json, 'utf-8');
      console.log(`** Output written to: ${outPath}`);
      console.log(`   ${results.length} candidate(s) processed`);
    } else {
      // Print to stdout
      console.log('\n── OUTPUT ────────────────────────────────────\n');
      console.log(json);
    }

    process.exit(0);
  } catch (err) {
    console.error(`\n[FATAL] Pipeline failed: ${err.message}`);
    if (verbose) console.error(err.stack);
    process.exit(1);
  }
}

main();