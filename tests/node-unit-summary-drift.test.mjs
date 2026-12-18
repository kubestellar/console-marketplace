// Guards the node-unit-summary record contract (the telemetry finding
// folded into the triage tracker, SLO 9's node arm):
// python-unit-tests.yml's "Run node unit tests with coverage" step runs
// the repository's entire Node test suite (43 tests/*.test.mjs files, 421
// tests at the filing) at a hard 100% coverage gate and is the only CI
// step that runs them - while leaving no bounded, machine-readable record
// (verified on runs 50256932539 green and 50295452149 red, 2026-12-18:
// the green run's only structured line is the pytest record from
// conftest.py; the red run's "# fail 1" exists only as TAP free text and
// the pytest record never appears because its step is skipped after the
// node step fails - the failure path is the unmeasured path).
//
// These pins hold the script half, the docs and the workflow wiring state
// together in BOTH directions (the lint-summary-drift /
// monitor-summary-drift shape). The workflow half (an `if: always()`
// summary step after the node step) needs a workflows-capable lane, so
// while no executed workflow line invokes the script, the runbook must
// keep the not-yet wording anchored to `NODE_UNIT_TESTS_SUMMARY:`; the
// moment a step lands, the wording must flip in the same PR.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(new URL('../scripts/node_unit_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_node_unit_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/python-ts-unit-tests-ci-summary-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/python-unit-tests.yml', import.meta.url), 'utf8');

// A non-comment executed invocation of the script in the workflow: a
// comment mentioning the script does not wire it (the family's standard
// keying).
const wiredIn = (workflowText) =>
  workflowText
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('node_unit_summary.py'));

const wired = wiredIn(workflow);

// ── The script half stays shipped and shaped ──

test('the script emits the documented single-line record prefix', () => {
  assert.match(script, /SUMMARY_PREFIX = "NODE_UNIT_TESTS_SUMMARY:"/);
  assert.match(script, /f"\{SUMMARY_PREFIX\} \{json\.dumps\(record, sort_keys=True\)\}"/);
});

test('the script reuses the shared step-summary writer and escaper, not private copies', () => {
  // The bounded import span keeps a private copy defined later in the file
  // from satisfying the match (the render-smoke drift suite's regression
  // case).
  const fromImport = /from step_summary_io import(?:(?!^from |^import )[\s\S])*/m;
  assert.match(script, new RegExp(fromImport.source + 'write_step_summary', 'm'));
  assert.match(script, new RegExp(fromImport.source + 'md_escape', 'm'));
  assert.match(script, new RegExp(fromImport.source + 'validate_status_choices', 'm'));
});

test('the job leg carries the env-default re-validation guard too', () => {
  // Issue #1407's class: --job's default is env-sourced (JOB), so
  // argparse's choices check never sees a typo'd env value; the call pin
  // (not just the import) is what holds the guard on this leg.
  assert.match(script, /validate_choices_default\(\s*parser,\s*"--job",\s*args\.job,\s*"JOB",\s*sorted\(JOB_CHOICES\)/);
});

test('the count legs are parsed from the TAP text, never pasted', () => {
  // The #810 lesson: an arm with no measurement reports a stale count
  // forever. The counts must come from parse_tap_counts over the step's
  // own TAP lines, never a literal in the record builder.
  assert.match(script, /parse_tap_counts/);
  assert.match(script, /TAP_COUNT_KEYS/);
  assert.doesNotMatch(script, /"tests_total":\s*\d/);
  assert.doesNotMatch(script, /"tests_passed":\s*\d/);
});

test('the TAP count keys are the four lines node itself prints', () => {
  // The parser's target shape: node's test runner prints exactly these
  // summary lines at the end of every --test run; a key edit is a
  // record-shape change that must ride with the unit tests' target arm.
  assert.match(script, /"tests": "tests_total"/);
  assert.match(script, /"pass": "tests_passed"/);
  assert.match(script, /"fail": "tests_failed"/);
  assert.match(script, /"skipped": "tests_skipped"/);
});

test('the exit contract carries the verdict after the record is emitted', () => {
  // Emit-before-exit (the patrol-summary contract): an unmeasured or
  // failing leg must not read as a green step either.
  assert.match(script, /return 0 if args\.status == "pass" else 1/);
  assert.match(script, /print\(f"\{SUMMARY_PREFIX\}/);
});

test('the unit-test suite exists and covers the polarity arms', () => {
  assert.ok(existsSync(new URL('../tests/test_node_unit_summary.py', import.meta.url)));
  assert.match(testsPy, /test_an_unknown_status_emits_the_record_then_exits_nonzero/);
  assert.match(testsPy, /test_an_env_sourced_typo_status_is_refused/);
  assert.match(testsPy, /test_a_missing_tap_input_maps_every_leg_unknown_never_zero/);
  assert.match(testsPy, /test_an_unreadable_tap_file_maps_every_leg_unknown_never_zero/);
  assert.match(testsPy, /test_a_per_test_line_cannot_pose_as_a_summary_count/);
});

// ── The runbook documents the record and its keys ──

test('the runbook documents the node-arm record and names its keys', () => {
  assert.match(runbook, /NODE_UNIT_TESTS_SUMMARY: \{\.\.\.\}/);
  for (const key of ['job', 'status', 'tests_total', 'tests_passed', 'tests_failed', 'tests_skipped', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
});

test('the runbook carries the exact workflow step spec for the applying lane', () => {
  // The Applying-the-Fix section is the workflows lane's spec (this lane's
  // token cannot push .github/workflows/**): the node arm's step text must
  // stay there so the landing PR is mechanical.
  assert.match(runbook, /node_unit_summary\.py/);
  assert.match(runbook, /--status/);
});

// ── The wiring state stays honest in both directions ──

test('while the workflow is unwired, the runbook keeps the not-yet wording', () => {
  // Both directions: while the step is absent, the runbook's node-arm
  // status must say the workflow half is not yet wired (the manual command
  // is the only way to get a record); once the step lands, the wording
  // must drop in the same change.
  if (!wired) {
    assert.match(
      runbook,
      /the node arm's workflow half is not yet wired/,
      'the node-unit-summary wiring is absent but the runbook does not say so; the node-arm status must keep the not-yet wording anchored to the NODE_UNIT_TESTS_SUMMARY record',
    );
  } else {
    assert.doesNotMatch(
      runbook,
      /the node arm's workflow half is not yet wired/,
      'the workflow invokes node_unit_summary.py but the runbook still says the node arm is unwired; flip the node-arm status in the same PR',
    );
  }
});

test('the wired state, when complete, keeps the step in the workflow', () => {
  // The mirror arm: once the workflow invokes the script (this test is
  // what holds it there), a workflow that drops its step fails here first
  // while the runbook says the record is wired.
  if (wired) {
    assert.ok(
      workflow.split('\n').some((line) => !line.trim().startsWith('#') && line.includes('node_unit_summary.py')),
      'python-unit-tests.yml lost the node_unit_summary.py invocation while the wiring state is complete; restore it or flip the runbook back to the unwired state in the same change',
    );
  }
});

// ── The SLO table and the README index row ──

test('SLO 9 tracks the node-arm record', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 9 |'));
  assert.ok(row, 'runbooks/SLO.md lost its row 9 for the unit-test record');
  assert.match(row, /NODE_UNIT_TESTS_SUMMARY/, 'SLO 9 must name the node-arm record');
});

test('README names the node-arm record on the unit-test runbook row', () => {
  // The lookup is scoped to table rows (issue #1394's lesson: a bare
  // .find() on any line hits the Repository Structure tree first).
  const row = readme
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('python-ts-unit-tests-ci-summary-gap.md'));
  assert.ok(row, 'the README Operational Runbooks row must stay findable');
  assert.match(row, /NODE_UNIT_TESTS_SUMMARY/, 'the README row must name the node-arm record');
});

// ── The runbook's unit-test count is derived from the file (the #1405
// shape; the scan suite's #1410 incident lesson) ──

const testPyCount = (testsPy.match(/^def test/gm) ?? []).length;
const verificationSection = runbook
  .split('## Node-arm Verification', 2)[1]
  ?.split('\n## ', 1)[0] ?? '';

test('the runbook states the unit-test count the test file actually carries', () => {
  // A count claim exists as a fact about the tree ("what unit-tested
  // means"); pin its form so the section cannot drift into prose with no
  // number at all (the #1410 finding's sibling, caught only by audit).
  assert.match(
    verificationSection,
    new RegExp(`\\b${testPyCount} tests\\b`),
    `tests/test_node_unit_summary.py carries ${testPyCount} tests but the runbook's node-arm Verification section does not state that count: recompute the number from the file (the source-driven count shape, PR #1406, the #1410 incident class) whenever the suite grows`,
  );
});
