import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the doc half of issue #1169 (the never-started class): the runbook
// must not overstate the watch-list coverage, the liveness section must keep
// documenting the class with its manual fallback, and the patrol script must
// keep shipping the check-liveness mode the section names. Before #1169, the
// runbook said "a dead patrol is not silent" without qualification - true
// only for a patrol that runs and fails, false for one that stops running
// entirely (no workflow_run event at all) - and nothing documented the class
// or its manual detection. These tests pin the corrected state so it cannot
// slide back.
const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap.md', import.meta.url),
  'utf8',
);
const slo = readFileSync(
  new URL('../runbooks/SLO.md', import.meta.url),
  'utf8',
);
const script = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);
const workflow = readFileSync(
  new URL('../.github/workflows/startup-failure-patrol.yml', import.meta.url),
  'utf8',
);

test('the dead-patrol claim is scoped to the runs-and-fails class', () => {
  assert.doesNotMatch(
    runbook,
    /so a dead patrol is not silent\./,
    'the unqualified "a dead patrol is not silent" claim is false for the never-started class (issue #1169); it must stay scoped to a patrol that runs and fails',
  );
  assert.match(
    runbook,
    /a patrol that \*runs and fails\* is not silent/,
    'the scoped claim (runs and fails) must remain so the ordinary-failure coverage stays documented',
  );
});

test('the runbook documents the never-started class with its detector', () => {
  const section = runbook.split(
    '## Scheduled workflow liveness (never-started class)',
    2,
  )[1]?.split('\n## ', 1)[0];
  assert.ok(
    section,
    'the Scheduled workflow liveness (never-started class) section must exist in the runbook',
  );
  assert.match(
    section,
    /60-day/,
    'the section must name GitHub\'s 60-day repository-inactivity auto-disable, the silentest way a scheduled workflow stops',
  );
  assert.match(
    section,
    /check-liveness/,
    'the section must name the check-liveness mode as the tested half',
  );
  assert.match(
    section,
    /1169/,
    'the section must cite issue #1169, the class\'s tracker, so the never-started class keeps its issue link',
  );
});

test('the liveness section carries the manual fallback command', () => {
  const section = runbook.split(
    '## Scheduled workflow liveness (never-started class)',
    2,
  )[1]?.split('\n## ', 1)[0];
  assert.ok(section, 'the liveness section must exist');
  assert.match(
    section,
    /startup_failure_patrol\.sh check-liveness/,
    'the manual-detection block must invoke the patrol script\'s check-liveness mode',
  );
});

test('the patrol script ships the check-liveness mode the runbook names', () => {
  assert.match(
    script,
    /check-liveness\)/,
    'the patrol script must keep the check-liveness mode; the runbook section and the issue #1169 spec both name it',
  );
  assert.match(
    script,
    /Startup Failure Patrol:24:36/,
    'the watch table must keep watching the patrol itself (the self-watch the workflow_run layers cannot do); a workflow that cannot list its own name still gets age-checked here',
  );
  assert.match(
    script,
    /JSON Fuzzing:168:36|fuzz\.yml:JSON Fuzzing:168:36/,
    'the watch table must keep the weekly workflows at the 168h period',
  );
});

test('SLO 18 tracks the never-started class and its wired state', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 18 |'));
  assert.ok(row, 'SLO table must have a row 18 for the never-started class');
  assert.match(
    row,
    /check-liveness/,
    'SLO 18 must name the check-liveness mode as the tested half',
  );
  assert.match(
    row,
    /liveness. job|`liveness` job/,
    'SLO 18 must name the liveness job in startup-failure-patrol.yml as the wired half; flip this, the Status Note and the runbook Status paragraph together if the wiring is ever removed',
  );
  // The class boundary stays explicit: rows 5-14 cover runs-and-fails,
  // this row covers never-runs; conflating them is how the original
  // "a dead patrol is not silent" overstatement happened.
  assert.doesNotMatch(
    row,
    /workflow_run.*completed.*event of/,
    'SLO 18\'s target must not be a workflow_run-completed-event window: the class it tracks produces no event at all',
  );
});

test('the SLO 18 status note names the landed wiring half', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 18**', 2)[1];
  assert.ok(
    note,
    'the SLO Status Notes must carry a SLO 18 bullet',
  );
  assert.match(
    note.split('- **SLO')[0],
    /manual fallback/,
    'the note must keep pointing at the manual fallback as the final backstop (both halves go silent together if the workflow stops running entirely)',
  );
});

test('the README indexes the liveness row with its wired state', () => {
  const readme = readFileSync(
    new URL('../README.md', import.meta.url),
    'utf8',
  );
  const row = readme
    .split('\n')
    .find((line) => line.includes('stops running entirely'));
  assert.ok(
    row,
    'README runbooks table must have a row for the never-started class (a scheduled workflow stopping entirely), pointing at the liveness section',
  );
  assert.match(
    row,
    /scheduled-scan-alert-gap\.md#scheduled-workflow-liveness-never-started-class/,
    'the README row must deep-link the liveness section anchor',
  );
  assert.match(
    row,
    /check-liveness/,
    'the README row must name the check-liveness manual fallback',
  );
});

test('the wiring stays honest: the liveness job runs the tested mode', () => {
  // Issue #1169's workflow half has landed: the patrol workflow's `liveness`
  // job runs check-liveness. Pin the wired state so it cannot slide back:
  // the job must keep invoking the mode, and the runbook must keep
  // describing both halves as landed (flip this test, the runbook Status
  // paragraph and the Detecting-a-Failure-Today row in the same change if
  // the job is ever removed again).
  assert.match(
    workflow,
    /check-liveness/,
    'startup-failure-patrol.yml no longer runs check-liveness: issue #1169\'s workflow half has regressed; restore the liveness job and the runbook Status paragraph together',
  );
  assert.match(
    workflow,
    /^\s+liveness:\s*$/m,
    'startup-failure-patrol.yml must keep a dedicated liveness job with its own scoped permissions (actions: read, issues: write)',
  );
});

test('the first scheduled liveness run stays recorded as the close condition met', () => {
  // Issue #1169's close condition was "the liveness leg is live on main AND
  // its first scheduled run has completed green". The run happened
  // 2026-12-08T08:22Z (run 48018976257, "all scheduled workflows within
  // cadence"); pinning the record keeps the SLO 18 "met since" date
  // evidential instead of asserted, the same shape SLO 12's first-firing
  // test holds for the patrol itself.
  const section = runbook.split(
    '## Scheduled workflow liveness (never-started class)',
    2,
  )[1]?.split('\n## ', 1)[0];
  assert.ok(section, 'the liveness section must exist');
  assert.match(
    section,
    /First scheduled run \(2026-12-08/,
    'the liveness section must keep its First scheduled run record (run 48018976257, the tracker\'s close condition met); removing it severs SLO 18\'s met-since evidence',
  );
  assert.match(
    section,
    /all scheduled workflows within cadence/,
    'the record must quote the job\'s clean-window line, the empty-window clean-run contract the issue spec set',
  );
  const row = slo.split('\n').find((line) => line.startsWith('| 18 |'));
  assert.ok(row, 'SLO table must have a row 18');
  assert.match(
    row,
    /met since 2026-12-08/,
    'SLO 18\'s verification column must state the met-since date backed by the first green run, not an open-ended "once the first run completes" promise',
  );
});
