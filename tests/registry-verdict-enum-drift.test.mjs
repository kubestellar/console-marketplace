import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the "Verify manually" exit-code wording in
// runbooks/registry-incident-response.md against the validator's real
// exit-code enum (issue #1589).
//
// The runbook's verification sentence said "A non-zero exit or `errors`
// in the output confirms a live problem, not just a warning." But the
// validator's exit code is a three-state enum, not a boolean: 1 for any
// errors, 2 for warnings only, 0 for clean
// (scripts/validate_marketplace_lib/results.py's exit_code property).
// The repo's own CI treats exit 2 as non-blocking
// (marketplace-quality.yml's "Warn on warnings" step runs only
// `if: steps.quality.outputs.exit_code == '2'` and does not fail; only
// `exit_code == '1'` reddens the job), and the standing full-mode
// baseline exits 2 every night (unpinned downloadUrl warnings on the
// re-seeded CNCF entries). A responder following the old sentence on a
// healthy tree treated accepted debt as a confirmed broken release.
//
// These tests fail when:
//   - the runbook re-states the "non-zero exit = incident" premise;
//   - the verification section stops naming exit 1 as the
//     confirmed-incident code and exit 2 as the warnings-only,
//     non-blocking code;
//   - results.py's exit_code property stops being a three-state enum
//     (the source the runbook describes), so the guard's subject
//     disappears instead of the runbook drifting silently.
//
// Same shape as tests/registry-rollback-merge-shape-drift.test.mjs
// (#1573): the enum is derived from the live source at test time, never
// hand-copied here.

const runbook = readFileSync(new URL('../runbooks/registry-incident-response.md', import.meta.url), 'utf8');
const resultsPy = readFileSync(new URL('../scripts/validate_marketplace_lib/results.py', import.meta.url), 'utf8');
const qualityWorkflow = readFileSync(new URL('../.github/workflows/marketplace-quality.yml', import.meta.url), 'utf8');

// Extract the runbook's "### Verify manually" section.
const verify = runbook.split('### Verify manually', 2)[1].split('\n\n---', 1)[0];

/** Derives the exit_code property's body from results.py (source of truth). */
function exitCodePropertyBody() {
  const match = resultsPy.match(/def exit_code\(self\):([\s\S]*?)(?=\n    def )/);
  if (!match) {
    throw new Error('results.py no longer defines exit_code(self); update the derivation in registry-verdict-enum-drift.test.mjs');
  }
  return match[1];
}

test('the runbook does not teach the non-zero-exit-is-incident premise', () => {
  assert.doesNotMatch(
    verify,
    /A non-zero exit or `?errors`? in the output confirms a live problem/,
    'the original defect: exit code 2 (warnings only) is non-blocking in this repo\'s own CI and is the standing full-mode baseline, so "non-zero" reads as incident on every healthy run',
  );
});

test('results.py exit_code is still the three-state enum the runbook describes', () => {
  const body = exitCodePropertyBody();
  assert.match(body, /if self\.errors:\s*return 1/, 'the errors arm of the enum; update the runbook in the same change if it moves');
  assert.match(body, /if self\.warnings:\s*return 2/, 'the warnings-only arm of the enum; update the runbook in the same change if it moves');
  assert.match(body, /return 0/, 'the clean arm of the enum');
});

test('the runbook names exit 1 as the confirmed-incident code and exit 2 as warnings-only', () => {
  assert.match(
    verify,
    /three-state enum/,
    'the verification section must state that the exit code is an enum, not a boolean',
  );
  assert.match(
    verify,
    /Exit code 1\*\* \(or any `?errors`? in the output\)\s*\n?confirms a live problem/,
    'exit 1 (any errors) is the confirmed-incident arm',
  );
  assert.match(
    verify,
    /Exit code 2 is warnings-only and non-blocking/,
    'exit 2 (warnings only) must be named non-blocking so it reads as triage input, not an incident',
  );
});

test('the runbook points warnings-only runs at the re-pin rule, not at rollback', () => {
  assert.match(
    verify,
    /triage\s+input, not a confirmed incident/,
    'a warnings-only run is triage input',
  );
  assert.match(
    verify,
    /Re-pinning\s+the registry/,
    'the standing unpinned-downloadUrl warnings are accepted debt with a named fold rule in CONTRIBUTING; the runbook must cite it',
  );
});

test('marketplace-quality.yml still treats exit 2 as non-blocking (the claim the runbook makes)', () => {
  assert.match(
    qualityWorkflow,
    /Warn on warnings/,
    'the "Warn on warnings" step the runbook cites; if it goes away the runbook\'s non-blocking claim must be re-checked',
  );
  assert.match(
    qualityWorkflow,
    /exit_code == '2'/,
    'the exit-2 arm of the workflow step',
  );
  assert.match(
    qualityWorkflow,
    /exit_code == '1'/,
    'the exit-1 arm that reddens the job',
  );
});
