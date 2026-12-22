// Guards the record family's two enumerations against the tree they
// describe (issue #1439, the #1419 class closed at the family level).
//
// The auto-qa runbook's What-the-record-contains section carries the
// family's completeness claim - "This is the same CI-observability
// contract every other workflow in this repo already has (...)" - and
// that parenthetical enumeration drifted twice before (#1419: it
// omitted CARD_TEST_COVERAGE_SUMMARY; #1425: MARKETPLACE_QUALITY_SUMMARY
// needed its SLO 28 index annotation), then again for the finding this
// suite lands with: it named 8 of the 17 record families the tree emits,
// omitting every record that landed after 2026-12-07 (LINT_SUMMARY,
// SCAN_SUMMARY, MONITOR_SUMMARY) and every record the patrol workflow
// itself emits (STARTUP_FAILURE_PATROL_SUMMARY, SCHEDULED_LIVENESS_SUMMARY,
// FUNNEL_SUMMARY, BADGE_RATCHET_SUMMARY, BURST_TRACKER_CLOSE_AUDIT_SUMMARY).
// The per-record suites (card-test-coverage, marketplace-quality) pin only
// their own member's presence; nothing derived the enumeration from the
// tree, so each new record landed unwritten - three in the two days after
// #1425's index landed.
//
// The monitor runbook's parallel sentence ("Every workflow the monitor
// watches now emits a record (...)") drifted in the other direction too:
// it named LINT_SUMMARY, whose workflows (actionlint.yml / shellcheck.yml)
// are NOT on the monitor's workflow_run watch list, while omitting
// FUZZ_SUMMARY and REGISTRY_DRIFT_SUMMARY, whose workflows (JSON Fuzzing,
// Console Registry Drift Check) ARE.
//
// This suite derives both sides at run time and holds the two
// enumerations to them in both directions (the readme-inventory-counts
// and scheduled-workflow-liveness derivation shape):
//
//   - the record inventory: every *_SUMMARY family an emitting site in
//     this repository defines (a SUMMARY_PREFIX constant, an f-string /
//     printf / echo emitter, under scripts/, conftest.py, or an inline
//     workflow step), minus GITHUB_STEP_SUMMARY (the runner's env var,
//     not a record) and the test files themselves;
//   - the monitor's watched set: the quoted names under the
//     workflow_run.workflows: list of workflow-failure-issue.yml, each
//     resolved to its workflow file by display name, and the records
//     that file's executed lines emit (script invocations keyed to
//     their records, the pytest conftest hook, the one inline echo).
//
// A new record family that lands without a line in the auto-qa
// enumeration reddens here in the causing PR; a name the tree cannot
// produce reddens too; a watch-list edit that changes which workflows
// the monitor observes flows into the monitor sentence's expected set
// with no paired runbook edit.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const autoQaRunbook = readFileSync(
  new URL('../runbooks/auto-qa-pipeline-failure.md', import.meta.url),
  'utf8',
);
const monitorRunbook = readFileSync(
  new URL('../runbooks/monitor-ci-summary-gap.md', import.meta.url),
  'utf8',
);
const monitorWorkflow = readFileSync(
  new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url),
  'utf8',
);

// ── The record inventory, derived from the emitting sites ──

// GITHUB_STEP_SUMMARY is the runner-provided env var every summary
// writer appends to, not a record family; the derivation must not
// count it.
const NOT_A_RECORD = new Set(['GITHUB_STEP_SUMMARY']);

/**
 * Every `NAME_SUMMARY` family one text defines, via the three emitter
 * shapes this repository uses: a Python `SUMMARY_PREFIX = "NAME:"`
 * constant, a Python f-string `f"NAME: {json.dumps(...)`, or a shell
 * `printf`/`echo` carrying the prefix literally.
 */
function recordsInText(text) {
  const found = new Set();
  const shapes = [
    /SUMMARY_PREFIX = "([A-Z0-9_]+):"/g,
    /f"([A-Z0-9_]+_SUMMARY): \{json\.dumps/g,
    /(?:printf|echo) ['"]?([A-Z0-9_]+_SUMMARY):/g,
  ];
  for (const re of shapes) {
    for (const m of text.matchAll(re)) {
      if (!NOT_A_RECORD.has(m[1])) found.add(m[1]);
    }
  }
  return found;
}

/** A workflow's executed (non-comment, non-blank) lines. */
function executedLines(text) {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

// scripts/ recursively, excluding test files (a test asserting a
// record's shape is not an emitting site; the suites under
// scripts/patrol-suite/*.test.sh and scripts/test_*.sh are parts of
// the harness). The recursion is what picks up scripts/patrol-modes/
// and scripts/validate_marketplace_lib/ after their splits.
function deriveRecordInventory() {
  const inventory = new Map(); // name -> emitting sites (Set)
  const add = (name, site) => {
    if (!inventory.has(name)) inventory.set(name, new Set());
    inventory.get(name).add(site);
  };
  const walk = (dir, rel) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path, relPath);
        continue;
      }
      if (!/\.(py|sh)$/.test(entry.name)) continue;
      if (entry.name.startsWith('test_') || entry.name.endsWith('.test.sh')) continue;
      for (const name of recordsInText(readFileSync(path, 'utf8'))) {
        add(name, `scripts/${relPath}`);
      }
    }
  };
  const scriptsDir = new URL('../scripts/', import.meta.url).pathname;
  walk(scriptsDir, '');
  // conftest.py: the pytest hook that emits PYTHON_UNIT_TESTS_SUMMARY.
  for (const name of recordsInText(readFileSync(new URL('../conftest.py', import.meta.url), 'utf8'))) {
    add(name, 'conftest.py');
  }
  // The inline workflow step: TS_UNIT_TESTS_SUMMARY is echoed by
  // ts-unit-tests.yml itself (no script behind it).
  const workflowsDir = new URL('../.github/workflows/', import.meta.url).pathname;
  for (const file of readdirSync(workflowsDir).filter((f) => f.endsWith('.yml'))) {
    const text = readFileSync(`${workflowsDir}/${file}`, 'utf8');
    for (const line of executedLines(text)) {
      for (const m of line.matchAll(/(?:echo|printf) ['"]?([A-Z0-9_]+_SUMMARY):/g)) {
        if (!NOT_A_RECORD.has(m[1])) add(m[1], `.github/workflows/${file}`);
      }
    }
  }
  return inventory;
}

const inventory = deriveRecordInventory();

// ── The monitor's watched set, derived from its own watch list ──

/** The quoted names under a workflow_run `workflows:` list. */
function parseWatchList(workflowText) {
  const names = [];
  let inWorkflows = false;
  for (const line of workflowText.split('\n')) {
    const s = line.trim();
    if (inWorkflows) {
      if (s.startsWith('#') || s === '') continue;
      const m = s.match(/^- "(.*)"$/);
      if (m) {
        names.push(m[1]);
        continue;
      }
      inWorkflows = false;
      continue;
    }
    if (s === 'workflows:') inWorkflows = true;
  }
  return names;
}

// A script path (as an executed workflow line names it) -> the record
// the script emits. This is the same keyed-to-invocation shape the
// scan/lint/monitor wiring suites use; the record inventory above is
// the cross-check (a script named here must be in the inventory).
const SCRIPT_TO_RECORD = {
  'scripts/node_unit_summary.py': 'NODE_UNIT_TESTS_SUMMARY',
  'scripts/ts_unit_summary.py': 'TS_UNIT_TESTS_SUMMARY',
  'scripts/scan_summary.py': 'SCAN_SUMMARY',
  'scripts/fuzz_summary.py': 'FUZZ_SUMMARY',
  'scripts/registry_drift_summary.py': 'REGISTRY_DRIFT_SUMMARY',
  'scripts/auto_qa_report.py': 'AUTO_QA_SUMMARY',
  'scripts/render_smoke_summary.py': 'RENDER_SMOKE_SUMMARY',
  'scripts/lint_summary.py': 'LINT_SUMMARY',
  'scripts/monitor_summary.py': 'MONITOR_SUMMARY',
  'scripts/validate_marketplace.py': 'MARKETPLACE_QUALITY_SUMMARY',
  'scripts/check-card-test-coverage.sh': 'CARD_TEST_COVERAGE_SUMMARY',
};

/** The records one workflow file's executed lines emit. */
function recordsEmittedBy(workflowFile) {
  const text = readFileSync(
    new URL(`../.github/workflows/${workflowFile}`, import.meta.url),
    'utf8',
  );
  const lines = executedLines(text);
  const records = new Set();
  for (const [script, record] of Object.entries(SCRIPT_TO_RECORD)) {
    if (lines.some((line) => line.includes(script))) records.add(record);
  }
  // The pytest hook: python-unit-tests.yml runs `pytest tests/`, which
  // auto-loads the root conftest.py that emits the record.
  if (lines.some((line) => /pytest tests\//.test(line))) {
    records.add('PYTHON_UNIT_TESTS_SUMMARY');
  }
  // The patrol's own outcome record: emitted by the dispatcher mode
  // the patrol workflow's summary step runs.
  if (lines.some((line) => /startup_failure_patrol\.sh patrol-summary/.test(line))) {
    records.add('STARTUP_FAILURE_PATROL_SUMMARY');
  }
  // The one inline echo (TS_UNIT_TESTS_SUMMARY has no script).
  for (const line of lines) {
    const m = line.match(/echo "([A-Z0-9_]+_SUMMARY):/);
    if (m && !NOT_A_RECORD.has(m[1])) records.add(m[1]);
  }
  return records;
}

// Display name -> workflow file, from each workflow's own `name:` line.
function workflowFileByName() {
  const dir = new URL('../.github/workflows/', import.meta.url).pathname;
  const byName = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.yml'))) {
    const m = readFileSync(`${dir}/${file}`, 'utf8').match(/^name: (.+)$/m);
    if (m) byName[m[1].trim()] = file;
  }
  return byName;
}

const watchedNames = parseWatchList(monitorWorkflow);
const byName = workflowFileByName();

/** The records the monitored workflows emit: name -> sorted records. */
function watchedWorkflowRecords() {
  const mapping = new Map();
  for (const name of watchedNames) {
    const file = byName[name];
    mapping.set(name, file ? [...recordsEmittedBy(file)].sort() : []);
  }
  return mapping;
}

const watched = watchedWorkflowRecords();

// ── The auto-qa enumeration arm (both directions) ──

// The enumeration's parenthetical, from the completeness claim to the
// sentence's end (the next sentence after the closing parenthesis).
const ENUMERATION_RE =
  /every other workflow in this\s+repo already has \(([\s\S]*?)\)\. The contract is/;

test('the auto-qa runbook still carries the family completeness claim', () => {
  // The slicer's target: a rewrite that drops or rewords the claim
  // must update this suite's regex in the same change, not silently
  // empty every arm below.
  assert.match(
    autoQaRunbook,
    ENUMERATION_RE,
    "the auto-qa runbook no longer carries the 'every other workflow in this repo already has (...)' completeness claim this suite pins; update ENUMERATION_RE in tests/record-family-enumeration-drift.test.mjs in the same PR",
  );
});

test('the enumeration names every record family the tree emits', () => {
  const match = autoQaRunbook.match(ENUMERATION_RE);
  assert.ok(match, 'the enumeration must be sliceable (see the claim arm)');
  const enumerated = new Set(
    [...match[1].matchAll(/`([A-Z0-9_]+_SUMMARY):?`/g)].map((m) => m[1]),
  );
  const missing = [...inventory.keys()]
    .filter((name) => name !== 'AUTO_QA_SUMMARY') // the runbook's own record
    .filter((name) => !enumerated.has(name))
    .sort();
  assert.deepEqual(
    missing,
    [],
    `the auto-qa runbook's "every other workflow" enumeration omits record families the tree emits (${missing.join(', ')}): a completeness claim that skips a member teaches a reader the wrong record set (issue #1419's class, family-wide; add each name to the enumeration in the same PR that lands its record)`,
  );
});

test('the enumeration names no record the tree cannot produce', () => {
  const match = autoQaRunbook.match(ENUMERATION_RE);
  assert.ok(match, 'the enumeration must be sliceable (see the claim arm)');
  const enumerated = new Set(
    [...match[1].matchAll(/`([A-Z0-9_]+_SUMMARY):?`/g)].map((m) => m[1]),
  );
  const dead = [...enumerated]
    .filter((name) => name !== 'AUTO_QA_SUMMARY')
    .filter((name) => !inventory.has(name))
    .sort();
  assert.deepEqual(
    dead,
    [],
    `the auto-qa runbook's enumeration names record families no emitting site defines (${dead.join(', ')}): a renamed or deleted record must take its enumeration line with it (the mirror of the omission arm)`,
  );
});

test('the derivation found the family the docs describe', () => {
  // The guard on the guard: a derivation that reads zero records
  // (a moved directory, a renamed constant shape) would make the
  // omission arm above vacuously green. The pre-fix tree carried
  // seventeen families; the count may grow but not shrink below the
  // indexed set the SLO table already names.
  assert.ok(
    inventory.size >= 17,
    `the record-inventory derivation found only ${inventory.size} families (expected at least the seventeen the SLO table indexes); if an emitting shape changed, update recordsInText in this suite in the same change`,
  );
});

// ── The monitor runbook's watched-set arm (both directions) ──

// The sentence: from "Every workflow the monitor watches" to the
// semicolon before "the monitor pair itself".
const WATCHED_SENTENCE_RE =
  /Every workflow the monitor watches now emits a record\s+\(([\s\S]*?)\); the monitor\s+pair itself/;

test('the monitor runbook still carries the watched-set sentence', () => {
  assert.match(
    monitorRunbook,
    WATCHED_SENTENCE_RE,
    'the monitor runbook no longer carries the "Every workflow the monitor watches now emits a record (...)" sentence this suite pins; update WATCHED_SENTENCE_RE in tests/record-family-enumeration-drift.test.mjs in the same PR',
  );
});

test('the watched-set sentence names exactly the watched workflows with records', () => {
  const match = monitorRunbook.match(WATCHED_SENTENCE_RE);
  assert.ok(match, 'the watched-set sentence must be sliceable (see its claim arm)');
  const named = new Set(
    [...match[1].matchAll(/`([A-Z0-9_]+_SUMMARY):?`/g)].map((m) => m[1]),
  );
  // The expected set: every record any watched workflow emits, minus
  // the watcher's own absence (it emits nothing yet - SLO 11's
  // not-yet-observed state - so it contributes no member) and deduped
  // across the three SCAN_SUMMARY watchers.
  const expected = new Set();
  for (const records of watched.values()) {
    for (const record of records) expected.add(record);
  }
  const missing = [...expected].filter((r) => !named.has(r)).sort();
  const extra = [...named].filter((r) => !expected.has(r)).sort();
  assert.deepEqual(
    missing,
    [],
    `the monitor runbook's watched-set sentence omits records the monitor's own watch list observes (${missing.join(', ')}): derive the set from workflow-failure-issue.yml's workflows: list (issue #1439's second half)`,
  );
  assert.deepEqual(
    extra,
    [],
    `the monitor runbook's watched-set sentence names records whose workflows are NOT on the monitor's watch list (${extra.join(', ')}): the monitor cannot watch pull_request-gated workflows, so the sentence must not assert it does (the LINT_SUMMARY defect issue #1439 filed)`,
  );
});

test('the watched-set derivation found the watch list the workflow carries', () => {
  // The guard on the guard: an empty watch list (a trigger refactor)
  // would make the omission arm above vacuously green. The monitor
  // has carried eleven watched workflows since the mutual-watch pair
  // landed; the count may change but not silently empty.
  assert.ok(
    watchedNames.length >= 11,
    `the watch-list derivation found only ${watchedNames.length} names under workflow-failure-issue.yml's workflows: list; if the trigger shape changed, update parseWatchList in this suite in the same change`,
  );
});

test('every record the watched-set mapping keys on exists in the inventory', () => {
  // The SCRIPT_TO_RECORD table is the one hand-maintained map this
  // suite carries; each entry must resolve to a record the inventory
  // derivation actually found (a renamed script or record breaks the
  // mapping here rather than silently dropping a watched member).
  for (const [script, record] of Object.entries(SCRIPT_TO_RECORD)) {
    assert.ok(
      inventory.has(record),
      `SCRIPT_TO_RECORD maps ${script} to ${record}, but no emitting site defines that record; update the table in this suite in the same change that renames the record`,
    );
  }
});
