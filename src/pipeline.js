const { detectAllSources }     = require('./detectors');
const { extractFromRecruiterCsv } = require('./extractors/recruiterCsv');
const { extractFromGithub }    = require('./extractors/github');
const { extractFromText }      = require('./extractors/resumeText');
const { mergePartials }        = require('./merger');
const { project, loadConfig }  = require('./projector');
const { validate, printValidationReport } = require('./validator');


// Routes a detected source to the right extractor
async function extractFromSource(detected) {
  const { type, input } = detected;

  try {
    switch (type) {
      case 'recruiter_csv':
        return extractFromRecruiterCsv(input);

      case 'github':
        const result = await extractFromGithub(input);
        return result ? [result] : [];

      case 'resume_text':
        const resume = extractFromText(input, 'resume_text');
        return resume ? [resume] : [];

      case 'recruiter_notes':
        const notes = extractFromText(input, 'recruiter_notes');
        return notes ? [notes] : [];

      default:
        console.warn(`[PIPELINE] No extractor for source type: ${type} — skipping`);
        return [];
    }
  } catch (err) {
    console.warn(`[PIPELINE] Extractor failed for ${input}: ${err.message}`);
    return [];
  }
}


// Group partials by candidate
function groupPartialsByCandidate(partials) {
  const groups  = [];
  const emailIndex = new Map();
  const nameIndex  = new Map();

  for (const partial of partials) {
    const emails = partial.fields.emails?.map(e => e.value?.toLowerCase()).filter(Boolean) || [];
    const name   = partial.fields.full_name?.value?.toLowerCase().trim() || null;

    let groupIdx = null;
    for (const email of emails) {
      if (emailIndex.has(email)) {
        groupIdx = emailIndex.get(email);
        break;
      }
    }

    if (groupIdx === null && name && nameIndex.has(name)) {
      groupIdx = nameIndex.get(name);
    }

    if (groupIdx !== null) {
      groups[groupIdx].push(partial);
    } else {
      groupIdx = groups.length;
      groups.push([partial]);
    }

    for (const email of emails) {
      if (!emailIndex.has(email)) emailIndex.set(email, groupIdx);
    }
    if (name && !nameIndex.has(name)) nameIndex.set(name, groupIdx);
  }

  return groups;
}


// main funtion to run the pipeline
async function run({ inputs, configPath = null, verbose = false }) {
  console.log('\n══════════════════════════════════════════');
  console.log('   Candidate Transformer Pipeline');
  console.log('══════════════════════════════════════════\n');

  //step 1
  console.log(`[1/5] DETECT — ${inputs.length} input(s)`);
  const detectedSources = detectAllSources(inputs);
  if (detectedSources.length === 0) {
    throw new Error('No valid sources detected. Check your inputs.');
  }
  detectedSources.forEach(s => console.log(`      -> ${s.type}: ${s.input}`));

  //step 2
  console.log(`\n[2/5] EXTRACT`);
  const allPartials = [];
  for (const source of detectedSources) {
    const extracted = await extractFromSource(source);
    allPartials.push(...extracted);
  }

  if (allPartials.length === 0) {
    throw new Error('Extraction produced no data. All sources may have failed.');
  }
  console.log(`      -> ${allPartials.length} partial profile(s) extracted`);

  //step 3
  console.log(`\n[3/5] MERGE`);
  const candidateGroups = groupPartialsByCandidate(allPartials);
  console.log(`      -> ${candidateGroups.length} unique candidate(s) identified`);

  const canonicalProfiles = [];
  for (let i = 0; i < candidateGroups.length; i++) {
    const group = candidateGroups[i];
    console.log(`      -> Merging candidate ${i + 1} from ${group.length} source(s): ${group.map(p => p._source).join(', ')}`);
    try {
      const canonical = mergePartials(group);
      canonicalProfiles.push(canonical);
    } catch (err) {
      console.warn(`      ! Merge failed for candidate ${i + 1}: ${err.message}`);
    }
  }

  //step 4
  console.log(`\n[4/5] PROJECT`);
  const config = loadConfig(configPath);
  if (config) {
    console.log(`      → Using config: ${configPath}`);
  } else {
    console.log(`      → Using default schema (no config provided)`);
  }

  const outputProfiles = canonicalProfiles.map(p => project(p, config));

  //step-5
  console.log(`\n[5/5] VALIDATE`);
  for (let i = 0; i < outputProfiles.length; i++) {
    const report = validate(outputProfiles[i], config);
    process.stdout.write(`      Candidate ${i + 1}: `);
    printValidationReport(report, verbose);
    // Attach validation metadata to output
    outputProfiles[i]._validation = {
      valid:    report.valid,
      errors:   report.errors,
      warnings: report.warnings
    };
  }

  console.log('\n══════════════════════════════════════════\n');
  return outputProfiles;
}

module.exports = { run };