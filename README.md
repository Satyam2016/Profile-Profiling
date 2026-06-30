# Profile-Profiling
# Multi-Source Candidate Data Transformer
### Eightfold Engineering Intern Assignment

A CLI pipeline that ingests candidate data from multiple heterogeneous sources, normalizes everything into a clean canonical profile, and emits schema-valid JSON with full provenance tracking.

---

## Quick Start

```bash

# Clone the Repo
git clone https://github.com/Satyam2016/Profile-Profiling.git

# Install dependencies
npm install

USAGE:
  node index.js [sources...] [options]

OPTIONS:
  --config, -c <path>    Output config JSON (reshapes output) 
  --out,    -o <path>    Write JSON output to file
  --verbose, -v          Show detailed extraction logs
  --help,   -h           Show this message

# Basic run — structured (CSV) + unstructured (GitHub)
node index.js ./samples/recruiter.csv https://github.com/satyam2016

# ATS JSON + resume text
node index.js ./samples/ats_export.json ./samples/resume_satyam.txt

# All local sample sources
node index.js ./samples/recruiter.csv ./samples/ats_export.json ./samples/resume_satyam.txt ./samples/recruiter_notes.txt

# With custom output config
node index.js ./samples/recruiter.csv ./samples/resume_satyam.txt --config ./configs/minimal.json

# Write output to a file
node index.js ./samples/recruiter.csv ./samples/ats_export.json --out ./output/result.json

```

---

## Pipeline Architecture

```
INPUT SOURCES
     │
     ▼
┌─────────────┐    Figures out source type from file extension,
│   DETECT    │    URL domain, or content inspection.
└──────┬──────┘    (recruiter_csv / ats_json / github / resume_text / recruiter_notes)
       │
       ▼
┌─────────────┐    Source-specific extractor for each type.
│   EXTRACT   │    Returns partial profiles: { _source, fields: { fieldName: { value, confidence } } }
└──────┬──────┘
       │
       ▼
┌─────────────┐    Normalizers run inside extractors:
│  NORMALIZE  │    phones → E.164 | dates → YYYY-MM | skills → canonical | country → ISO-3166
└──────┬──────┘
       │
       ▼
┌─────────────┐    Groups partials by candidate (via email/name match).
│    MERGE    │    Scalars: highest-trust-source wins.
└──────┬──────┘    Arrays: union + deduplicate.
       │           Skills: union + confidence boost for multi-source confirmation.
       │           Every field gets provenance: { field, source, method }
       ▼
┌─────────────┐    Applies runtime config JSON to reshape output:
│   PROJECT   │    field selection, renaming (from/path), type coercion,
└──────┬──────┘    missing value handling (null / omit / error).
       │
       ▼
┌─────────────┐    Schema validation: required fields, type checks,
│  VALIDATE   │    E.164 phones, ISO-3166 countries, YYYY-MM dates.
└──────┬──────┘    Non-fatal — returns warnings + errors, never crashes.
       │
       ▼
  JSON OUTPUT
```

---

## Source Types Supported

| Source | Group | How we get data |
|--------|-------|-----------------|
| Recruiter CSV | Structured | `csv-parse` + case-insensitive header mapping |
| GitHub profile URL | Unstructured | Public REST API (no auth, 60 req/hr) |
| Plain-text resume | Unstructured | Regex section parser + field-specific patterns |
| Recruiter notes .txt | Unstructured | Regex extraction for emails, phones, links |

---

## Output Config Format

The config reshapes output without touching pipeline code.

```json
{
  "fields": [
    { "path": "full_name",     "type": "string",   "required": true },
    { "path": "primary_email", "from": "emails[0]","type": "string",   "required": true },
    { "path": "phone",         "from": "phones[0]","type": "string",   "normalize": "E164" },
    { "path": "skills",        "from": "skills[].name", "type": "string[]", "normalize": "canonical" }
  ],
  "include_confidence": true,
  "include_provenance": false,
  "on_missing": "null"
}
```

| Config key | Values | Effect |
|---|---|---|
| `path` | any string | Output field name |
| `from` | dot-path with `[0]` or `[]` | Remap from canonical field |
| `type` | string / string[] / number / object | Type coerce |
| `normalize` | E164 / canonical / upper / lower | Post-projection normalizer |
| `required` | true / false | Error if missing |
| `on_missing` | null / omit / error | How to handle absent values |
| `include_confidence` | bool | Strip confidence scores from skills |
| `include_provenance` | bool | Include/exclude provenance array |

---

## Source Trust Ranking

When two sources disagree on a scalar field, the higher-trust source wins:

```
resume        (5) — candidate wrote it, most intentional
ats_json      (4) — structured HR data, usually verified
recruiter_csv (3) — human-entered, can have typos
github        (2) — real but limited scope
recruiter_notes (1) — freeform, least reliable
```

For **array fields** (emails, phones, skills): values from all sources are **unioned** and deduplicated. Skills seen in multiple sources get a confidence boost.

---

## Normalization Rules

| Field | Rule |
|-------|------|
| Phones | E.164 format (+[country][number]). 10-digit US → +1xxx, 10-digit Indian prefix 6-9 → +91xxx |
| Dates | YYYY-MM. Handles: "Jan 2022", "January 2022", "2022", "MM/YYYY", "present" |
| Skills | Canonical mapping: "nodejs" → "Node.js", "k8s" → "Kubernetes", etc. Unknown skills → title-cased |
| Country | ISO-3166 alpha-2: "India" → "IN", "United States" → "US" |
| Names | Title-cased: "JOHN DOE" → "John Doe", "john doe" → "John Doe" |
| Emails | Lowercased + trimmed, validated with regex |

---

## Edge Cases Handled

| Edge Case | How We Handle It |
|---|---|
| Missing / empty source file | Log warning, skip source, continue pipeline |
| Malformed JSON | Catch parse error, skip, warn |
| GitHub rate limit (403) | Warn and skip GitHub extraction |
| Field present in one source, null in another | Merge takes the non-null value |
| Same email appears in multiple sources | Union deduplicates it |
| Name conflict (e.g. "S. Pandey" vs "Satyam Pandey") | Higher-trust source wins |
| Skills in different cases/aliases | Canonical map normalizes before dedup |
| Unknown country string | Stored as-is with a validation warning |
| "None", "(none)", empty CSV cell | Treated as null, never stored |
| Garbage phone numbers | Below-threshold confidence → skipped |

---

## Deliberate Scope Tradeoffs

- **No PDF parsing** — `pdf-parse` has binary decoding edge cases; plain `.txt` achieves the same goal for this assignment. PDF support can be added by piping through `pdftotext` CLI.
- **No LinkedIn scraping** — LinkedIn blocks headless browsers. The right solution is OAuth + official API which requires app approval. Left as a stub.
- **No ML/NLP** — All extraction is regex-based. For production, you'd add a NER model for entity extraction from free text. Left out to keep the system deterministic and explainable.
- **Single-threaded** — For scale (thousands of candidates), you'd use worker threads or a queue. The architecture is ready for it (each candidate is independent).

---

## Assumptions

1. A "same candidate" match is determined by: shared email (primary signal), then shared full name (fallback).
2. When no config is provided, all canonical fields are included in output (including provenance and confidence).
3. GitHub repo language analysis uses up to 20 most recently pushed repos; forked repos are excluded.
4. Phone numbers without a country code and exactly 10 digits are assumed to be US numbers (most common in recruiter CSVs) unless they start with a common Indian mobile prefix (6–9), in which case +91 is assumed.
5. The `_validation` field is always appended to output for traceability; it is not part of the candidate profile itself.