// Split from tests/workflow-failure-issue.test.mjs (issue #1236): the
// workflow half keeps the workflow-failure-issue.yml structural tests -
// self-containment, failure-only gating, watch lists, the daily cross-repo
// section anchor, mutual watch, the watcher, close-on-recovery - and the
// UNWATCHED_SECTION_ANCHOR const they share. Mechanical split, no behaviour
// change; every test runs in the same node --test glob as before.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url), 'utf8');
const runbook = ['runbook.md', 'incident-class.md', 'detector-classes.md', 'maintenance.md']
  .map((page) => readFileSync(new URL(`../runbooks/scheduled-scan-alert-gap/${page}`, import.meta.url), 'utf8'))
  .join('\n');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('failure monitor does not include itself in workflow_run', () => {
  const name = workflow.match(/^name:\s*(.+)$/m)[1].replace(/^['"]|['"]$/g, '');
  const trigger = workflow.split('  workflow_run:', 2)[1].split('\npermissions:', 1)[0];
  const workflowNames = [...trigger.matchAll(/^      - ['"]?(.+?)['"]?$/gm)].map((match) => match[1]);

  assert.ok(!workflowNames.includes(name), `workflow_run must not include its own workflow name: ${name}`);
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

// The daily-cross-repo-checks section pins the alert facts for the two daily
// cross-repo workflows (console-render-smoke.yml, console-registry-drift.yml;
// issue #1086, whose watch-list half landed 2026-12-04). These tests exist so
// the runbook, SLO.md, README index and the workflow file cannot drift apart
// silently: if the watch list ever loses either name, the docs' "watched"
// claims and these tests must change together in the same PR.

const UNWATCHED_SECTION_ANCHOR = 'daily-cross-repo-checks-console-render-smoke-and-console-registry-drift';

test('the daily-cross-repo-checks section exists with the heading SLO.md and README anchor', () => {
  assert.ok(
    runbook.includes('## Daily cross-repo checks: `console-render-smoke` and `console-registry-drift`'),
    'the daily-cross-repo-checks section heading was renamed; update the SLO.md and README anchors that point at it',
  );
  for (const [doc, label] of [[slo, 'SLO.md'], [readme, 'README.md']]) {
    assert.ok(
      doc.includes(`scheduled-scan-alert-gap/incident-class.md#${UNWATCHED_SECTION_ANCHOR}`),
      `${label} no longer links the daily-cross-repo-checks anchor`,
    );
  }
});

test('both daily cross-repo workflows exist and keep the schedules the runbook table claims', () => {
  for (const [file, cron] of [
    ['console-render-smoke.yml', '0 8 * * *'],
    ['console-registry-drift.yml', '0 7 * * *'],
  ]) {
    const text = readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8');
    assert.ok(text.includes(`cron: '${cron}'`), `${file} no longer schedules at ${cron}; update the runbook table`);
  }
});

test('both daily cross-repo workflows are on the monitor watch list, as the runbook claims', () => {
  const watchList = workflow.split('  workflow_run:', 2)[1].split('\n    types:', 1)[0];
  const watchedNames = [...watchList.matchAll(/^      - ['"]?(.+?)['"]?$/gm)].map((match) => match[1]);
  for (const name of ['Console Render Smoke Test', 'Console Registry Drift Check']) {
    assert.ok(
      watchedNames.includes(name),
      `workflow-failure-issue.yml no longer watches ${name}; update the daily-cross-repo-checks section, SLO 13/14 and README to say the alert gap is open again (issue #1086)`,
    );
  }
});

// The mutual-watch guards for issue #1095 (SLO 11, the self-monitoring gap):
// the decided mechanism - maintainer Option B on #1073 - landed as a distinct
// watcher workflow that watches the monitor by name, with the monitor's own
// watch list naming the watcher back. These tests pin the wiring so either
// half of the pair cannot be silently removed: dropping the watch-list entry
// reopens the gap (no one watches the watcher), and dropping or breaking the
// watcher file leaves the monitor unwatched while the docs claim it is.

test('the mutual-watch watcher workflow exists and watches the monitor by name', () => {
  const files = readdirSync(new URL('../.github/workflows/', import.meta.url));
  assert.ok(
    files.includes('workflow-failure-watcher.yml'),
    'workflow-failure-watcher.yml is gone; SLO 11 docs and the runbook claim the mutual-watch watcher landed (issue #1095)',
  );
  const watcher = readFileSync(
    new URL('../.github/workflows/workflow-failure-watcher.yml', import.meta.url),
    'utf8',
  );
  const name = watcher.match(/^name:\s*(.+)$/m)[1].replace(/^['"]|['"]$/g, '');
  assert.equal(name, 'Workflow Failure Watcher', 'the watcher file must keep its name; the monitor watch-list entry matches it by name');
  const trigger = watcher.split('  workflow_run:', 2)[1].split('\n    types:', 1)[0];
  const watched = [...trigger.matchAll(/^      - ['"]?(.+?)['"]?$/gm)].map((match) => match[1]);
  assert.deepEqual(
    watched,
    ['Open Issue on Workflow Failure'],
    'the watcher must watch exactly the monitor by name (mutual watch, SLO 11); issue #1095',
  );
  assert.ok(
    !watched.includes(name),
    'the watcher must not watch itself; the same self-reference limit that reverted #970 applies to every workflow_run trigger',
  );
});

test('the monitor watch list names the watcher back (mutual watch, SLO 11)', () => {
  const watchList = workflow.split('  workflow_run:', 2)[1].split('\n    types:', 1)[0];
  const watchedNames = [...watchList.matchAll(/^      - ['"]?(.+?)['"]?$/gm)].map((match) => match[1]);
  assert.ok(
    watchedNames.includes('Workflow Failure Watcher'),
    'workflow-failure-issue.yml no longer watches Workflow Failure Watcher; the mutual-watch pair is broken and SLO 11 must flip back to not met (issue #1095)',
  );
});

test('the monitor gate admits the watcher completions regardless of triggering event', () => {
  // The watcher runs on workflow_run events, which the monitor's original
  // gate (schedule/workflow_dispatch/push-to-main) never admits; without
  // the name branch a failed watcher would be watched by name but never
  // alerted on, leaving the mutual watch inert.
  assert.ok(
    /github\.event\.workflow_run\.name == 'Workflow Failure Watcher'/.test(workflow),
    "workflow-failure-issue.yml's if: gate no longer admits the watcher's workflow_run completions; the pair's second direction is inert (issue #1095)",
  );
});

test('the watcher files under the distinct monitor-down label and freezes the issue', () => {
  const watcher = readFileSync(
    new URL('../.github/workflows/workflow-failure-watcher.yml', import.meta.url),
    'utf8',
  );
  assert.match(
    watcher,
    /'workflow\/monitor-down', 'kind\/bug', 'lifecycle\/frozen'/,
    'the watcher must file under workflow/monitor-down (distinct from workflow-failure) with lifecycle/frozen so stale.yml cannot close it',
  );
  assert.match(
    watcher,
    /createLabel/,
    'the watcher must ensure the workflow/monitor-down label exists before filing; GitHub silently drops unknown labels (#691)',
  );
  // github.graphql in actions/github-script resolves to the response data
  // directly; a { data: ... } envelope destructure throws on every firing.
  assert.doesNotMatch(
    watcher,
    /const \{ data: \{ data: search \} \} = await github\.graphql/,
    'the dedup search must destructure github.graphql correctly or the watcher throws instead of filing',
  );
});

// The monitor's issue-lifecycle gap (issue #1210): workflow-failure-issue.yml
// files an issue on a failing run and comments on every later failure, and
// historically nothing closed the issue when the watched workflow went green
// again — the auto-filed body's own "Do not close until the workflow passes
// on main" named a condition only a human or agent session executed. Five
// hand-closes in three days (#1148/#1163/#1184/#1187/#1191) and #1208 sitting
// actionable for hours after recovery were the measured cost. The structural
// fix landed per issue #1222 (the workflow-file remainder of #1210): the
// close-on-recovery job. These tests pin that the job exists, that its gate
// mirrors the open-issue job's watched-leg admission with `success` instead
// of `failure`, and that the runbooks record the landed state while keeping
// the manual fallback procedure.

test('the close-on-recovery job exists and mirrors the open-issue gate with success (issues #1210/#1222)', () => {
  assert.ok(
    /^  close-on-recovery:/m.test(workflow),
    'workflow-failure-issue.yml lost its close-on-recovery job; the monitor files issues it never closes again (issues #1210/#1222)',
  );
  const openIssueJob = workflow.split('  open-issue:', 2)[1].split('\n  close-on-recovery:', 1)[0];
  const closeJob = workflow.split('  close-on-recovery:', 2)[1].split('\n\npermissions:', 1)[0];
  const gateOf = (job) => job.split("if: >-\n", 2)[1].split('\n    steps:', 1)[0].replace(/\s+/g, ' ').trim();
  const openGate = gateOf(openIssueJob);
  const closeGate = gateOf(closeJob);
  assert.ok(
    openGate.startsWith("github.event.workflow_run.conclusion == 'failure'"),
    'the open-issue job no longer gates on failure; re-derive the close-on-recovery gate mirror',
  );
  // The close-on-recovery gate mirrors the open-issue gate's watched-leg
  // admission exactly, with `success` instead of `failure`. It may add a
  // leading `github.event_name == 'workflow_run' &&` guard (harmless: the
  // workflow only ever runs on workflow_run), but the watched-leg logic
  // itself must not drift.
  const stripEventNameGuard = (gate) => gate.replace(/^github\.event_name == 'workflow_run' && /, '');
  assert.equal(
    stripEventNameGuard(closeGate),
    openGate.replace("conclusion == 'failure'", "conclusion == 'success'"),
    'the close-on-recovery job gate must mirror the open-issue job gate exactly with success instead of failure, so a green PR-preview run can never close a main-push failure issue (issue #1222)',
  );
});

test('the close-on-recovery search matches the open-issue dedup search exactly (issues #1210/#1222)', () => {
  const closeJob = workflow.split('  close-on-recovery:', 2)[1];
  assert.ok(
    /gh issue close "\$ISSUE_NUMBER" --repo "\$REPOSITORY"/.test(closeJob),
    'the close-on-recovery job no longer closes the found issue; the lifecycle gap is back (issue #1222)',
  );
  assert.ok(
    /--comment "The \$\{SAFE_WORKFLOW_NAME\} workflow completed green again/.test(closeJob),
    'the close-on-recovery job must leave a comment naming the green run so the close is auditable (issue #1222); the name renders through the escaped copy (issue #1260)',
  );
  // Both jobs' dedup selection must route through the SAME shared mode and
  // derive SEARCH_TITLE from the same WORKFLOW_NAME env var. Before #1245
  // this test pinned two inline `gh issue list` search blocks to be
  // byte-identical; the extraction replaced both copies with one call to
  // scripts/startup_failure_patrol.sh select-tracker, so the drift-proof
  // contract is now copy identity plus the same title derivation: if one
  // job's SEARCH_TITLE stops matching the other's (or one job regains an
  // inline search), the close can miss or hit issues the creation side
  // would not.
  const openIssueJob = workflow.split('  open-issue:', 2)[1].split('\n  close-on-recovery:', 1)[0];
  for (const [label, jobText] of [['open-issue', openIssueJob], ['close-on-recovery', closeJob]]) {
    assert.ok(
      /scripts\/startup_failure_patrol\.sh select-tracker/.test(jobText),
      `the ${label} job no longer dedups through the shared select-tracker mode; its search can drift from the other job's (issue #1245)`,
    );
    assert.ok(
      !/gh issue list/.test(jobText),
      `the ${label} job regained an inline 'gh issue list' dedup search; the copy-identity contract is broken (issue #1245)`,
    );
    assert.ok(
      /export SEARCH_TITLE="Workflow failure: \$\{WORKFLOW_NAME\}"/.test(jobText),
      `the ${label} job no longer derives SEARCH_TITLE from WORKFLOW_NAME; the close can miss or hit issues the creation side would not (issue #1222)`,
    );
  }
});
