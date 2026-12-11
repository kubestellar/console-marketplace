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
const runbook = ['runbook.md', 'incident-class.md', 'detector-classes.md', 'maintenance.md']
  .map((page) => readFileSync(new URL(`../runbooks/scheduled-scan-alert-gap/${page}`, import.meta.url), 'utf8'))
  .join('\n');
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
    /scheduled-scan-alert-gap\/detector-classes\.md#scheduled-workflow-liveness-never-started-class/,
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

// ── The liveness job's outcome record (issue #1281) ──
// The liveness job is the only detector for the never-started class, so its
// run must leave a grep-able record on every exit path. Issue #1281's
// "Write liveness outcome record" step has landed in the liveness job:
// these pins hold the wired state so it cannot slide back, the same way
// the issue #1169 wiring pins hold the check-liveness call. The
// both-directions shape (PR #1209 used it for check-issue-urls, and the
// patrol-liveness pins used it on the sibling repos, kubestellar/console-kb
// #4136 and kubestellar/mcp #1536) flipped to the wired half when the step
// landed: the caveat paragraph and the "(not yet wired)" heading went in
// the same change, and now the inverse drift - unwiring the record step
// while the runbook still documents it - fails the pins below.

const livenessRecordSection = () =>
  runbook.split(
    '### The liveness job\'s outcome record',
    2,
  )[1]?.split('\n### ', 1)[0];

test('the runbook documents the liveness job\'s landed outcome record', () => {
  const section = livenessRecordSection();
  assert.ok(
    section,
    'the liveness section must keep an outcome-record subsection (heading "The liveness job\'s outcome record") documenting the record step: without it a responder reading the job log has no documented reason for the record\'s shape',
  );
  assert.doesNotMatch(
    section,
    /not yet wired/,
    'the record step has landed, so the outcome-record subsection must not carry the not-yet-wired caveat any more: the PR that landed the step removes the caveat in the same change (issue #1281)',
  );
  assert.match(
    section,
    /liveness-summary/,
    'the subsection must name the liveness-summary mode the workflow step invokes',
  );
  assert.match(
    section,
    /SCHEDULED_LIVENESS_SUMMARY/,
    'the subsection must show the SCHEDULED_LIVENESS_SUMMARY record line so a responder grepping job logs knows the shape to look for',
  );
});

test('the patrol script ships the liveness-summary mode the spec names', () => {
  assert.match(
    script,
    /liveness-summary\)/,
    'the patrol script must keep the liveness-summary mode; the runbook\'s outcome-record subsection and the workflow-half spec both name it (issue #1281)',
  );
  assert.match(
    script,
    /SCHEDULED_LIVENESS_SUMMARY:/,
    'the mode must keep emitting the SCHEDULED_LIVENESS_SUMMARY record (the grep-able outcome contract, the patrol-summary shape)',
  );
});

test('the landed workflow-half reference stays present and invokes the tested mode', () => {
  const section = livenessRecordSection();
  assert.ok(section, 'the outcome-record subsection must exist');
  const yaml = [...section.matchAll(/```yaml\n([\s\S]*?)```/g)];
  const spec = yaml.map((m) => m[1]).find((body) =>
    body.includes('Write liveness outcome record'),
  );
  assert.ok(
    spec,
    'the outcome-record subsection must carry the landed workflow-half step reference in a yaml block (issue #1281\'s finding text promises the spec lives here; it now documents the step that landed)',
  );
  assert.match(
    spec,
    /run: scripts\/startup_failure_patrol\.sh liveness-summary/,
    'the spec\'s run line must invoke the tested liveness-summary mode, not inline logic',
  );
  assert.match(
    spec,
    /if: always\(\)/,
    'the spec\'s step must be if: always() so the record appears on every exit path (the patrol job\'s own outcome-record step\'s contract)',
  );
  assert.match(
    spec,
    /steps\.liveness\.outcome == 'success'/,
    'LIVENESS_STATUS must key on the check step\'s outcome, not its late_count: keying on the count alone is exactly how a failed query reads as a clean window',
  );
  assert.match(
    spec,
    /LATE_COUNT: \$\{\{ steps\.liveness\.outputs\.late_count \|\| 'unknown' \}\}/,
    'LATE_COUNT must fall back to the literal unknown so a dead query can never be read as a clean zero',
  );
});

test('the wired record step and the runbook cannot disagree', () => {
  // The workflow invokes liveness-summary (issue #1281's workflow half
  // landed), so the runbook must document the record as landed and the
  // not-yet-wired caveat must not come back. This is the inverse of the
  // both-directions pin that held the unwired state: it still fails on
  // the unwired workflow with the caveat already removed AND on the
  // wired workflow with the caveat still present.
  const wired = /liveness-summary/.test(workflow);
  const caveatPresent = /not yet wired/.test(
    livenessRecordSection() ?? '',
  );
  if (wired) {
    assert.ok(
      !caveatPresent,
      'startup-failure-patrol.yml invokes liveness-summary but the runbook\'s outcome-record subsection still says "not yet wired": flip the subsection (heading, caveat, spec block) to the wired state in the same change that lands the step (issue #1281)',
    );
  } else {
    assert.ok(
      caveatPresent,
      'startup-failure-patrol.yml no longer invokes liveness-summary: issue #1281\'s record step has regressed; restore the Write liveness outcome record step and flip the runbook subsection back to the not-yet-wired state together',
    );
  }
});
