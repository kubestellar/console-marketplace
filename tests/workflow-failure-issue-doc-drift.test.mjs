import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the doc-currency fix for issue #1073: the runbooks must not claim the
// #970 self-monitoring fix is live on main, because #981 reverted it after
// GitHub rejected the workflow_run self-reference (every push created a
// startup_failure run). The runbook and SLO row once said "Fix applied", which
// would send an operator to re-apply a diff that is a known regression.
const runbook = readFileSync(
  new URL('../runbooks/workflow-failure-issue-self-monitoring-gap.md', import.meta.url),
  'utf8',
);
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');

test('self-monitoring runbook does not claim the reverted fix is applied', () => {
  const currentStatus = runbook.split('## Current Status', 2)[1].split('\n## ', 1)[0];
  assert.match(
    currentStatus,
    /\*\*Gap open\.\*\*/,
    'Current Status must state the gap is open, not that a fix is applied',
  );
  assert.doesNotMatch(
    currentStatus,
    /\*\*Fix applied\.\*\*/,
    'Current Status must not say "Fix applied" — #981 reverted the #970 fix',
  );
});

test('self-monitoring runbook cites the revert (#981)', () => {
  const currentStatus = runbook.split('## Current Status', 2)[1].split('\n## ', 1)[0];
  assert.match(currentStatus, /pull\/981/, 'Current Status must cite PR #981, the revert');
});

test('SLO row 11 no longer offers the un-appliable #941 diff as the fix', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 11 |'));
  assert.ok(row, 'SLO table must still have a row 11');
  assert.doesNotMatch(
    row,
    /which has the exact two-part YAML diff/,
    'SLO 11 must not present #941\'s diff as ready to apply',
  );
  assert.match(row, /981/, 'SLO 11 must mention the #981 revert');
});

// The decision-currency guards for issue #1095: the maintainer decided the
// SLO 11 replacement mechanism (Option B, mutual watch) on #1073 at 15:13Z on
// 2026-12-04, but #1073 was closed four minutes later by its docs-only half
// (#1074), which orphaned the decision. These tests pin that the docs record
// the decision as decided-but-not-landed and point at the live tracker
// (#1095), so the docs cannot slide back to "a mechanism is yet to be
// chosen" (an A/B that has been answered) or to claiming the mechanism is
// live (the #1074 failure mode: docs describing something that does not
// exist on main). When the watcher lands, these assertions flip with it in
// the same change, per the convention this file already follows.

test('SLO row 11 records the decided mechanism instead of an open choice', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 11 |'));
  assert.ok(row, 'SLO table must still have a row 11');
  assert.match(
    row,
    /mutual watch/,
    'SLO 11 must name the decided mechanism (mutual watch); the Option B decision on #1073 answered the open choice',
  );
  assert.doesNotMatch(
    row,
    /is chosen\*/,
    'SLO 11 must not say a mechanism is still to be chosen; the maintainer decided on 2026-12-04',
  );
  assert.match(
    row,
    /issue #1095/,
    'SLO 11 must point at the landed-implementation tracker (#1095), not at closed #1073 alone',
  );
  assert.match(
    row,
    /not met/,
    'SLO 11 stays not met until the watcher lands; do not flip it with docs alone (the #1074 failure mode)',
  );
});

test('the self-monitoring runbook records the decision and its live tracker', () => {
  const currentStatus = runbook.split('## Current Status', 2)[1].split('\n## ', 1)[0];
  assert.match(
    currentStatus,
    /\*\*decided but not yet landed\*\*/,
    'Current Status must state the mechanism is decided but not landed, not merely that a choice is pending',
  );
  assert.match(
    currentStatus,
    /issue #1095/,
    'Current Status must cite issue #1095 as the live tracker for landing the decision',
  );
  assert.match(
    currentStatus,
    /mutually monitor/,
    'Current Status must describe the mutual-watch shape of the decided mechanism',
  );
});

test('the runbook still marks the gap open while the watcher is absent', () => {
  const currentStatus = runbook.split('## Current Status', 2)[1].split('\n## ', 1)[0];
  assert.match(
    currentStatus,
    /\*\*Gap open\.\*\*/,
    'Current Status must keep stating the gap is open; only the landing PR may change this, per the Recovery section',
  );
});
