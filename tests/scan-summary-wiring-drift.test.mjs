// Guards the scan-summary record contract (issue #1391): codeql.yml
// ("CodeQL Analysis"), scorecard.yml ("OpenSSF Scorecard") and stale.yml
// ("Stale Issues") are the last SLO-served workflows with no single-line
// machine-readable record (verified on runs 49721711328 / 49721711626 /
// 49680483995, 2026-12-16: zero structured lines in each, while the same
// grep on the patrol run 49497507828 returns five). The sharpest half is
// the stale side: its reusable actions/stale step is continue-on-error, so
// a failed sweep concludes GREEN - the record's status leg is that
// failure's only grep-able observable.
//
// These pins hold the script half, the docs and the workflow wiring state
// together in BOTH directions (the lint-summary-drift /
// merged-fork-unvalidated-wiring-drift shape). The workflow half (one
// `Emit CI-observability summary` step per workflow) needs a
// workflows-capable lane, so while no executed workflow line invokes the
// script, the runbook must keep the not-yet wording anchored to
// `SCAN_SUMMARY:`; the moment a step lands, the wording must be dropped in
// the same PR.
//
// The wiring state is only "wired" when ALL THREE workflows invoke the
// script (the tap sibling's test_scan_summary_wiring_doc_drift.py
// three-workflow lesson): a partial landing - two steps of three - keeps
// the pending wording, because the claim "every run leaves a record" is
// false for the third workflow.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(new URL('../scripts/scan_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_scan_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/scan-workflows-ci-summary-gap.md', import.meta.url), 'utf8');
const codeql = readFileSync(new URL('../.github/workflows/codeql.yml', import.meta.url), 'utf8');
const scorecard = readFileSync(new URL('../.github/workflows/scorecard.yml', import.meta.url), 'utf8');
const stale = readFileSync(new URL('../.github/workflows/stale.yml', import.meta.url), 'utf8');

// A non-comment executed invocation of the script in a workflow: a comment
// mentioning the script does not wire it (the family's standard keying).
const wiredIn = (workflowText) =>
  workflowText
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('scan_summary.py'));

const wiredWorkflows = [
  ['codeql.yml', wiredIn(codeql)],
  ['scorecard.yml', wiredIn(scorecard)],
  ['stale.yml', wiredIn(stale)],
];
const wiredCount = wiredWorkflows.filter(([, wired]) => wired).length;
const allWired = wiredCount === wiredWorkflows.length;

// ── The script half stays shipped and shaped ──

test('the script emits the documented single-line record prefix', () => {
  assert.match(script, /SUMMARY_PREFIX = "SCAN_SUMMARY:"/);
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
  // Issue #1407: --job's default is env-sourced (JOB_NAME), so argparse's
  // choices check never sees a typo'd env value or the documented
  // "unknown" default; before the guard both reached the JOB_SPECS
  // lookup and crashed with a raw KeyError instead of a clean refusal.
  // The call pin (not just the import) is what holds the guard on this
  // leg: the import alone is satisfied by the status leg's call.
  assert.match(script, /validate_choices_default\(\s*parser,\s*"--job",\s*args\.job,\s*"JOB_NAME",\s*sorted\(JOB_SPECS\)/);
});

test('the language_count leg is derived from the tree, not pasted', () => {
  // The #810 lesson: a JOB_NAME arm with no counter reports a stale count
  // forever. The count must come from codeql.yml's own matrix at run time.
  assert.match(script, /count_matrix_languages/);
  assert.match(script, /MATRIX_LINE_RE/);
  assert.doesNotMatch(script, /"language_count":\s*\d/);
});

test('the count derivation is keyed on the codeql arm only', () => {
  // The scorecard and stale arms delegate to reusable workflows whose
  // internals the caller cannot read; their count stays the fixed 0 with
  // the status leg carrying the outcome, never a pasted non-zero.
  assert.match(script, /"codeql": True/);
  assert.match(script, /"scorecard": False/);
  assert.match(script, /"stale": False/);
});

test('the exit contract carries the verdict after the record is emitted', () => {
  // Emit-before-exit (the patrol-summary contract): an unmeasured or
  // failing leg must not read as a green step either.
  assert.match(script, /return 0 if args\.status == "pass" else 1/);
  assert.match(script, /print\(f"\{SUMMARY_PREFIX\}/);
});

test('the unit-test suite exists and covers the polarity arms', () => {
  assert.ok(existsSync(new URL('../tests/test_scan_summary.py', import.meta.url)));
  assert.match(testsPy, /test_an_unknown_status_emits_the_record_then_exits_nonzero/);
  assert.match(testsPy, /test_an_env_sourced_typo_status_is_refused/);
  assert.match(testsPy, /test_a_missing_codeql_yml_maps_to_zero_never_a_crash/);
  assert.match(testsPy, /test_matrix_derivation_is_not_a_pasted_constant/);
});

// ── The runbook documents the record and its keys ──

test('the runbook documents the record and names its keys', () => {
  assert.match(runbook, /SCAN_SUMMARY: \{\.\.\.\}/);
  for (const key of ['job', 'status', 'language_count', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
  assert.match(runbook, /## What the record contains/);
});

test('the runbook documents the stale continue-on-error blindness', () => {
  // The load-bearing "why" of the stale arm: the record's status leg is
  // that failure's only grep-able observable. Pin it so the runbook
  // cannot degrade into a generic stub.
  const flattened = runbook.replace(/\s+/g, ' ');
  assert.match(flattened, /continue-on-error/);
});

test('the runbook carries the exact workflow step spec for the applying lane', () => {
  // The Applying-the-Fix section is the workflows lane's spec (this lane's
  // token cannot push .github/workflows/**): all three jobs' step text
  // must stay there so the landing PR is mechanical.
  assert.match(runbook, /## Applying the Fix/);
  assert.match(runbook, /--job codeql/);
  assert.match(runbook, /--job scorecard/);
  assert.match(runbook, /--job stale/);
});

// ── The wiring state stays honest in both directions ──

test('while any workflow is unwired, the runbook keeps the not-yet wording', () => {
  // Both directions: while a step is absent, the runbook's Current Status
  // must say the workflow half is not yet wired (the manual command is the
  // only way to get a record); once all three steps land, the wording must
  // drop in the same change.
  if (!allWired) {
    const missing = wiredWorkflows.filter(([, wired]) => !wired).map(([name]) => name);
    assert.match(
      runbook,
      /The workflow half is not yet wired/,
      `the workflow half is unwired (${missing.join(', ')}) but the runbook does not say so; the Current Status must keep the not-yet wording anchored to the SCAN_SUMMARY record`,
    );
  } else {
    assert.doesNotMatch(
      runbook,
      /The workflow half is not yet wired/,
      'all three workflows invoke scan_summary.py but the runbook still says the workflow half is unwired; flip the Current Status in the same PR',
    );
  }
});

test('a partial wiring keeps the pending wording', () => {
  // The three-workflow member's own case: a landing of one or two of the
  // three steps must keep the pending wording, because the claim ("every
  // run leaves a record") is false for the unwired workflow.
  if (wiredCount > 0 && wiredCount < wiredWorkflows.length) {
    assert.match(
      runbook,
      /The workflow half is not yet wired/,
      `the scan-summary wiring landed on only ${wiredCount} of ${wiredWorkflows.length} workflows, so the runbook must keep the pending wording until the last step lands`,
    );
  }
});

test('the wired state, when complete, keeps the step in all three workflows', () => {
  // The mirror arm: once all three invoke the script (this test is what
  // holds them there), a workflow that drops its step fails here first
  // while the runbook says the record is wired.
  if (allWired) {
    for (const [name, text] of Object.entries({ codeql, scorecard, stale })) {
      assert.ok(
        text.split('\n').some((line) => !line.trim().startsWith('#') && line.includes('scan_summary.py')),
        `${name} lost the scan_summary.py invocation while the wiring state is complete; restore it or flip the runbook back to the unwired state in the same change`,
      );
    }
  }
});
