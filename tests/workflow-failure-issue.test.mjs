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

// The Dec-6 closed total and the Dec-7 fourth day (issues #1172/#1171): the
// Dec-6 count is 63 of 63 for the whole day (the 22-of-22 was a 09:15Z
// same-day snapshot, the same snapshot-to-closed-total drift #1125/#1140
// documented for Dec 4/5; the "90 of 90" recorded from PR #1181 through
// PR #1189 was a double-count - 63 Dec-6 runs + the 27 Dec-7 runs through
// 06:16:17Z that the SLO 12 row counts in Dec-7's own day), and 2026-12-07
// was a fourth consecutive 100% day that closed at 57 of 57 through the
// 23:14:22Z event (the 27-of-27 through the 06:16:17Z event was the 09:40Z
// snapshot; the 09:54Z triple extended the day past it - the same
// drift, fourth occurrence). These keep the streak record from freezing at
// any same-day snapshot the way it did before #1125/#1140/#1172 each
// extended it.

test('the incident-class section closes the Dec 6 count at the full-day total', () => {
  assert.ok(
    /The day closed at 63 of 63 runs/.test(runbook),
    'the Dec 6 count is no longer closed at 63/63; re-verify against the Actions API before rewording (issue #1172)',
  );
  assert.ok(
    /47719151695/.test(runbook),
    'the day-closing Dec 6 burst run ID (23:56:17Z) is no longer cited as evidence',
  );
  assert.ok(
    /16 `AI Fix with Copilot` \+ 31\s*`Copilot PR Automation` \+ 16 `Greetings`/.test(
      runbook.replace(/\s+/g, ' '),
    ),
    'the Dec 6 closed total no longer shows its per-workflow decomposition (16+31+16=63), the check that keeps the total from drifting back to the double-counted 90 (issue #1185 count record)',
  );
  assert.ok(
    /the "90 of 90" this\s*paragraph carried from PR #1181 through\s*PR #1189 was a double-count/.test(
      runbook.replace(/\s+/g, ' '),
    ),
    'the runbook no longer records that the 90-of-90 figure (63 Dec-6 runs + the 27 Dec-7 pre-window runs SLO 12 counts in Dec-7 own day) was a double-count; keep the correction history so the figure is not reintroduced (issue #1185 count record)',
  );
});

test('the incident-class section records the 2026-12-07 fourth consecutive 100% day', () => {
  assert.ok(
    runbook.includes(
      '### The 2026-12-07 continuation (the fourth consecutive 100% day, and the patrol\'s first firing)',
    ),
    'the Dec 7 continuation section heading was renamed or removed; update the SLO 12 row and README that reference the closed-day record',
  );
  assert.ok(
    /all 57\s*`pull_request_target` runs on 2026-12-07 through the 23:14:22Z event/.test(runbook),
    'the Dec 7 count is no longer recorded at the 23:50Z verification bound (57 through the 23:14:22Z event); re-verify against the Actions API before rewording (issues #1172/#1185)',
  );
});

// The Dec-7 count at the 23:50Z verification and the count-record rotation
// (issues #1185/#1192): the day's count kept growing past every snapshot taken
// of it (27 through 06:16:17Z, 30 through 09:54:20Z, 45 through 14:45:52Z, 50
// through 16:26:07Z, 53 through 18:07:20Z, then 57 through 23:14:22Z - the
// same snapshot-to-closed-total drift every prior burst day needed a second
// pass to correct, four times inside one day), reaching 57 of 57 in-class
// runs across 17 branches. The running record rotated from #1171 (thirteen
// collateral closes on 2026-12-07: a relay-rewritten `Fixes` keyword plus
// the sweep/prow re-close loop re-firing that immutable connection) to the
// re-filed tracker #1185, which was itself collateral-closed three times
// within 17 minutes on 2026-12-08 (prow on the #1190 merge - the same
// relay-rewrite vector - then the sweep twice), so the record rotated on to
// #1192, filed under the patrol's exact dedup title so the patrol's next run
// comments there instead of filing a duplicate. These pins keep the rotation
// from being silently reverted to a closed tracker.

test('the incident-class section records the Dec 7 count at the 23:50Z verification bound', () => {
  assert.ok(
    /57 in-class runs through the 23:14:22Z\s*event at the 23:50Z verification/.test(
      runbook.replace(/\s+/g, ' '),
    ),
    'the Dec 7 count is no longer recorded at the 23:50Z verification bound (57 through the 23:14:22Z event); re-verify against the Actions API before rewording (issues #1172/#1185)',
  );
  assert.ok(
    /47886865696/.test(runbook),
    'the 18:07:20Z burst run ID is no longer cited as evidence on the count trail (issue #1185)',
  );
  assert.ok(
    /47942356248/.test(runbook),
    'the day-bound Dec 7 burst run ID (23:14:22Z) is no longer cited as evidence (issue #1185)',
  );
});

test('the incident-class section rotates the count record to the re-filed tracker', () => {
  assert.ok(
    /\[issue #1238\]/.test(runbook),
    'the runbook no longer cites issue #1238, the re-filed count-record tracker (issues #1185/#1192/#1238)',
  );
  assert.ok(
    /that issue is the count record for the covered portion beyond the first window/.test(
      runbook.replace(/\s+/g, ' '),
    ),
    'the count-record contract sentence no longer names #1238 as the running record; the tracker-contract registry in tests/closing-keyword-tracker-collision.test.mjs protects this citation (issues #1185/#1192/#1238)',
  );
  assert.ok(
    /collateral-closed \*\*thirteen times\*\*/.test(runbook.replace(/\s+/g, ' ')),
    'the rotation rationale (thirteen collateral closes of #1171) is no longer recorded next to the citation (issue #1185)',
  );
  assert.ok(
    /collateral-closed \*\*three times within 17 minutes\*\* on 2026-12-08/.test(runbook),
    'the second rotation rationale (three collateral closes of #1185 on 2026-12-08: the relay-rewritten PR #1190 citation, then the sweep twice) is no longer recorded next to the citation (issues #1185/#1192)',
  );
});

// The Dec-8 continuation (issue #1192's fourth collateral close and the fifth
// consecutive 100% day): the day stood at 12 of 12 in-class runs through the
// 04:16:40Z event at the ~05:15Z verification, 15 of 15 at the 06:33Z
// re-verification during the fifth-day record PR's re-land, 21 of 21 through
// the 07:48:59Z event at the ~08:00Z third pass, 28 of 28 through the
// 09:26:10Z event at the ~09:35Z fourth pass, and 64 of 64 through the
// 14:43:00Z event at the ~15:0xZ fifth pass, still producing
// events - every prior burst day's snapshot needed a second pass to reach its
// closed total, and this day has now taken the same drift four times. The
// tracker took its fourth collateral close at 04:36:15Z (PR #1193's merge
// firing the relay's hive-close-on-merge marker, the owner-side #1182 loop's
// fifth shape) and was reopened at 04:55:42Z with fresh per-repo evidence; the
// close condition (a patrol window with zero in-class runs, verified per repo)
// remained unmet. The fifth day's own record PR was itself closed unmerged by
// a supersession misfire (the sweep read its Refs #1192 citation as a claim on
// the closed ancestor #1185), re-landed byte-identical as #1204 and merged
// 07:00:24Z - the #1182 loop's sixth shape, recorded as issue #1205. The
// tracker then took a fifth collateral close on the #1207 merge (the
// relay-rewrite vector appending a closing keyword to the live PR body after
// opening), the first caught by the registry liveness test rather than a
// patrol comment; the monitor auto-filed issue #1208 and the reopen followed
// the main-push runbook's triage steps. The afternoon that followed became a
// close/reopen war: the likely-done sweep (issue #1225's class) closed the
// tracker twenty more times 09:57Z-15:02Z (24 closes on the day against 24
// reopens, the last at 15:04:15Z), the liveness guard reddened four more
// push-to-main runs (48039517902, 48045734124, 48059959213 and 48083786553,
// the monitor auto-filing issue #1224 for the 12:28Z red), and the tracker's
// day total of closes reached twenty-four before the 15:04:15Z reopen held
// into the fifth-pass verification.
// These pins keep the fifth day, its
// drift trail, the closes, the war, and the misfire-and-re-land on the record
// so the tracker's history cannot be silently trimmed to the clean rotations.

test('the incident-class section records the 2026-12-08 fifth consecutive 100% day', () => {
  assert.ok(
    runbook.includes(
      '### The 2026-12-08 continuation (the fifth consecutive 100% day)',
    ),
    'the Dec 8 continuation section heading was renamed or removed; update the SLO 12 row and README that reference the five-day record',
  );
  assert.ok(
    /all 64\s*`pull_request_target` runs on 2026-12-08 through the 14:43:00Z event/.test(runbook),
    'the Dec 8 count is no longer recorded at the 14:43:00Z event bound (64 of 64 at the ~15:0xZ fifth-pass verification; 28 of 28 at ~09:35Z, 21 of 21 at ~08:00Z, 15 of 15 at 06:33Z, 12 of 12 at ~05:15Z before it); re-verify against the Actions API before rewording (issue #1192 count record)',
  );
  assert.ok(
    /a snapshot, not a closed total/.test(runbook),
    'the Dec 8 figure is no longer marked as a snapshot rather than a closed total; keep the marker so the day is not mistaken for final (issue #1192 count record)',
  );
  assert.ok(
    /12 of 12 through the 04:16:40Z event at the\s*~05:15Z verification, 15 of 15 at the 06:33Z/.test(runbook.replace(/\s+/g, ' ')),
    'the Dec 8 day\'s own snapshot-drift trail (12 of 12 at ~05:15Z, then 15 of 15 at the 06:33Z re-verification, then 21 of 21, then 28 of 28, then 64 of 64) is no longer recorded; keep it so the day\'s figure is never mistaken for its first snapshot (issue #1192 count record)',
  );
  assert.ok(
    /47949397339/.test(runbook),
    'the day-closing Dec 7 burst run ID (23:58:17Z, the triple that took Dec 7 from 57 to 60) is no longer cited as evidence (issue #1192 count record)',
  );
  assert.ok(
    /scanner\/fix-1205/.test(runbook),
    'the seventh Dec-8 triple (scanner/fix-1205, the PR stream behind the supersession-misfire record #1205) is no longer named in the per-branch trail; re-verify against the Actions API before rewording (issue #1192 count record)',
  );
  assert.ok(
    /ops\/dec8-count-extend-1192/.test(runbook),
    'the eighth Dec-8 branch (ops/dec8-count-extend-1192, the count-extend PR #1207 whose merge carried the tracker\'s fifth collateral close) is no longer named in the per-branch trail; re-verify against the Actions API before rewording (issue #1192 count record)',
  );
  assert.ok(
    /outreach\/funnel-tracker-liveness-guard/.test(runbook),
    'the ninth Dec-8 branch (outreach/funnel-tracker-liveness-guard, PR #1209) is no longer named in the per-branch trail; re-verify against the Actions API before rewording (issue #1192 count record)',
  );
  assert.ok(
    /scanner\/fix-1222/.test(runbook),
    'the sixteenth Dec-8 branch (scanner/fix-1222, the close-on-recovery job PR #1223 behind issue #1222) is no longer named in the per-branch trail; re-verify against the Actions API before rewording (issue #1192 count record)',
  );
  assert.ok(
    /guide\/docs-python-floor/.test(runbook),
    'the twentieth Dec-8 branch (guide/docs-python-floor, the day\'s newest triple at 14:42:59Z-14:43:00Z) is no longer named in the per-branch trail; re-verify against the Actions API before rewording (issue #1192 count record)',
  );
  assert.ok(
    /console 489, console-kb 63, docs 60, kubestellar-mcp 54,\s*homebrew-tap 32/.test(runbook.replace(/\s+/g, ' ')),
    'the org-wide Dec-8 totals at the fifth-pass verification (console 489, console-kb 63, docs 60, kubestellar-mcp 54, homebrew-tap 32) are no longer recorded; re-verify against the Actions API before rewording (issue #1192 count record)',
  );
});

// The Dec-8 afternoon close/reopen war (issues #1224/#1225): after the
// 09:43:23Z reopen the likely-done sweep closed the tracker twenty more
// times (09:57:04Z-15:02:11Z, 24 closes on the day against 24 reopens), the
// liveness guard reddened four more push-to-main Python Unit Tests runs
// while it was closed (48039517902 at 10:25Z, 48045734124 at 11:02Z,
// 48059959213 at 12:28Z, 48083786553 at 14:38Z), and the monitor auto-filed
// issue #1224 for the 12:28Z red. The pins keep the war, the four red runs,
// and the day-total figure on the record so the guard's firings cannot be
// trimmed to its first.

// The fifth collateral-close vector and the post-freeze flap (issue
// #1233, 2026-12-08 evening): PR #1231's merge closed the protected
// tracker with zero closing keywords anywhere - the opening relay had
// attached a Development-side `connected` link from the PR to the
// tracker at PR-open (15:19:19Z, one second after opening), and prow's
// merge closed the tracker through the link at 16:51:18Z, three seconds
// after the 16:51:15Z merge. `lifecycle/frozen` did not stop it (the
// label blocks stale.yml, not a Development-linked merge close), and the
// war re-fired past the freeze: 28 closes against 27 reopens on the day
// by 17:42Z, reddening the 16:51Z push run 48111095463 on the liveness
// arm. The pins keep the vector, the zero-keyword fact, the link
// mechanism, the freeze boundary, and the flap tally on the record so
// the fifth vector cannot be silently trimmed to a war footnote and the
// next keyword-free close has a number to cite.

test('the incident-class section records the fifth collateral-close vector and the post-freeze flap', () => {
  assert.ok(
    /fifth collateral-close vector closed\s*the tracker on a keyword-free merge/.test(runbook),
    'the fifth collateral-close vector (a Development-side link closing the tracker on a keyword-free merge) is no longer recorded; re-verify against PR #1231\'s timeline before rewording (issue #1233)',
  );
  assert.ok(
    /connected.*event.*15:19:19Z|15:19:19Z.*connected/.test(runbook.replace(/\s+/g, ' ')),
    'the Development-link attachment timestamp (15:19:19Z, one second after PR #1231 opened) is no longer recorded; it is what makes this vector invisible to every text-scanning guard (issue #1233)',
  );
  assert.ok(
    /16:51:15Z.*closed.*16:51:18Z|16:51:18Z.*three seconds/.test(runbook.replace(/\s+/g, ' ')),
    'the keyword-free close timestamps (merge 16:51:15Z, close 16:51:18Z) are no longer recorded next to the fifth vector (issue #1233)',
  );
  assert.ok(
    /lifecycle\/frozen` does not stop it/.test(runbook),
    'the freeze-label boundary (lifecycle/frozen blocks stale.yml, not a Development-linked merge close) is no longer recorded (issue #1233)',
  );
  assert.ok(
    /28 closes against 27 reopens/.test(runbook),
    'the post-freeze flap tally (28 closes, 27 reopens on the day by 17:42Z) is no longer recorded; keep the flap countable (issue #1233)',
  );
  assert.ok(
    /issue #1233\]/.test(runbook),
    'the runbook no longer cites issue #1233, the fifth vector\'s evidence record and the rotation deliverable (issue #1233)',
  );
});

test('the main-push runbook records the Development-link failure class', () => {
  const gapRunbook = readFileSync(
    new URL('../runbooks/main-push-ci-failure-gap.md', import.meta.url),
    'utf8',
  );
  assert.ok(
    /Failure Class: Development-Link Collateral Close/.test(gapRunbook),
    'the Development-link collateral close section is no longer recorded in main-push-ci-failure-gap.md; re-verify against PR #1231\'s timeline before rewording (issue #1233)',
  );
  assert.ok(
    /closingIssuesReferences` therefore shows 1192|closingIssuesReferences.*1192/.test(gapRunbook.replace(/\s+/g, ' ')),
    'the closingIssuesReferences evidence (the linked PR shows the tracker with no keyword anywhere) is no longer stated in the Development-link section (issue #1233)',
  );
  assert.ok(
    /first vector in the chain that\s*text discipline cannot prevent/.test(gapRunbook.replace(/\s+/g, ' ')),
    'the boundary statement (the first vector text discipline cannot prevent) is no longer in the Development-link section; keep it so no one audits PR text expecting to catch this class (issue #1233)',
  );
});

test('the incident-class section records the Dec-8 afternoon close/reopen war and its four red runs', () => {
  assert.ok(
    /afternoon close\/reopen war, and the\s*guard reddened `main` four times/.test(runbook),
    'the Dec-8 afternoon close/reopen war (the likely-done sweep, twenty more closes 09:57Z-15:02Z, 24 on the day) is no longer recorded as the context of the guard\'s later firings; re-verify against the issue timeline before rewording (issue #1192 count record)',
  );
  assert.ok(
    /48039517902/.test(runbook),
    'the first war-time red run (48039517902, 10:25:19Z on the #1212 merge, subtest 18 with the tracker closed) is no longer cited as liveness-guard firing evidence (issues #1192/#1224)',
  );
  assert.ok(
    /48045734124/.test(runbook),
    'the second war-time red run (48045734124, 11:02:20Z on the #1221 merge, subtest 18 - the close landed nine seconds before the run started) is no longer cited as liveness-guard firing evidence (issues #1192/#1224)',
  );
  assert.ok(
    /48059959213/.test(runbook),
    'the third war-time red run (48059959213, 12:28:18Z on the #1223 merge, subtest 18 with the tracker closed) is no longer cited as liveness-guard firing evidence (issues #1192/#1224)',
  );
  assert.ok(
    /48083786553/.test(runbook),
    'the fourth war-time red run (48083786553, 14:38:19Z on the #1227 merge, subtest 18, the monitor commenting it on issue #1224) is no longer cited as liveness-guard firing evidence (issues #1192/#1224)',
  );
  assert.ok(
    /24 closes\s*and 24 reopens on the day/.test(runbook),
    'the re-filed tracker\'s day-total close/reopen figure (24 closes, 24 reopens, 04:36Z-15:04Z) is no longer recorded; keep the war countable (issue #1192 count record)',
  );
  assert.ok(
    /reopened 15:04:15Z/.test(runbook),
    'the war\'s last reopen timestamp (15:04:15Z, the reopen that held into the fifth-pass verification) is no longer recorded (issue #1192 count record)',
  );
});

test('the incident-class section records the tracker\'s fourth collateral close on Dec 8', () => {
  assert.ok(
    /collateral-closed a fourth time at 04:36:15Z/.test(runbook),
    'the tracker\'s fourth collateral close (PR #1193\'s merge firing hive-close-on-merge at 04:36:15Z) is no longer recorded; re-verify against the issue timeline before rewording (issues #1185/#1192)',
  );
  assert.ok(
    /04:55:42Z/.test(runbook),
    'the Dec 8 reopen timestamp (04:55:42Z, the evidence-carrying reopen) is no longer recorded next to the fourth close (issue #1192)',
  );
  assert.ok(
    /a patrol window with zero in-class `pull_request_target` runs, verified per\s*repo/.test(
      runbook.replace(/\s+/g, ' '),
    ),
    'the close condition (a patrol window with zero in-class runs, verified per repo) is no longer stated with the fourth close; keep it so no PR citation can be read as the close condition (issue #1192)',
  );
});

// The tracker's fifth collateral close (2026-12-08 09:04:17Z, the #1207
// merge): the relay appended a closing keyword to the live PR body after
// opening - the same rewrite vector as #1171 via PR #1174 and #1185 via
// PR #1190 - and prow closed #1192 two seconds after the merge. What makes
// this close distinct from the fourteen before it: the tracker-contract
// registry's liveness test failed the next push-to-main Python Unit Tests
// run one second after the merge, the monitor auto-filed issue #1208, and
// the reopen followed the main-push runbook's triage steps. The pins keep
// the close, the catch mechanism, and the auto-filed issue on the record so
// the guard's first firing cannot be silently trimmed away.

test('the incident-class section records the tracker\'s fifth collateral close and the liveness guard\'s first catch', () => {
  assert.ok(
    /fifth collateral close, and for the first time the\s*liveness guard/.test(runbook),
    'the tracker\'s fifth collateral close (the #1207 merge at 09:04:17Z, relay-rewritten citation) is no longer recorded as the liveness guard\'s first catch; re-verify against the issue timeline before rewording (issue #1192)',
  );
  assert.ok(
    /closed \[#1192\].*at\s*09:04:17Z, two seconds after it/.test(runbook.replace(/\s+/g, ' ')),
    'the prow close timestamp (09:04:17Z, two seconds after the 09:04:15Z merge) is no longer recorded next to the fifth close (issue #1192)',
  );
  assert.ok(
    /48025635464/.test(runbook),
    'the Python Unit Tests run ID that caught the fifth close (48025635464, created one second after the merge) is no longer cited as the liveness guard\'s first firing evidence (issues #1192/#1208)',
  );
  assert.ok(
    /issue #1208\]\(https:\/\/github\.com\/kubestellar\/console-marketplace\/issues\/1208\)/.test(runbook),
    'the monitor\'s auto-filed issue for the red run (#1208, "Workflow failure: Python Unit Tests") is no longer cited; it is the alert half of the guard\'s first firing (issue #1208)',
  );
  assert.ok(
    /reopened at 09:23:17Z/.test(runbook),
    'the fifth close\'s reopen timestamp (09:23:17Z, per the main-push runbook\'s triage steps) is no longer recorded (issue #1192)',
  );
  assert.ok(
    /fourteen closes of #1171, three of #1185, four\s*of #1192/.test(runbook.replace(/\s+/g, ' ')),
    'the tracker chain\'s close tally (fourteen closes of #1171, three of #1185, four of #1192) is no longer recorded after the fifth close; keep the chain countable (issue #1192)',
  );
  assert.ok(
    /09:29:53Z, reopened 09:31:55Z; 09:41:46Z, reopened 09:43:23Z/.test(runbook),
    'the two post-reopen sweep closes (09:29:53Z and 09:41:46Z, each reopened within minutes) are no longer recorded; they show the partially-addressed-label re-target loop the morning took (issue #1192)',
  );
});

// The sixth #1182 shape (issue #1205): the supersession sweep closed the
// record PR itself (not the tracker) on 2026-12-08 at 05:54:19Z, attributing
// a claim on the closed ancestor #1185 that the PR's own text never made.
// The runbook must keep recording the shape and its repo-side boundary so a
// recurrence has a number to cite and no one "fixes" the wrong half here.

test('the incident-class section records the sixth #1182 shape: the sweep closed the record PR', () => {
  assert.ok(
    /sixth shape: closing the PR that carries the\s*record/.test(runbook),
    'the sixth #1182 shape (the supersession sweep closing record PR #1203 rather than the tracker) is no longer recorded; re-verify against the PR timeline before rewording (issue #1205)',
  );
  assert.ok(
    /05:54:19Z/.test(runbook),
    'the PR #1203 close timestamp (05:54:19Z, marker hive:pr-supersession-sweep) is no longer recorded (issue #1205)',
  );
  assert.ok(
    /#1203 never claimed #1185/.test(runbook),
    'the runbook must keep stating that #1203 never claimed the closed ancestor #1185 - the sweep followed derived claim metadata, not the PR text (issue #1205)',
  );
  assert.ok(
    /re-landed byte-identical as PR #1204/.test(runbook),
    'the mechanical repair (the same commit re-landed byte-identical as PR #1204, merged 07:00:15Z) is no longer recorded; the next occurrence needs the pattern (issue #1205)',
  );
  assert.ok(
    /one so far: #1203/.test(runbook),
    'the separate count of PR-shape closes (one so far: #1203) is no longer stated; tracker closes and PR closes of this shape are counted separately (issue #1205)',
  );
});

test('the closing-keyword runbook records the claim-metadata sweep vector', () => {
  const gapRunbook = readFileSync(
    new URL('../runbooks/main-push-ci-failure-gap.md', import.meta.url),
    'utf8',
  );
  assert.ok(
    /Third vector \(2026-12-08, issue #1205\): a sweep keyed on claim metadata/.test(gapRunbook),
    'the third collateral-close vector (the claim-metadata-keyed supersession sweep) is no longer recorded in main-push-ci-failure-gap.md; re-verify against PR #1203\'s timeline before rewording',
  );
  assert.ok(
    /verify the claimed number in the PR's own text/.test(gapRunbook),
    'the sweep-side fix (verify the claimed number in the PR\'s own text, that it is closed, and that the closing PR covers the diff) is no longer stated; issue #1205 tracks it',
  );
});

// The first vector's second firing (issue #1208): the relay appended a
// closing keyword to PR #1207's live body after opening, prow closed
// tracker #1192 on the merge, and - for the first time in the chain - the
// registry liveness test caught it, failing the push-to-main unit-test run
// one second after the merge so the monitor could auto-file issue #1208.
// The pin keeps the vector's second firing and the guard's first firing on
// the record so neither the rewrite's recurrence nor the backstop's proof
// can be silently trimmed away.

test('the closing-keyword runbook records the relay-append firing and the liveness catch', () => {
  const gapRunbook = readFileSync(
    new URL('../runbooks/main-push-ci-failure-gap.md', import.meta.url),
    'utf8',
  );
  assert.ok(
    /First vector's second firing, appended after opening \(2026-12-08, run\s*48025635464, auto-filed issue #1208\)/.test(gapRunbook.replace(/\s+/g, ' ')),
    'the relay-append instance (the first vector\'s second firing, run 48025635464, auto-filed issue #1208) is no longer recorded in main-push-ci-failure-gap.md; re-verify against PR #1207\'s timeline before rewording',
  );
  assert.ok(
    /it appears nowhere in the submitted body/.test(gapRunbook),
    'the runbook must keep stating that the appended keyword appears nowhere in the PR\'s submitted body - the rewrite happened after opening, which is what makes the post-open re-check window insufficient (issue #1208)',
  );
  assert.ok(
    /failed the `push`-to-`main` `Python Unit Tests` run created one second\s*after the merge/.test(gapRunbook.replace(/\s+/g, ' ')),
    'the liveness guard\'s first firing (the push-to-main unit-test run failing one second after the merge) is no longer recorded; it is the proof the backstop works (issue #1208)',
  );
  assert.ok(
    /cannot prevent the close - nothing repo-side can/.test(gapRunbook),
    'the runbook must keep the boundary statement (the guard converts a collateral close into an actionable red; it cannot prevent the close) so no one looks for a repo-side prevention that does not exist (issue #1208)',
  );
});

// The fifth day's record PR (the supersession misfire and re-land, issue
// #1205): PR #1203 was closed unmerged by the supersession sweep reading its
// Refs #1192 citation as a claim on the closed ancestor #1185, so main
// briefly had no Dec-8 record at all; the identical commit re-landed as
// #1204 and merged 07:00:24Z. This is the #1182 owner-side loop's sixth
// shape - it closed the record-carrying PR instead of the tracker. The pin
// keeps the misfire-and-re-land on the record so the fifth-day section's
// provenance (why the fifth-day diff landed under a re-pick branch) is not
// silently trimmed away.

test('the runbook records the fifth-day record PR\'s supersession misfire and re-land', () => {
  assert.ok(
    /PR #1203 \(the fifth-day record, head 8906d2d\) was closed unmerged/.test(runbook.replace(/\s+/g, ' ')),
    'the fifth-day record PR #1203\'s unmerged close (the supersession sweep, ~06:0xZ Dec 8) is no longer recorded; re-verify against the PR timeline before rewording (issue #1205)',
  );
  assert.ok(
    /re-landed\s*byte-identical as \[PR #1204\]/.test(runbook.replace(/\s+/g, ' ')),
    'the byte-identical re-land of the fifth-day record as PR #1204 is no longer recorded; it is the provenance of the fifth-day section on main (issue #1205)',
  );
  assert.ok(
    /merged 07:00:24Z/.test(runbook),
    'PR #1204\'s merge timestamp (07:00:24Z, when the fifth-day record reached main) is no longer recorded (issue #1205)',
  );
  assert.ok(
    /sixth shape/.test(runbook),
    'the misfire\'s classification as the #1182 owner-side loop\'s sixth shape is no longer recorded; keep it so the close family stays countable (issues #1182/#1205)',
  );
});

// The first-firing record (issue #1172): the patrol's first scheduled run fired
// 2026-12-07T08:25:40Z and auto-filed issue #1171 with 75 in-window runs, and
// the monitor auto-filed #1148/#1163/#1165 before that. Every "no alert has
// been observed firing yet" claim is retired by these pins: the docs must keep
// recording the observed firings, with their run and issue IDs, so the
// coverage story cannot slide back to "never observed" while the evidence
// exists.

test('the runbook records the patrol first firing and its auto-filed issue', () => {
  assert.ok(
    /47780244436/.test(runbook),
    'the patrol first-run ID (2026-12-07T08:25:40Z) is no longer cited as the first-firing evidence (issue #1172)',
  );
  assert.ok(
    /75\s*in-window runs/.test(runbook),
    'the patrol first window\'s run count (75) is no longer recorded; re-verify against the patrol-filed issue before rewording',
  );
  assert.ok(
    /\[issue #1171\]/.test(runbook),
    'the runbook no longer cites issue #1171, the patrol\'s first auto-filed burst issue',
  );
  assert.ok(
    /#1172\]/.test(runbook),
    'the runbook no longer cites issue #1172, the first-firing evidence record',
  );
  // The retired claim must stay retired: this exact sentence was false from
  // 2026-12-06T19:00:47Z (the monitor\'s first auto-filed issue) onward.
  assert.doesNotMatch(
    runbook,
    /no `Workflow failure: \.\.\.` issue\s*has been auto-filed yet/,
    'the "no auto-filed issue yet" claim is back; the monitor filed #1148/#1163/#1165 and the patrol filed #1171 (issue #1172)',
  );
});

test('SLO 12 records the patrol first firing instead of the zero-runs state', () => {
  assert.ok(
    /47780244436/.test(slo),
    'SLO 12 no longer cites the patrol first-run ID; the coverage boundary must name the run that made "met" an observed firing (issue #1172)',
  );
  assert.ok(
    /\[#1171\]/.test(slo),
    'SLO 12 no longer cites issue #1171, the first patrol-filed burst issue',
  );
  assert.doesNotMatch(
    slo,
    /no patrol-filed issue exists for any burst day yet/,
    'the "no patrol-filed issue exists for any burst day yet" claim is back; the patrol filed #1171 on its first run (issue #1172)',
  );
});

test('SLO 12 closes the Dec 6 count and names the fourth 100% day', () => {
  assert.ok(
    /closed at 63 of 63 runs/.test(slo),
    'SLO 12 no longer records the Dec 6 closed total; re-verify against the Actions API before rewording (issue #1172)',
  );
  assert.ok(
    /double-counted the 27 Dec-7 runs through\s*06:16:17Z/.test(slo.replace(/\s+/g, ' ')),
    'SLO 12 no longer records that the retired 90-of-90 figure double-counted the 27 Dec-7 pre-window runs (issue #1185 count record)',
  );
  assert.ok(
    /fourth consecutive 100% day/.test(slo),
    'SLO 12 no longer records 2026-12-07 as the fourth consecutive 100% day',
  );
  assert.ok(
    /a fifth day is running as of the ~15:0xZ fifth-pass verification on\s*2026-12-08/.test(slo.replace(/\s+/g, ' ')),
    'SLO 12 no longer records the fifth consecutive 100% day (2026-12-08 partial at the ~15:0xZ fifth-pass verification, 64 of 64 through the 14:43:00Z event); re-verify against the Actions API before rewording (issue #1192 count record)',
  );
  assert.ok(
    /a fifth collateral close on the\s*#1207 merge at 09:04:17Z/.test(slo.replace(/\s+/g, ' ')),
    'SLO 12 no longer records the tracker\'s fifth collateral close (the #1207 merge at 09:04:17Z, relay-appended keyword, caught by the registry liveness test which auto-filed issue #1208); re-verify against the issue timeline before rewording (issues #1192/#1208)',
  );
  assert.ok(
    /twenty more\s*times 09:57Z-15:02Z \(24 closes on the day against 24 reopens\) while the\s*liveness guard reddened four more/.test(slo.replace(/\s+/g, ' ')),
    'SLO 12 no longer records the afternoon close/reopen war (the likely-done sweep\'s twenty further closes for a 24-close day, four more red runs, issue #1224 auto-filed); re-verify against the issue timeline before rewording (issues #1192/#1224/#1225)',
  );
  assert.ok(
    /re-landed\s*byte-identical as PR #1204 and merged 07:00:24Z/.test(slo.replace(/\s+/g, ' ')),
    'SLO 12 no longer records the fifth-day record PR\'s supersession misfire and re-land (closed unmerged on the wrong tracker number, re-landed as #1204, merged 07:00:24Z; issue #1205)',
  );
});

test('the README burst row names the patrol as the filing mechanism and the five-day record', () => {
  const row = readme
    .split('\n')
    .find((line) => line.includes('`startup_failure` at once'));
  assert.ok(row, 'README runbooks table must keep a row for the burst class');
  assert.match(
    row,
    /the patrol files a `workflow-failure` issue/,
    'the README row must name the patrol as the filing mechanism now that it has fired (issue #1172), not "no filed issue; not covered by any alert"',
  );
  assert.match(
    row,
    /223\/223/,
    'the README row must carry the four-closed-day total at the 23:50Z verification bound (223/223: 49 + 54 + 63 + 57; the retired 250 double-counted 27 Dec-7 runs inside the Dec-6 figure), not a same-day snapshot total',
  );
  assert.match(
    row,
    /plus 64 of 64 on the still-running Dec 8/,
    'the README row must carry the fifth day as a separate still-running figure (64 of 64 on Dec 8 at the ~15:0xZ fifth-pass verification, extended from the 12-of-12 ~05:15Z, 21-of-21 ~08:00Z and 28-of-28 ~09:35Z snapshots), not fold it into the closed-day total (issue #1192 count record)',
  );
  assert.match(
    row,
    /~108-hour org-wide window/,
    'the README row must carry the org-wide window at the ~15:0xZ fifth-pass verification mark (~108 hours from 02:54 Dec 4), not the retired ~102-hour mark (issue #1192 count record)',
  );
  assert.match(
    row,
    /auto-filed issue #1208/,
    'the README row must carry the liveness guard\'s first firing (the fifth collateral close caught by the registry liveness test, auto-filing issue #1208), not present the chain as patrol-comment-only detection (issue #1208)',
  );
  assert.match(
    row,
    /twenty-eight closes on Dec 8 of the second re-filing #1192 itself/,
    'the README row must carry the re-filed tracker\'s day-total close figure (twenty-eight closes: the likely-done-sweep war, then the Development-link close and the post-freeze flap; the first caught by the liveness guard and three more red runs auto-filing/commenting issue #1224), not stop at an earlier snapshot (issues #1192/#1224/#1233)',
  );
  assert.match(
    row,
    /auto-filing issue #1224/,
    'the README row must carry the war\'s second red run\'s auto-filed issue (#1224, the monitor issue the recovery-close job closes on the first green run), not present the guard as a one-firing event (issues #1224/#1225)',
  );
  assert.ok(
    !/\b250\/250 `pull_request_target` runs\b/.test(row),
    'the double-counted 250/250 total (which counted the 27 Dec-7 pre-window runs inside Dec-6) is back as the README row present-tense total; re-verify against the Actions API before rewording (issue #1185 count record)',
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
    /--comment "The \$\{WORKFLOW_NAME\} workflow completed green again/.test(closeJob),
    'the close-on-recovery job must leave a comment naming the green run so the close is auditable (issue #1222)',
  );
  // The search block must stay byte-identical to the open-issue job's dedup
  // search: same label, same in:title search, same exact-title jq filter.
  const searchBlock = (jobText) => {
    const start = jobText.indexOf('gh issue list');
    assert.ok(start !== -1, 'a job lost its gh issue list search; the close cannot drift from the creation side');
    return jobText.slice(start, jobText.indexOf('--jq', start))
      + jobText.slice(jobText.indexOf("--jq", start), jobText.indexOf('\n          )', start));
  };
  const openIssueJob = workflow.split('  open-issue:', 2)[1].split('\n  close-on-recovery:', 1)[0];
  assert.equal(
    searchBlock(closeJob).replace(/\s+/g, ' '),
    searchBlock(openIssueJob).replace(/\s+/g, ' '),
    'the close-on-recovery search drifted from the open-issue dedup search; the close can miss or hit issues the creation side would not (issue #1222)',
  );
});

test('the main-push runbook documents the manual recovery-close procedure (issue #1210)', () => {
  const gapRunbook = readFileSync(
    new URL('../runbooks/main-push-ci-failure-gap.md', import.meta.url),
    'utf8',
  );
  assert.ok(
    /## Closing the Auto-Filed Issue After Recovery/.test(gapRunbook),
    'the "Closing the Auto-Filed Issue After Recovery" section was removed; the fallback procedure for a close-on-recovery job that misses must stay documented (issue #1210)',
  );
  assert.ok(
    /close-on-recovery/.test(gapRunbook),
    'the runbook no longer points at the close-on-recovery job; the landed state and the fallback procedure must stay linked (issues #1210/#1222)',
  );
  assert.ok(
    /The recovery-close job has landed/.test(gapRunbook),
    'the runbook no longer records the close-on-recovery job as landed; docs describing a gap that is fixed are the #1074 failure mode (issue #1222)',
  );
  assert.ok(
    /The watched workflow's latest .push.-to-.main. run \(or .schedule/.test(
      gapRunbook.replace(/\s+/g, ' '),
    ),
    'the recovery-close procedure no longer requires verifying the green run on main itself; a local re-run does not exercise the same workflow file on the default branch (issue #1210)',
  );
});

test('the scheduled-scan runbook hands the recovery close to the main-push procedure', () => {
  const scanRunbook = readFileSync(
    new URL('../runbooks/scheduled-scan-alert-gap.md', import.meta.url),
    'utf8',
  );
  assert.ok(
    /closes itself once\s*the workflow recovers/.test(scanRunbook),
    'scheduled-scan-alert-gap.md no longer states that the monitor-filed issue closes itself on recovery; the Verifying Recovery step must keep the landed close-on-recovery job visible (issues #1210/#1222)',
  );
  assert.ok(
    /main-push-ci-failure-gap\.md.*Closing the\s*Auto-Filed Issue After Recovery/.test(
      scanRunbook.replace(/\n/g, ' '),
    ),
    'the scheduled-scan runbook no longer links the main-push runbook\'s recovery-close procedure; scheduled-leg failures recovered through this runbook would close their issue with no documented path (issue #1210)',
  );
});

// The likely-done sweep close (issue #1225, 2026-12-08): the Dec-8 tracker
// war's close side. No keyword was involved - the hive's completed-claim
// evaluation stamped hive/likely-done on the protected burst tracker three
// seconds before each silent close, while the burst was live (54/54) and
// the registry protected it. The pin keeps the fourth collateral-close
// vector and its triage loop on the record so the next war has a number to
// cite and nobody treats a green main run as a burst tracker's close
// condition.

test('the closing-keyword runbook records the likely-done sweep vector and its triage loop', () => {
  const gapRunbook = readFileSync(
    new URL('../runbooks/main-push-ci-failure-gap.md', import.meta.url),
    'utf8',
  );
  assert.ok(
    /Failure Class: Likely-Done Sweep Close \(2026-12-08, #1225\)/.test(gapRunbook),
    'the likely-done sweep close section (issue #1225) is no longer recorded in main-push-ci-failure-gap.md; re-verify the Dec-8 tracker war timeline before rewording',
  );
  assert.ok(
    /hive\/likely-done[\s\S]*?three seconds/.test(gapRunbook.replace(/\s+/g, ' ')),
    'the runbook must keep the label-to-close interval (three seconds, 13:12:06Z label, 13:12:09Z close) - it is what distinguishes this vector from the keyword vectors (issue #1225)',
  );
  assert.ok(
    /19 closes, 17 reopens/.test(gapRunbook),
    'the war tally (19 closes, 17 reopens on the burst tracker, 12:08Z-14:03Z) is no longer recorded; keep the chain countable (issue #1225)',
  );
  assert.ok(
    /Do not treat the green run as the tracker's close condition/.test(gapRunbook),
    'the runbook must keep the green-run boundary statement - a burst count-record tracker closes on a patrol window with no in-class runs, not on any workflow green (issue #1225)',
  );
  assert.ok(
    /naming the exact sweep needs the\s*hive audit log/.test(gapRunbook),
    'the runbook must keep the repo-side boundary (the sweep is hive-side; the audit log names it) so no one looks for a repo-side fix to a hive-side misfire (issue #1225)',
  );
});
