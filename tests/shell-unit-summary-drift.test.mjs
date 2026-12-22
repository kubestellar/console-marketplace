// Guards the shell-unit-summary record contract (issue #1487, the
// record family's last measurement surface): the three shell
// regression suites run by name in CI - test_apply-branch-protection.sh
// and test_startup_failure_patrol.sh in python-unit-tests.yml's "Run
// shell unit tests" step, test_check-card-test-coverage.sh in
// card-test-coverage-check.yml's "Run shell unit tests for the gate
// script" step - carried 756 assertions on a main run (patrol 714,
// branch-protection 5, card-coverage 37; three times the pytest arm's
// suite) while leaving no *_SUMMARY record: the runners' verdict lines
// are free text in two different formats ("Results: 5 passed, 0
// failed" and "PASS: 714   FAIL: 0"), and the one record the workflow
// emits (conftest.py's PYTHON_UNIT_TESTS_SUMMARY) never fires on the
// failure path because the pytest step is skipped after a red shell
// step (verified live on green main run 51068061326, 2026-12-22: the
// job's log carries exactly one structured line - the pytest record -
// while the shell step's 719 assertions leave zero).
//
// These pins hold the script half, the three runners' wired tails, the
// docs and the wiring state together in BOTH directions (the
// node-unit-summary-drift / ts-unit-summary-drift shape). Unlike the
// node arm, no workflow edit is needed: the runners are invoked by
// name and $GITHUB_STEP_SUMMARY is a runner-provided env var present
// in every step, so the emission rides each runner's own tail - the
// conftest.py shape applied to shell. While a runner's tail carries no
// executed shell_unit_summary.py invocation, the runbook must keep the
// not-yet wording anchored to SHELL_UNIT_TESTS_SUMMARY:; the moment a
// tail's step lands, the wording must flip in the same PR.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(new URL('../scripts/shell_unit_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_shell_unit_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/python-ts-unit-tests-ci-summary-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

// The three runners whose tails emit the record, keyed by the job leg
// each tail passes (one runner per job; the record never aggregates
// across runners, so a runner's counts describe its own suite alone).
const RUNNERS = [
  {
    runner: '../scripts/test_apply-branch-protection.sh',
    job: 'apply-branch-protection',
    workflow: '.github/workflows/python-unit-tests.yml',
  },
  {
    runner: '../scripts/test_startup_failure_patrol.sh',
    job: 'startup-failure-patrol',
    workflow: '.github/workflows/python-unit-tests.yml',
  },
  {
    runner: '../scripts/test_check-card-test-coverage.sh',
    job: 'card-test-coverage',
    workflow: '.github/workflows/card-test-coverage-check.yml',
  },
];

const runnerText = (rel) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8');

// A non-comment executed invocation of the script in a runner: a
// comment mentioning the script does not wire it (the family's
// standard keying, from the workflow wiring pins).
const wiredIn = (runnerBody) =>
  runnerBody
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('shell_unit_summary.py'));

const wiredRunners = RUNNERS.map(({ runner, job }) => ({
  job,
  wired: wiredIn(runnerText(runner)),
}));
const allWired = wiredRunners.every(({ wired }) => wired);

// ── The script half stays shipped and shaped ──

test('the script emits the documented single-line record prefix', () => {
  assert.match(script, /SUMMARY_PREFIX = "SHELL_UNIT_TESTS_SUMMARY:"/);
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

test('the count legs are parsed from the suite text, never pasted', () => {
  // The #810 lesson: an arm with no measurement reports a stale count
  // forever. The counts must come from parse_suite_counts over the
  // runner's own verdict line, never a literal in the record builder.
  assert.match(script, /parse_suite_counts/);
  assert.doesNotMatch(script, /"assertions_passed":\s*\d/);
  assert.doesNotMatch(script, /"assertions_failed":\s*\d/);
});

test('the parser targets the two verdict-line grammars the runners print', () => {
  // The parser's target shape: the exact two anchored lines the runners
  // print after their last assertion; a grammar edit is a record-shape
  // change that must ride with the unit tests' target arms. The literal
  // bodies are pinned as exact strings (not rebuilt regexes) so the
  // anchors and the two bound count groups stay part of the contract.
  assert.match(script, /PASS_LINE_RE = re\.compile/);
  assert.match(script, /RESULTS_LINE_RE = re\.compile/);
  assert.ok(
    script.includes('PASS_LINE_RE = re.compile(r"^PASS:\\s*(\\d+)\\s+FAIL:\\s*(\\d+)\\s*$")'),
    'the PASS verdict grammar must stay anchored (^...$) with both count groups bound',
  );
  assert.ok(
    script.includes('RESULTS_LINE_RE = re.compile(r"^Results:\\s*(\\d+)\\s+passed,\\s*(\\d+)\\s+failed\\s*$")'),
    'the Results verdict grammar must stay anchored (^...$) with both count groups bound',
  );
});

test('the exit contract carries the verdict after the record is emitted', () => {
  // Emit-before-exit (the patrol-summary contract): an unmeasured or
  // failing leg must not read as a green step either.
  assert.match(script, /return 0 if args\.status == "pass" else 1/);
  assert.match(script, /print\(f"\{SUMMARY_PREFIX\}/);
});

test('the unit-test suite exists and covers the polarity arms', () => {
  assert.ok(existsSync(new URL('../tests/test_shell_unit_summary.py', import.meta.url)));
  assert.match(testsPy, /test_an_unknown_status_emits_the_record_then_exits_nonzero/);
  assert.match(testsPy, /test_an_env_sourced_typo_status_is_refused/);
  assert.match(testsPy, /test_a_missing_suite_input_maps_every_leg_unknown_never_zero/);
  assert.match(testsPy, /test_an_unreadable_suite_log_maps_every_leg_unknown_never_zero/);
  assert.match(testsPy, /test_a_progress_line_cannot_pose_as_the_verdict_line/);
  assert.match(testsPy, /test_a_digit_lookalike_count_refuses_the_whole_line/);
});

// ── The runbook documents the record and its keys ──

test('the runbook documents the shell-arm record and names its keys', () => {
  assert.match(runbook, /SHELL_UNIT_TESTS_SUMMARY: \{\.\.\.\}/);
  for (const key of ['job', 'status', 'assertions_total', 'assertions_passed', 'assertions_failed', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
});

test('the runbook documents the shell arm as workflow-edit-free', () => {
  // The load-bearing distinction from the node arm: the shell arm's
  // emission rides the runners' own tails (the conftest.py shape), so
  // no workflows-capable lane is needed. A reader who assumes the node
  // arm's parked shape applies here under-waits for a record that
  // already emits.
  assert.match(runbook, /SHELL_UNIT_TESTS_SUMMARY/);
  const shellSection = runbook
    .split('## The shell unit-test arm', 2)[1]
    ?.split('\n## ', 1)[0] ?? '';
  assert.ok(
    shellSection.length > 0,
    'the runbook must carry a "## The shell unit-test arm" section',
  );
  assert.match(
    shellSection,
    /no workflow edit/,
    'the shell-arm section must state that the emission needs no workflow edit (the conftest.py shape), the distinction from the node arm',
  );
});

// ── The wiring state stays honest in both directions, per runner ──

test('while any runner is unwired, the runbook keeps the not-yet wording', () => {
  // Both directions: while a runner's tail carries no executed
  // shell_unit_summary.py invocation, the runbook's shell-arm status
  // must say so; once every tail's step lands, the wording must drop
  // in the same change.
  if (!allWired) {
    assert.match(
      runbook,
      /the shell arm's runner wiring is not yet complete/,
      'a shell runner is unwired but the runbook does not say so; the shell-arm status must keep the not-yet wording anchored to the SHELL_UNIT_TESTS_SUMMARY record',
    );
  } else {
    assert.doesNotMatch(
      runbook,
      /the shell arm's runner wiring is not yet complete/,
      'every shell runner invokes shell_unit_summary.py but the runbook still says the shell arm is unwired; flip the shell-arm status in the same PR',
    );
  }
});

for (const { runner, job } of RUNNERS) {
  test(`the wired state, when complete, keeps the step in ${runner}`, () => {
    // The mirror arm: once a runner's tail invokes the script (this
    // test is what holds it there), a runner that drops its step fails
    // here first while the runbook says the record is wired.
    if (wiredRunners.find((r) => r.job === job).wired) {
      assert.ok(
        wiredIn(runnerText(runner)),
        `${runner} lost the shell_unit_summary.py invocation while the wiring state is complete; restore it or flip the runbook back to the unwired state in the same change`,
      );
    }
  });

  test(`each wired runner's tail names its own job leg (${job})`, () => {
    // One job leg per runner: a tail that passes another runner's job
    // leg (a copy-paste between the three tails) records the wrong
    // suite's name on every run while every count stays right - the
    // misattribution only this per-runner pin catches.
    if (wiredRunners.find((r) => r.job === job).wired) {
      const body = runnerText(runner);
      assert.ok(
        body.includes(`--job ${job}`),
        `${runner} must pass --job ${job} (its own suite's job leg) to shell_unit_summary.py`,
      );
    }
  });

  test(`each wired runner's tail derives its status from its own FAIL counter (${job})`, () => {
    // The status leg must key on the runner's own FAIL counter, not a
    // pasted pass: a red suite whose record reads pass is the polarity
    // violation the record exists to prevent.
    if (wiredRunners.find((r) => r.job === job).wired) {
      const body = runnerText(runner);
      assert.match(
        body,
        /suite_status="pass"/,
        `${runner}'s tail must derive suite_status from its own PASS/FAIL counters`,
      );
      assert.match(
        body,
        /suite_status="fail"/,
        `${runner}'s tail must carry the fail arm of the status derivation`,
      );
    }
  });
}

// ── The SLO table and the README index row ──

test('SLO 9 tracks the shell-arm record', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 9 |'));
  assert.ok(row, 'runbooks/SLO.md lost its row 9 for the unit-test record');
  assert.match(row, /SHELL_UNIT_TESTS_SUMMARY/, 'SLO 9 must name the shell-arm record');
});

test('README names the shell-arm record on the unit-test runbook row', () => {
  // The lookup is scoped to table rows (issue #1394's lesson: a bare
  // .find() on any line hits the Repository Structure tree first).
  const row = readme
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('python-ts-unit-tests-ci-summary-gap.md'));
  assert.ok(row, 'the README Operational Runbooks row must stay findable');
  assert.match(row, /SHELL_UNIT_TESTS_SUMMARY/, 'the README row must name the shell-arm record');
});

// ── The runbook's unit-test count is derived from the file (the #1405
// shape; the scan suite's #1410 incident lesson) ──

const testPyCount = (testsPy.match(/^def test/gm) ?? []).length;
const verificationSection = runbook
  .split('## Shell-arm Verification', 2)[1]
  ?.split('\n## ', 1)[0] ?? '';

test('the runbook states the unit-test count the test file actually carries', () => {
  // A count claim exists as a fact about the tree ("what unit-tested
  // means"); pin its form so the section cannot drift into prose with no
  // number at all (the #1410 finding's sibling, caught only by audit).
  assert.match(
    verificationSection,
    new RegExp(`\\b${testPyCount} tests\\b`),
    `tests/test_shell_unit_summary.py carries ${testPyCount} tests but the runbook's Shell-arm Verification section does not state that count: recompute the number from the file (the source-driven count shape, PR #1406, the #1410 incident class) whenever the suite grows`,
  );
});
