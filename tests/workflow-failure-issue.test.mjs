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

test('SLO 12 tracks the burst class and names the landed patrol', () => {
  assert.ok(slo.includes('| 12 |'), 'SLO.md lost its SLO 12 row for the startup_failure burst class');
  assert.ok(
    /\| 12 \|[^\n]*\*\*met since 2026-12-06\*\*/.test(slo),
    'SLO 12 row no longer states the patrol landed; if the patrol was removed or replaced, update the runbook section and this test together',
  );
  assert.ok(
    slo.includes('startup-failure-patrol.yml'),
    'SLO 12 no longer names the patrol workflow as its detection mechanism',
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
      doc.includes(`scheduled-scan-alert-gap.md#${UNWATCHED_SECTION_ANCHOR}`),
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

test('SLO 13 and SLO 14 track the daily cross-repo workflows and state their met status', () => {
  assert.ok(slo.includes('| 13 |'), 'SLO.md lost its SLO 13 row for console-render-smoke.yml');
  assert.ok(slo.includes('| 14 |'), 'SLO.md lost its SLO 14 row for console-registry-drift.yml');
  for (const row of [13, 14]) {
    assert.ok(
      new RegExp(`\\| ${row} \\|[^\n]*\\*\\*met since 2026-12-04\\*\\*`).test(slo),
      `SLO ${row} row no longer states it is met since 2026-12-04; if the watch was removed, update the daily-cross-repo-checks section and this test together`,
    );
  }
  assert.ok(
    slo.includes('[issue #1086](https://github.com/kubestellar/console-marketplace/issues/1086)'),
    'SLO 13/14 rows or status note no longer point at issue #1086, the watch-list gap record',
  );
});

test('the runbook records the 2026-10-19/20 red-main window for render-smoke', () => {
  assert.ok(
    runbook.includes('39235675266') && runbook.includes('39402141800'),
    'the daily-cross-repo-checks section no longer cites the two red main runs; keep the missed-detection window evidence',
  );
  assert.ok(
    /red on `main` for \*\*24 hours\*\*/.test(runbook),
    'the 24h red-main duration claim changed; re-verify against the Actions API before rewording',
  );
});

// The 2026-12-04 recalibration pins the burst-day facts the runbook and SLO 12
// record after the all-day recurrence (issue #1087): the in-repo count, the
// org-wide duration, and the escalation threshold. These keep the docs from
// sliding back to the shorter first-observation window.

test('the incident-class section records the full-day 2026-12-04 recurrence', () => {
  assert.ok(
    runbook.includes('49 of 49 runs, zero\nsuccesses, across 21 PR events on 14 branches'),
    'the incident-class section no longer records the full-day in-repo count; re-verify against the Actions API before rewording',
  );
  assert.ok(
    runbook.includes('spanning 04:12:39Z through\n**23:58:38Z**'),
    'the incident-class section no longer records the midnight end of the Dec 4 burst; the 09:56Z figure was a same-morning snapshot (issue #1125)',
  );
  assert.ok(
    /20\+ hours sustained from 02:54:36Z/.test(runbook),
    'the org-wide duration claim changed; re-verify against the sibling repositories before rewording',
  );
});

test('the incident-class section records the 2026-12-05 second consecutive 100% day, closed', () => {
  assert.ok(
    /54 of 54 runs through the 23:50:27Z\s*event/.test(runbook),
    'the incident-class section no longer records the closed Dec 5 recurrence count; re-verify against the Actions API before rewording (issues #1125/#1140)',
  );
  assert.ok(
    /47577624315/.test(runbook),
    'the 22:34Z Dec 5 burst triple run ID is no longer cited as evidence',
  );
  assert.ok(
    /47584550810/.test(runbook),
    'the day-closing Dec 5 burst triple run ID (23:50:27Z) is no longer cited as evidence',
  );
});

test('the incident-class section records the 2026-12-06 third consecutive 100% day', () => {
  assert.ok(
    /22 of 22 runs through the 09:11:29Z\s*event/.test(runbook),
    'the incident-class section no longer records the Dec 6 continuation count; re-verify against the Actions API before rewording (issue #1140)',
  );
  assert.ok(
    /47631781782/.test(runbook),
    'the newest Dec 6 burst triple run ID is no longer cited as evidence',
  );
  assert.ok(
    runbook.includes('### The 2026-12-06 continuation (the third consecutive 100% day)'),
    'the Dec 6 continuation section heading was renamed; update the SLO 12 row and README that reference the three-day record',
  );
  assert.ok(
    /\[issue #1140\]/.test(runbook),
    'the runbook no longer cites issue #1140, the three-day count record',
  );
});

test('the runbook names the explicit escalation threshold for SLO 12', () => {
  assert.ok(
    /100% of this\n   repository's `pull_request_target` runs fail/.test(runbook),
    'the escalation threshold (a 100% burst day) is no longer spelled out in the response section',
  );
});

test('SLO 12 and the runbook do not claim a workflow_run arm can detect the class', () => {
  assert.ok(
    /arm on `workflow-failure-issue\.yml` cannot work/.test(runbook),
    'the runbook no longer warns that a workflow_run startup_failure arm cannot fire (console-kb#3980 evidence); restore it before proposing such an arm',
  );
  assert.ok(
    /a `workflow_run` arm can never see them/.test(slo),
    'SLO 12 no longer records that a workflow_run arm can never see startup_failure runs',
  );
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
