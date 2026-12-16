import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the render-smoke summary contract (runbooks/render-smoke-ci-summary-gap.md):
// the script half of SLO 15 exists and emits the record the runbook documents, the
// runbook/SLO/README references stay intact, and the workflow wiring has landed
// exactly as the runbook's Current Status says (a workflows-permission lane pushed
// it, closing the last summary-less workflow in the repo; these tests fail if
// someone removes the workflow step while the runbook still says it is wired).

const script = readFileSync(new URL('../scripts/render_smoke_summary.py', import.meta.url), 'utf8');
const tests_py = readFileSync(new URL('../tests/test_render_smoke_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/render-smoke-ci-summary-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/console-render-smoke.yml', import.meta.url), 'utf8');

test('the script emits the documented single-line record prefix', () => {
  assert.match(script, /RENDER_SMOKE_SUMMARY: \{json\.dumps\(record\)\}/);
});

test('the script reuses the shared step-summary writer, not a private copy', () => {
  // md_escape joins the import since the #1178-class render-boundary
  // fix; write_step_summary must stay (the shared writer, not a private
  // copy) and md_escape must stay (no raw PR-controlled strings).
  // The pattern spans the parenthesized multi-line import form too
  // (the shape a three-name import needs under line-length limits),
  // but stays bounded by the next top-level import so a name imported
  // from a different module never satisfies the match. The rebuilt
  // RegExp must carry the original's 'm' flag: without it ^from /
  // ^import stop anchoring at line starts, the terminator lookahead
  // never fires, and the span runs to end of file - so a regressed
  // script importing only one name and defining private copies of the
  // others later in the file would still pass (verified by the
  // regression case below).
  const fromImport = /from step_summary_io import(?:(?!^from |^import )[\s\S])*/m;
  assert.match(script, new RegExp(fromImport.source + 'write_step_summary', 'm'));
  assert.match(script, new RegExp(fromImport.source + 'md_escape', 'm'));
});

test('the import span stays bounded: a private copy later in the file fails the match', () => {
  // The regression case the comment above names. The rebuilt RegExp must
  // carry the 'm' flag: without it the span runs to end of file and a
  // regressed script (one-name import plus private write_step_summary /
  // md_escape defs further down) passes the shared-writer assertions
  // above. This test rebuilds that regressed script from the real one and
  // requires both name assertions to fail on it.
  const fromImport = /from step_summary_io import(?:(?!^from |^import )[\s\S])*/m;
  const importBlock = /from step_summary_io import \([\s\S]*?\)/;
  assert.ok(importBlock.test(script), 'expected the parenthesized step_summary_io import');
  const regressed = script
    .replace(importBlock, 'from step_summary_io import (\n    validate_status_choices,\n)')
    + '\n\ndef md_escape(value):\n    return value\n\ndef write_step_summary(path, text):\n    with open(path, "w") as handle:\n        handle.write(text)\n';
  // the regressed script defines private copies, so neither name may be
  // found inside the bounded step_summary_io import span
  assert.doesNotMatch(
    regressed,
    new RegExp(fromImport.source + 'write_step_summary', 'm'),
    'write_step_summary must come from the import span, not a later private def',
  );
  assert.doesNotMatch(
    regressed,
    new RegExp(fromImport.source + 'md_escape', 'm'),
    'md_escape must come from the import span, not a later private def',
  );
});

test('the script reads the committed sample and registry, not CLI-supplied ids', () => {
  assert.match(script, /smoke-sample\.json/);
  assert.match(script, /registry\.json/);
});

test('the script takes the Playwright report path from --results-json', () => {
  assert.match(script, /--results-json/);
  assert.match(script, /test-results.*results\.json/);
});

test('the unit-test suite exists for the script', () => {
  assert.ok(existsSync(new URL('../tests/test_render_smoke_summary.py', import.meta.url)));
  assert.match(tests_py, /read_results_json/);
  assert.match(tests_py, /read_sample/);
});

test('the runbook exists, documents the landed workflow wiring, and names the record keys', () => {
  assert.match(runbook, /## Current Status/);
  assert.match(runbook, /\*\*Landed 2026-12-05\*\*/);
  assert.match(runbook, /RENDER_SMOKE_SUMMARY: \{\.\.\.\}/);
  for (const key of ['sample_total', 'registry_coverage_pct', 'tests_flaky', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
});

test('SLO 15 tracks the render-smoke summary record and states its met status', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 15 |'));
  assert.ok(row, 'SLO.md lost its SLO 15 row for the render-smoke summary record');
  assert.match(row, /render-smoke-ci-summary-gap\.md/, 'SLO 15 must link the runbook');
  assert.match(row, /\*\*met since/, 'SLO 15 row must state the wiring landed (same phrasing as SLO 13/14)');
});

test('README links the render-smoke summary runbook', () => {
  assert.ok(readme.includes('runbooks/render-smoke-ci-summary-gap.md'));
});

test('the workflow wiring has landed, matching the runbook Current Status', () => {
  // The workflows-permission lane pushed the runbook's step. If this fails,
  // the workflow step was removed: update the runbook's Current Status,
  // SLO 15's mechanism column, and this test together in that PR.
  assert.match(
    workflow,
    /render_smoke_summary\.py/,
    'console-render-smoke.yml no longer calls render_smoke_summary.py; flip the runbook Current Status, SLO 15, and this test',
  );
  // The step must run on green and red runs alike, and feed the step's own
  // outcome to the script (the runbook contract).
  assert.match(workflow, /if: always\(\)/);
  assert.match(workflow, /steps\.smoke\.outcome/);
  assert.match(workflow, /id: smoke/);
  assert.match(workflow, /actions\/setup-python@/);
});

// ── The runbook's unit-test count is derived from the file (the #1405
// shape, extended after the #1410 incident) ──
//
// The scan runbook's count pin (tests/scan-summary-wiring-drift.test.mjs,
// PR #1406) reddened main's Python Unit Tests run on 2026-12-16 exactly as
// designed: PR #1408 branched from cc0fd6a, before #1406 landed, added two
// tests to tests/test_scan_summary.py on a tree where the count claim had
// no pin, and merged 61 seconds after #1406 armed it. The render-smoke
// runbook's count claim had drifted the same way with no pin: sec-check's
// #1210 render-boundary fix (390a91b, 2026-12-08) added one test to
// tests/test_render_smoke_summary.py (36 -> 37) and the Verification
// section kept claiming 36, undetected on main until the #1410 audit.
// Unlike the flat scan/lint suites, this file carries its tests in
// classes (TestReadSample, TestReadResultsJson, ...), so the count is
// flat-plus-class-indented defs - the same count pytest collects (37).
const renderSmokeTestCount =
  (tests_py.match(/^def test/gm) ?? []).length +
  (tests_py.match(/^ {4}def test/gm) ?? []).length;
const renderSmokeVerificationSection = runbook
  .split('## Verification', 2)[1]
  ?.split('\n## ', 1)[0] ?? '';

test('the runbook states the unit-test count the test file actually carries', () => {
  // The count claim exists as a fact about the tree ("what unit-tested
  // means"); pin its form so the section cannot drift into prose with no
  // number at all (the #1410 finding's sibling, caught only by audit).
  assert.match(
    renderSmokeVerificationSection,
    new RegExp(`\\b${renderSmokeTestCount} tests\\b`),
    `tests/test_render_smoke_summary.py carries ${renderSmokeTestCount} tests but the runbook's Verification section does not state that count: recompute the number from the file (the source-driven count shape, PR #1406, the #1410 incident class) whenever the suite grows`,
  );
});
