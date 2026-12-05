import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the wiring state of scripts/registry_drift_summary.py (issue #1112):
// the script half of the console-registry-drift.yml summary landed in #1090,
// but the workflow edit that would call it never did, and #1089 was closed as
// completed on the script half alone -- so the script sat uninvoked with its
// module docstring claiming the workflow's heredoc already called it. These
// tests pin the CURRENT (not wired) state so it cannot silently persist:
//
//   - the script and its unit tests exist (the pushable half of #1090);
//   - the workflow does NOT call the script yet (the parked half);
//   - the script's docstrings must not claim the workflow invokes it (the
//     false claim that shipped in #1090's docstring).
//
// WHEN THE WORKFLOW EDIT LANDS (the one-step replacement specified in #1112:
// the comparison step's run: body becomes
//     python3 scripts/registry_drift_summary.py \
//       --pinned-root console-pinned --live-root console-main
// ), flip these assertions in the SAME change:
//   1. 'the workflow wiring has landed...' changes from doesNotMatch to
//      match on /registry_drift_summary\.py/ in the workflow source;
//   2. 'the script's docstrings stay honest...' inverts to require the
//      docstring to say the workflow calls it (and drop the #1112 citation
//      in scripts/registry_drift_summary.py's docstrings);
//   3. add a runbook/SLO/README row for the summary record if none exists
//      yet, the way tests/render-smoke-summary-drift.test.mjs pins
//      runbooks/render-smoke-ci-summary-gap.md for SLO 15.
// This follows the same convention tests/render-smoke-summary-drift.test.mjs
// set for the render-smoke summary (both halves landed together there, and
// that test now fails if the wiring is removed while docs say it is live).

const script = readFileSync(new URL('../scripts/registry_drift_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_registry_drift_summary.py', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/console-registry-drift.yml', import.meta.url), 'utf8');

test('the script half of the summary exists with its unit-test suite', () => {
  assert.match(script, /REGISTRY_DRIFT_SUMMARY: \{json\.dumps\(record\)\}/);
  assert.match(script, /from step_summary_io import write_step_summary/);
  assert.ok(existsSync(new URL('../tests/test_registry_drift_summary.py', import.meta.url)));
  assert.match(testsPy, /run_summary_heredoc/);
});

test('the workflow wiring has NOT landed yet (issue #1112 parked half)', () => {
  // If this FAILS because the workflow now calls the script, the wiring half
  // landed: flip this to assert.match (see the header comment) in the same
  // change, together with the docstring assertion below and a runbook/SLO
  // row, so docs cannot claim a mechanism that is absent (the #1074/#1090
  // failure mode).
  assert.doesNotMatch(
    workflow,
    /registry_drift_summary\.py/,
    'console-registry-drift.yml now calls registry_drift_summary.py: the wiring landed. Flip this assertion, the docstring assertion below, and add the runbook/SLO row in the same change (issue #1112)',
  );
  // The step the script replaces still exists under its original name, with
  // the pre-extraction inline heredoc: the comparison is still computed in
  // the workflow file itself, which is exactly what makes the script dead
  // code in CI.
  assert.match(workflow, /name: Compare pinned vs\. live registry parse results/);
  assert.match(workflow, /from validate_marketplace_lib import ts_parsing as tp/);
});

test("the script's docstrings stay honest about not being wired (issue #1112)", () => {
  // #1090's docstring claimed the module "is invoked directly by the
  // workflow's inline heredoc" while nothing invoked it; this test makes
  // that claim a CI failure. The corrected docstring says "Not yet wired"
  // and cites the landing tracker; keep it that way until the workflow edit
  // lands, then update the docstring and this assertion together.
  assert.doesNotMatch(
    script,
    /this one is invoked directly by/,
    'the docstring must not claim the workflow invokes run_summary_heredoc() while the wiring is absent (issue #1112)',
  );
  // And the run_summary_heredoc docstring must not claim the workflow calls
  // it today either (#1090's version said "Entry point the workflow's inline
  // heredoc calls", present tense).
  assert.doesNotMatch(
    script,
    /Entry point the workflow's inline heredoc calls/,
    'the run_summary_heredoc docstring must not say the workflow calls it while the wiring is absent (issue #1112)',
  );
  assert.match(script, /Not yet wired/, 'the module docstring must state the wiring has not landed');
  assert.match(script, /run_summary_heredoc/, 'sanity: the entry point the wiring would call exists');
});
