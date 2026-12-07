import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the wiring state of scripts/registry_drift_summary.py (issue #1112):
// the script half of the console-registry-drift.yml summary landed in #1090,
// and the workflow edit that calls it landed 2026-12-07 (the one-step
// replacement #1112 specified, pushed by a workflows-permission lane -- the
// same lane shape that landed the render-smoke wiring SLO 15 pins). These
// tests pin the LANDED state so it cannot silently regress:
//
//   - the script and its unit tests exist;
//   - the workflow calls the script (the landed half);
//   - the script's docstrings state the workflow calls it.
//
// This follows the convention tests/render-smoke-summary-drift.test.mjs set
// for the render-smoke summary: the test fails if the wiring is removed while
// the docs still say it is live. If the workflow step is ever removed, flip
// the runbook/SLO/README rows and these assertions back together in the same
// change (the pre-#1112 heredoc is preserved in git history).

const script = readFileSync(new URL('../scripts/registry_drift_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_registry_drift_summary.py', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/console-registry-drift.yml', import.meta.url), 'utf8');

test('the script half of the summary exists with its unit-test suite', () => {
  assert.match(script, /REGISTRY_DRIFT_SUMMARY: \{json\.dumps\(record\)\}/);
  assert.match(script, /from step_summary_io import write_step_summary/);
  assert.ok(existsSync(new URL('../tests/test_registry_drift_summary.py', import.meta.url)));
  assert.match(testsPy, /run_summary_heredoc/);
});

test('the workflow wiring has landed (issue #1112 replacement)', () => {
  // If this FAILS, the workflow step was removed or renamed: update the
  // runbook rows, the SLO 17 row, the README row, and this test together
  // in the same change, so docs cannot claim a mechanism that is absent
  // (the #1074/#1090 failure mode this suite was born from).
  assert.match(
    workflow,
    /registry_drift_summary\.py/,
    'console-registry-drift.yml no longer calls registry_drift_summary.py; flip the runbook/SLO/README rows and this test together',
  );
  // The step the script replaced keeps its original name and position.
  assert.match(workflow, /name: Compare pinned vs\. live registry parse results/);
  // And the pre-extraction heredoc is gone: the comparison is no longer
  // computed in the workflow file itself.
  assert.doesNotMatch(
    workflow,
    /from validate_marketplace_lib import ts_parsing as tp/,
    'the inline heredoc still computes the comparison in the workflow file; the wiring is only half-landed',
  );
});

test("the script's docstrings state the wired state honestly", () => {
  // #1090's docstring claimed the module "is invoked directly by the
  // workflow's inline heredoc" while nothing invoked it; that false claim
  // is why this suite exists. The wiring landed 2026-12-07, so the
  // docstring must now say the workflow calls the script -- and must never
  // again claim an invocation that is absent.
  assert.doesNotMatch(
    script,
    /Not yet wired/,
    'the module docstring still says the wiring has not landed while the workflow calls the script; update the docstring and this assertion together',
  );
  assert.match(
    script,
    /run_summary_heredoc/,
    'sanity: the entry point the workflow step calls exists',
  );
});
