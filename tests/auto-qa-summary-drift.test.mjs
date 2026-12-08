import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the auto-qa summary contract (issue #1110's folded telemetry
// variant): marketplace-auto-qa.yml's "Run full quality scan" step was the
// last workflow in the repo with no single-line machine-readable record.
// Unlike the registry-drift and render-smoke wiring, NO workflow edit was
// needed here: the scan step already calls scripts/auto_qa_report.py
// unconditionally (inside its continue-on-error step), so the record went
// live the moment the script gained it. These tests pin that contract:
//
//   - the script emits the AUTO_QA_SUMMARY: record (fixed keys, shared
//     step-summary writer, no private copy of the append-or-print logic);
//   - the unit-test suite covers the record builder and main() stdout;
//   - the runbook documents the record and its keys;
//   - SLO 16 tracks the record, matching rows 7/8/9/15's shape;
//   - README links the runbook row that mentions it;
//   - the workflow still calls the script (the wiring the record depends
//     on: if the workflow stops calling auto_qa_report.py, the record
//     stops being emitted and these docs all lie).
//
// This follows the convention tests/render-smoke-summary-drift.test.mjs
// and tests/registry-drift-summary-wiring-drift.test.mjs set: docs and
// code cannot drift apart silently.

const script = readFileSync(new URL('../scripts/auto_qa_report.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/scripts/test_auto_qa_report.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/auto-qa-pipeline-failure.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/marketplace-auto-qa.yml', import.meta.url), 'utf8');

test('the script emits the documented single-line record prefix', () => {
  // auto_qa_report.py routes the prefix through its SUMMARY_PREFIX
  // constant (same convention as validate_marketplace_lib/results.py),
  // so pin both halves: the constant and the f-string that uses it.
  assert.match(script, /SUMMARY_PREFIX = "AUTO_QA_SUMMARY:"/);
  assert.match(script, /return f"\{SUMMARY_PREFIX\} \{json\.dumps\(record\)\}"/);
});

test('the script reuses the shared step-summary writer, not a private copy', () => {
  // md_escape joins the import since the #1178-class render-boundary fix;
  // write_step_summary must stay (the shared writer) and md_escape must
  // stay (no raw PR-controlled strings into the markdown views).
  assert.match(script, /from step_summary_io import.*write_step_summary/);
  assert.match(script, /from step_summary_io import.*md_escape/);
});

test('the script keeps the record bounded: no free-text findings in it', () => {
  // The record is built only from counts and the status enum; the message
  // strings stay in the markdown views. If render_summary_json grew a
  // message parameter, this would break -- good.
  assert.doesNotMatch(script, /render_summary_json\((?:[^)]*message|message[^)]*)\)/);
});

test('the unit-test suite covers the record builder and main() stdout', () => {
  assert.ok(existsSync(new URL('../tests/scripts/test_auto_qa_report.py', import.meta.url)));
  assert.match(testsPy, /render_summary_json/);
  assert.match(testsPy, /overall_status/);
  assert.match(testsPy, /AUTO_QA_SUMMARY: /);
});

test('the runbook documents the record and names its keys', () => {
  assert.match(runbook, /AUTO_QA_SUMMARY: \{\.\.\.\}/);
  for (const key of ['error_count', 'warn_count', 'category_count', 'findings_total', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
});

test('SLO 16 tracks the auto-qa summary record and states its met status', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 16 |'));
  assert.ok(row, 'SLO.md lost its SLO 16 row for the auto-qa summary record');
  assert.match(row, /auto-qa-pipeline-failure\.md/, 'SLO 16 must link the runbook');
  assert.match(row, /\*\*met since/, 'SLO 16 row must state the record landed (same phrasing as SLO 15)');
  assert.match(row, /AUTO_QA_SUMMARY/, 'SLO 16 must name the record');
});

test('README links the runbook that documents the record', () => {
  assert.ok(readme.includes('runbooks/auto-qa-pipeline-failure.md'));
});

test('the workflow still calls the script the record lives in', () => {
  // The record needs no workflow edit to be emitted (the scan step calls
  // the script unconditionally), but it DOES need the call to keep
  // existing. If this fails because the workflow stopped calling
  // auto_qa_report.py, the record stopped being emitted: flip the runbook
  // section, SLO 16, and this test together in that PR.
  assert.match(
    workflow,
    /auto_qa_report\.py/,
    'marketplace-auto-qa.yml no longer calls auto_qa_report.py; the AUTO_QA_SUMMARY record stopped being emitted. Flip the runbook, SLO 16, and this test together',
  );
});
