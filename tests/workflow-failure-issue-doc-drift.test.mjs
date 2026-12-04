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
