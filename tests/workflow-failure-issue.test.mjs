import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/scheduled-scan-alert-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('failure monitor does not include itself in workflow_run', () => {
  const name = workflow.match(/^name:\s*(.+)$/m)[1].replace(/^['"]|['"]$/g, '');
  const trigger = workflow.split('  workflow_run:', 2)[1].split('\npermissions:', 1)[0];
  const workflowNames = [...trigger.matchAll(/^      - ['"]?(.+?)['"]?$/gm)].map((match) => match[1]);

  assert.ok(!workflowNames.includes(name), `workflow_run must not include its own workflow name: ${name}`);
});

// The incident-class section in the scheduled-scan runbook pins several
// repository-verifiable facts about the pull_request_target startup_failure
// burst class (first observed 2026-12-04 on PR #1071). These tests exist so the
// runbook, SLO.md, README index and the workflow files they describe cannot
// drift apart silently: if any of the pinned facts changes, the docs and the
// tests must change together in the same PR.

const PR_TARGET_WORKFLOWS = ['greetings.yml', 'ai-fix.yml', 'copilot-automation.yml'];

test('the three pull_request_target workflows the runbook names all exist', () => {
  const files = readdirSync(new URL('../.github/workflows/', import.meta.url));
  for (const name of PR_TARGET_WORKFLOWS) {
    assert.ok(files.includes(name), `runbook names ${name}, but it does not exist in .github/workflows/`);
  }
});

test('each named workflow still triggers on pull_request_target', () => {
  for (const name of PR_TARGET_WORKFLOWS) {
    const text = readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
    assert.ok(
      /^  pull_request_target:/m.test(text),
      `${name} no longer triggers on pull_request_target; update the incident-class section`,
    );
  }
});

test('no other workflow triggers on pull_request_target', () => {
  const files = readdirSync(new URL('../.github/workflows/', import.meta.url));
  const others = files.filter(
    (name) => name.endsWith('.yml') && !PR_TARGET_WORKFLOWS.includes(name) && /^  pull_request_target:/m.test(readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')),
  );
  assert.deepEqual(others, [], 'workflows added to the pull_request_target trigger change the burst signature; update the incident-class section');
});

test('runbook incident-class section stays linked from SLO.md and README', () => {
  const anchor = 'scheduled-scan-alert-gap.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows';
  assert.ok(
    runbook.includes('## Incident class: correlated `startup_failure` bursts across all `pull_request_target` workflows'),
    'the incident-class section heading was renamed; update the SLO.md and README anchors that point at it',
  );
  for (const [doc, label] of [[slo, 'SLO.md'], [readme, 'README.md']]) {
    assert.ok(doc.includes(anchor), `${label} no longer links the incident-class anchor`);
  }
});

test('SLO 12 tracks the burst class and states its unmet status', () => {
  assert.ok(slo.includes('| 12 |'), 'SLO.md lost its SLO 12 row for the startup_failure burst class');
  assert.ok(
    /\| 12 \|[^\n]*\*\*not met\*\*/.test(slo),
    'SLO 12 row no longer states it is not met; if an alert now covers the burst class, update the runbook section and this test together',
  );
});

test('the monitor still gates on failure only, as the runbook claims', () => {
  // The runbook's "Not covered by any alert" claim pins the alert's gate shape.
  // If the gate ever admits startup_failure (or the watch list gains a
  // pull_request_target workflow name), this runbook claim and SLO 12 must be
  // updated in the same change.
  const watchList = workflow.split('  workflow_run:', 2)[1].split('\n    types:', 1)[0];
  const watchedNames = [...watchList.matchAll(/^      - ['"]?(.+?)['"]?$/gm)].map((match) => match[1]);
  const monitorWorkflowNames = new Set(watchedNames);
  const runbookMonitorNames = new Set(['JSON Fuzzing', 'CodeQL Analysis', 'OpenSSF Scorecard', 'Stale Issues', 'Marketplace Auto-QA', 'Python Unit Tests', 'TypeScript Unit Tests']);
  assert.deepEqual(
    [...runbookMonitorNames].filter((name) => !monitorWorkflowNames.has(name)),
    [],
    'workflow-failure-issue.yml no longer watches a name the incident-class section says it does',
  );
  assert.ok(
    /conclusion == 'failure'/.test(workflow),
    "workflow-failure-issue.yml no longer gates on conclusion == 'failure' only; the runbook's not-covered claim is stale",
  );
});
