import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the doc-currency fix for issue #1073: the runbooks must not claim the
// #970 self-monitoring fix (a workflow_run self-reference) is live on main,
// because #981 reverted it after GitHub rejected the self-reference (every
// push created a startup_failure run). The landed replacement is the distinct
// watcher workflow (mutual watch, #1095), not #970's diff; the assertions
// below pin that distinction so nobody re-applies the known regression.
const runbook = readFileSync(
  new URL('../runbooks/workflow-failure-issue-self-monitoring-gap.md', import.meta.url),
  'utf8',
);
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');

test('self-monitoring runbook does not claim the reverted #970 fix is applied', () => {
  const currentStatus = runbook.split('## Current Status', 2)[1].split('\n## ', 1)[0];
  assert.doesNotMatch(
    currentStatus,
    /\*\*Fix applied\.\*\*/,
    'Current Status must not say "Fix applied" — #981 reverted the #970 fix; only the distinct mutual-watch watcher (#1095) closed the gap',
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
// 2026-12-04, and the mutual-watch watcher landed per #1095. These tests pin
// that the docs record the mechanism as landed and keep naming it (mutual
// watch), so the docs cannot slide back to "a mechanism is yet to be
// chosen" (an A/B that has been answered), to "decided but not yet landed"
// (the state before the landing), or to describing a mechanism shape that no
// longer matches the workflow files (the #1074 failure mode: docs describing
// something that does not exist on main).

test('SLO row 11 records the landed mutual-watch mechanism instead of an open choice', () => {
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
  assert.doesNotMatch(
    row,
    /decided but not yet landed/,
    'SLO 11 must not say the mechanism is decided but not landed; it landed per #1095',
  );
  assert.match(
    row,
    /issue #1095/,
    'SLO 11 must point at the landing tracker (#1095), not at closed #1073 alone',
  );
  assert.match(
    row,
    /\*\*met with the landing of the mutual-watch pair\*\*/,
    'SLO 11 must state the row is met with the landing of the mutual-watch pair; docs alone cannot flip it back to not met',
  );
});

test('the self-monitoring runbook records the landed decision and its tracker', () => {
  const currentStatus = runbook.split('## Current Status', 2)[1].split('\n## ', 1)[0];
  assert.match(
    currentStatus,
    /\*\*Gap closed: the mutual-watch watcher has landed\.\*\*/,
    'Current Status must state the gap is closed and the watcher landed, not that the decision is still pending',
  );
  assert.match(
    currentStatus,
    /issue #1095/,
    'Current Status must cite issue #1095 as the tracker that carried the landing',
  );
  assert.match(
    currentStatus,
    /mutually monitor/,
    'Current Status must describe the mutual-watch shape of the landed mechanism',
  );
  assert.match(
    currentStatus,
    /Observed firing once, on a false red/,
    'Current Status must state the watcher fired once (the 2026-12-19 false-red window, tracker #1462): the never-fired claim outlived its own first firing and was retired with that record',
  );
  assert.doesNotMatch(
    currentStatus,
    /Not yet observed firing/,
    'Current Status must not claim the watcher has never been observed firing: it fired 21 times on 2026-12-19 (02:12:12Z-05:23:51Z) and filed tracker #1462 - keep the first-firing record, scoped to the still-pending real-failure firing',
  );
});

test('the runbook no longer marks the gap open once the watcher has landed', () => {
  const currentStatus = runbook.split('## Current Status', 2)[1].split('\n## ', 1)[0];
  assert.doesNotMatch(
    currentStatus,
    /\*\*Gap open\.\*\*/,
    'Current Status must not state the gap is open after the watcher landed, per the Recovery section',
  );
});
