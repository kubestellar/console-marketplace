import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the doc half of the burst cutoff (issue #1284, the console
// #25668 canonical fix this repository's shell copy ports): the cutoff
// that drops pre-policy runs from the patrol's window must stay
// recorded in the runbook's response step 4 AND pinned in the patrol
// script, because the 2026-12-10 re-filing (fresh tracker #1276 over
// 20 runs created 06:41-11:29Z Dec-9, before policy 28093 existed at
// 15:38Z, closed by the owner as detector replay) was exactly the
// class the cutoff removes, and the owner's ruling named it: "the
// detector needs to ignore runs older than the policy's activation".
// Before this landed, nothing tied the script's cutoff to its runbook
// record: a removal from the script would silently un-record the
// contract, and an edit to the recorded activation instant in either
// file would leave the other behind. These pins flip together with
// the script's cutoff (a removal from the script must remove the
// runbook's record in the same PR), the same shape
// tests/burst-tracker-close-audit-doc-drift.test.mjs holds for the
// close audit.
const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/incident-class.md', import.meta.url),
  'utf8',
);
const script = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);

test('the runbook records the burst cutoff\'s contract', () => {
  assert.match(
    runbook,
    /drops every run created before the repository/,
    'the patrol script drops pre-policy runs (issue #1284); the response step 4 paragraph and this pin must flip together',
  );
});

test('the recorded activation instant stays pinned in both the runbook and the script', () => {
  assert.match(
    runbook,
    /the recorded activation instant/,
    'the runbook must name the recorded-activation-instant fallback arm',
  );
  assert.match(
    runbook,
    /2026-12-09T15:27:20Z/,
    'the runbook must pin the exact recorded activation instant',
  );
  assert.match(
    script,
    /2026-12-09T15:27:20Z/,
    'the patrol script must pin the same recorded activation instant (DEFAULT_POLICY_CUTOFF_ISO); the two pins must stay in sync',
  );
});

test('the patrol script carries the POLICY_CUTOFF override', () => {
  assert.match(
    script,
    /POLICY_CUTOFF/,
    'the configurable-date fallback is the cutoff\'s second resolution arm; restoring it needs the runbook record and this pin flipped together',
  );
});

test('the patrol script reads the repository policies endpoint for the cutoff', () => {
  assert.match(
    script,
    /actions\/policies/,
    'the policy-API arm is the cutoff\'s primary resolution; its removal changes the 2026-12-10 re-filing record\'s meaning',
  );
});
