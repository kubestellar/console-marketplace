// Guards the TS-unit-summary record contract (the zero-parse defect
// finding): ts-unit-tests.yml's "TypeScript unit test observability
// summary" step has emitted
// TS_UNIT_TESTS_SUMMARY: {"tests_passed":0,"tests_failed":0,...} on
// EVERY run since the record landed (commit cd698b0, PR #753,
// 2026-09-17) - including green main runs whose vitest output prints
// "Tests  708 passed (708)" (verified live 2026-12-18 on runs
// 50295299520 / 50278961148 / 50278202888 and on the 2026-10-06 run
// 37405896806 whose 616 passing tests read the same zero pair). The
// mechanism: vitest writes ANSI-colored summary lines into the tee'd
// /tmp/vitest-output.log (each line begins ESC[2m), the step's parse
// greps are line-anchored (grep -E '^ *Test Files' / '^ *Tests'), the
// anchor never matches, TESTS_LINE stays empty, and the counts default
// to the || echo 0 fallback on every run - a clean zero-count shape
// standing in for a 708-test green run, and a red run reading
// tests_failed 0 while failing.
//
// These pins hold the script half, the docs and the workflow wiring
// state together in BOTH directions (the node-unit-summary-drift /
// lint-summary-drift shape). The workflow half (swapping the broken
// inline greps for the script, or fixing the greps) needs a
// workflows-capable lane, so while no executed workflow line invokes the
// script, the runbook must keep the zero-parse wording anchored to
// TS_UNIT_TESTS_SUMMARY:; the moment the workflow's step lands the fix,
// the wording must flip in the same PR.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(new URL('../scripts/ts_unit_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_ts_unit_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/python-ts-unit-tests-ci-summary-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/ts-unit-tests.yml', import.meta.url), 'utf8');

// A non-comment executed invocation of the script in the workflow: a
// comment mentioning the script does not wire it (the family's standard
// keying).
const wiredIn = (workflowText) =>
  workflowText
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('ts_unit_summary.py'));

const wired = wiredIn(workflow);

// ── The script half stays shipped and shaped ──

test('the script emits the documented single-line record prefix', () => {
  assert.match(script, /SUMMARY_PREFIX = "TS_UNIT_TESTS_SUMMARY:"/);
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

test('the count legs are parsed from the vitest text after an ANSI strip, never pasted', () => {
  // The #810 lesson plus this finding's own mechanism: an arm whose
  // parse cannot see the real line reports a stale (or zero) count
  // forever. The counts must come from parse_vitest_counts over the
  // step's own log AFTER strip_ansi, never a literal in the record
  // builder.
  assert.match(script, /parse_vitest_counts/);
  assert.match(script, /strip_ansi/);
  assert.match(script, /strip_ansi\(log_text\)/);
  assert.doesNotMatch(script, /"tests_passed":\s*\d/);
  assert.doesNotMatch(script, /"tests_failed":\s*\d/);
});

test('the ANSI strip is the CSI class, mechanical and total', () => {
  // A partial strip would re-create the defect the day vitest adopts a
  // sequence the strip misses; the pattern must cover the whole CSI
  // grammar, not a hand-listed SGR subset.
  assert.match(script, /ANSI_ESCAPE_RE = re\.compile\(r"\\x1b\\\[\[0-9;\?\]\*\[ -\/\]\*\[@-~\]"\)/);
});

test('the exit contract carries the verdict after the record is emitted', () => {
  // Emit-before-exit (the patrol-summary contract): an unmeasured or
  // failing leg must not read as a green step either.
  assert.match(script, /return 0 if args\.status == "pass" else 1/);
  assert.match(script, /print\(f"\{SUMMARY_PREFIX\}/);
});

test('the unit-test suite exists and covers the polarity arms', () => {
  assert.ok(existsSync(new URL('../tests/test_ts_unit_summary.py', import.meta.url)));
  assert.match(testsPy, /test_the_colored_ci_log_parses_to_the_real_counts/);
  assert.match(testsPy, /test_an_empty_log_maps_every_leg_unknown_never_zero/);
  assert.match(testsPy, /test_an_unreadable_log_file_maps_every_leg_unknown/);
  assert.match(testsPy, /test_an_env_sourced_typo_status_is_refused/);
  assert.match(testsPy, /test_the_mixed_verdict_line_parses_both_counts/);
  assert.match(testsPy, /test_a_per_test_line_cannot_pose_as_a_summary_count/);
});

// ── The runbook documents the defect and the record's keys ──

test('the runbook documents the TS-arm zero-parse defect and its mechanism', () => {
  assert.match(runbook, /zero-parse defect/);
  assert.match(runbook, /ESC\[2m|ANSI/);
  assert.match(runbook, /tests_passed.:0/);
});

test('the runbook documents the record and names its keys', () => {
  assert.match(runbook, /TS_UNIT_TESTS_SUMMARY: \{\.\.\.\}/);
  for (const key of ['job', 'status', 'files_total', 'files_passed', 'tests_total', 'tests_passed', 'tests_failed', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
});

test('the runbook carries the exact workflow step spec for the applying lane', () => {
  // The Applying-the-Fix section is the workflows lane's spec (this lane's
  // token cannot push .github/workflows/**): the TS arm's replacement
  // step text must stay there so the landing PR is mechanical.
  assert.match(runbook, /ts_unit_summary\.py/);
  assert.match(runbook, /--vitest-log/);
});

// ── The wiring state stays honest in both directions ──

test('while the workflow keeps the broken inline parse, the runbook keeps the zero-parse wording', () => {
  // Both directions: while the workflow still runs the broken inline
  // greps (the zero-parse state), the runbook's TS-arm status must say
  // the record's count legs read zero on every run; once a workflows
  // lane lands the script invocation (or a fixed parse), the wording
  // must drop in the same change.
  if (!wired) {
    assert.match(
      runbook,
      /the TS arm's count legs read zero on every run/,
      'the ts-unit-summary wiring is absent but the runbook does not say so; the TS-arm status must keep the zero-parse wording anchored to the TS_UNIT_TESTS_SUMMARY record',
    );
  } else {
    assert.doesNotMatch(
      runbook,
      /the TS arm's count legs read zero on every run/,
      'the workflow invokes ts_unit_summary.py but the runbook still says the TS arm reads zero; flip the TS-arm status in the same PR',
    );
  }
});

test('the wired state, when complete, keeps the script invocation in the workflow', () => {
  // The mirror arm: once the workflow invokes the script (this test is
  // what holds it there), a workflow that drops its step fails here
  // first while the runbook says the record is wired.
  if (wired) {
    assert.ok(
      workflow.split('\n').some((line) => !line.trim().startsWith('#') && line.includes('ts_unit_summary.py')),
      'ts-unit-tests.yml lost the ts_unit_summary.py invocation while the wiring state is complete; restore it or flip the runbook back to the zero-parse state in the same change',
    );
  }
});

// ── The SLO table and the README index row ──

test('SLO 9 tracks the TS-arm record state', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 9 |'));
  assert.ok(row, 'runbooks/SLO.md lost its row 9 for the unit-test record');
  assert.match(row, /TS_UNIT_TESTS_SUMMARY/, 'SLO 9 must name the TS-arm record');
  assert.match(row, /zero-parse/, "SLO 9's mechanism must name the zero-parse defect while it is live");
});

test('README names the TS-arm record state on the unit-test runbook row', () => {
  // The lookup is scoped to table rows (issue #1394's lesson: a bare
  // .find() on any line hits the Repository Structure tree first).
  const row = readme
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('python-ts-unit-tests-ci-summary-gap.md'));
  assert.ok(row, 'the README Operational Runbooks row must stay findable');
  assert.match(row, /TS_UNIT_TESTS_SUMMARY/, 'the README row must name the TS-arm record');
});

// ── The runbook's unit-test count is derived from the file (the #1405
// shape; the scan suite's #1410 incident lesson) ──

const testPyCount = (testsPy.match(/^def test/gm) ?? []).length;
const verificationSection = runbook
  .split('## TS-arm Verification', 2)[1]
  ?.split('\n## ', 1)[0] ?? '';

test('the runbook states the unit-test count the test file actually carries', () => {
  // A count claim exists as a fact about the tree ("what unit-tested
  // means"); pin its form so the section cannot drift into prose with no
  // number at all (the #1410 finding's sibling, caught only by audit).
  assert.match(
    verificationSection,
    new RegExp(`\\b${testPyCount} tests\\b`),
    `tests/test_ts_unit_summary.py carries ${testPyCount} tests but the runbook's TS-arm Verification section does not state that count: recompute the number from the file (the source-driven count shape, PR #1406, the #1410 incident class) whenever the suite grows`,
  );
});
