// Guards the lint-summary record contract (issue #1376, SLO 24):
// actionlint.yml ("Lint Workflows") and shellcheck.yml ("Shellcheck") were
// the last repo-local PR-gated checks with no single-line machine-readable
// record (verified on runs 49349401057/49366196190, 2026-12-14: zero
// structured lines in either log; shellcheck's continue-on-error advisory
// gate means a red scan reads green at the run level, so the record line is
// that failure's only grep-able observable).
//
// These pins hold the script half, the docs and the workflow wiring state
// together in BOTH directions (the funnel-guard-wiring-drift /
// merged-fork-unvalidated-wiring-drift shape):
//   - while the workflow step is absent, the runbook's Current Status and
//     SLO 24 must keep saying the wiring half is NOT landed, and the by-hand
//     invocation must stay documented (it is the record's only source);
//   - when the step lands, these same pins fail until the runbook Status,
//     SLO 24's mechanism column and this suite flip together in that PR,
//     so the caveat can never silently outlive the wiring (or vice versa:
//     a wiring claim with no step, the mirror reader dead-end).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(new URL('../scripts/lint_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_lint_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/lint-workflows-ci-summary-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const actionlint = readFileSync(new URL('../.github/workflows/actionlint.yml', import.meta.url), 'utf8');
const shellcheck = readFileSync(new URL('../.github/workflows/shellcheck.yml', import.meta.url), 'utf8');

// ── The script half stays shipped and shaped ──

test('the script emits the documented single-line record prefix', () => {
  assert.match(script, /SUMMARY_PREFIX = "LINT_SUMMARY:"/);
  assert.match(script, /f"\{SUMMARY_PREFIX\} \{json\.dumps\(record, sort_keys=True\)\}"/);
});

test('the script reuses the shared step-summary writer and escaper, not private copies', () => {
  // The bounded import span keeps a private copy defined later in the file
  // from satisfying the match (the render-smoke drift suite's regression
  // case): write_step_summary is the shared writer, md_escape is the #1178
  // render-boundary rule, validate_status_choices is the env-default
  // re-validation guard.
  const fromImport = /from step_summary_io import(?:(?!^from |^import )[\s\S])*/m;
  assert.match(script, new RegExp(fromImport.source + 'write_step_summary', 'm'));
  assert.match(script, new RegExp(fromImport.source + 'md_escape', 'm'));
  assert.match(script, new RegExp(fromImport.source + 'validate_status_choices', 'm'));
});

test('the file_count leg is derived from the scanned directory, not pasted', () => {
  // The tap's #810 class: a JOB_NAME arm with no file-counter reported
  // file_count:0 on every run. The count must come from JOB_SPECS and the
  // tree, never a literal.
  assert.match(script, /JOB_SPECS/);
  assert.match(script, /count_job_files/);
  assert.doesNotMatch(script, /"file_count":\s*\d/);
});

test('the exit contract carries the verdict after the record is emitted', () => {
  // Emit-before-exit (the patrol-summary contract): an unmeasured or
  // failing leg must not read as a green step either.
  assert.match(script, /return 0 if args\.status == "pass" else 1/);
  assert.match(script, /print\(f"\{SUMMARY_PREFIX\}/);
});

test('the unit-test suite exists and covers the polarity arms', () => {
  assert.ok(existsSync(new URL('../tests/test_lint_summary.py', import.meta.url)));
  assert.match(testsPy, /an_unknown_status_emits_the_record_then_exits_nonzero/);
  assert.match(testsPy, /an_env_sourced_typo_status_is_refused/);
  assert.match(testsPy, /a_missing_directory_maps_to_zero_never_a_crash/);
  assert.match(testsPy, /the_count_ignores_non_matching_files/);
});

// ── The runbook documents the record and its keys ──

test('the runbook documents the record and names its keys', () => {
  assert.match(runbook, /LINT_SUMMARY: \{\.\.\.\}/);
  for (const key of ['job', 'status', 'file_count', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
  assert.match(runbook, /## What the record contains/);
});

test('the runbook carries the exact workflow step text for the applying lane', () => {
  // The Applying-the-Fix section is the workflows lane's spec (this lane's
  // token cannot push .github/workflows/**): both jobs' step text must
  // stay there so the landing PR is mechanical.
  assert.match(runbook, /## Applying the Fix/);
  assert.match(runbook, /--job actionlint/);
  assert.match(runbook, /--job shellcheck/);
  assert.match(runbook, /steps\.lint\.outcome == 'success' && 'pass' || 'fail'/);
});

// ── SLO 24 and the README index row ──

test('SLO 24 tracks the lint-summary record and states the workflow half unwired', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 24 |'));
  assert.ok(row, 'SLO.md lost its SLO 24 row for the lint-summary record');
  assert.match(row, /lint-workflows-ci-summary-gap\.md/, 'SLO 24 must link the runbook');
  assert.match(row, /not met for the workflow half/, 'SLO 24 must state the workflow half is unwired (the landed-state shape it may flip to is SLO 15/16/17\'s "met since")');
  assert.match(row, /LINT_SUMMARY/, 'SLO 24 must name the record');
});

test('README links the lint-summary runbook with the unwired caveat', () => {
  assert.ok(readme.includes('runbooks/lint-workflows-ci-summary-gap.md'));
  const row = readme.split('\n').find((line) => line.includes('lint-workflows-ci-summary-gap.md'));
  assert.ok(row, 'the README Operational Runbooks row must stay findable');
  assert.match(row, /not yet wired/, 'the README row must keep the workflow-half caveat until the step lands');
});

// ── The wiring state stays honest in both directions ──

test('the unwired state stays true: neither lint workflow calls the script yet', () => {
  // While the runbook/SLO/README all say the workflow half is NOT landed,
  // the workflows must actually not call the script - a wiring claim with
  // no step is the mirror reader dead-end.
  assert.doesNotMatch(
    actionlint,
    /lint_summary\.py/,
    'actionlint.yml calls lint_summary.py while the runbook/SLO 24/README say the wiring half is unwired: flip all four surfaces together in that PR',
  );
  assert.doesNotMatch(
    shellcheck,
    /lint_summary\.py/,
    'shellcheck.yml calls lint_summary.py while the runbook/SLO 24/README say the wiring half is unwired: flip all four surfaces together in that PR',
  );
});

test('the wiring state cannot lie in the other direction either: no unwired claim once the step lands', () => {
  // The inverse arm: when a workflows-capable lane lands the step, the
  // caveats must go in the same change. While the steps are absent these
  // assertions are vacuous; they exist so the landing PR cannot add the
  // step and leave the "not yet wired" claims behind.
  const wired = /lint_summary\.py/.test(actionlint) || /lint_summary\.py/.test(shellcheck);
  if (wired) {
    const flattened = runbook.replace(/\s+/g, ' ');
    assert.doesNotMatch(
      flattened,
      /The workflow half is not yet wired/,
      'a lint workflow now calls lint_summary.py, so the runbook Current Status must flip to the landed state in the same change (the SLO 17 flip shape; issue #1376)',
    );
    const row24 = slo.split('\n').find((line) => line.startsWith('| 24 |'));
    assert.ok(row24, 'SLO 24 row must exist');
    assert.doesNotMatch(
      row24,
      /not met for the workflow half/,
      'the step landed: SLO 24 must flip its mechanism column and status to the landed shape in the same change',
    );
    const readmeRow = readme.split('\n').find((line) => line.includes('lint-workflows-ci-summary-gap.md'));
    assert.ok(readmeRow, 'the README row must exist');
    assert.doesNotMatch(
      readmeRow,
      /not yet wired/,
      'the step landed: the README row must drop the unwired caveat in the same change',
    );
  }
});
