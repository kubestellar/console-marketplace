// Guards the wiring-state half of the stuck-queued detector (issue #1308):
// the stuck-queued-count mode (the run-that-never-starts class, the port of
// homebrew-tap PR #973 and kubestellar-mcp PR #1552) has landed in
// scripts/startup_failure_patrol.sh with its ten-case regression section,
// but no workflow invokes it. Until the alarm step lands in
// startup-failure-patrol.yml, the runbook's manual command is the only
// detector for the class, and that state must stay DOCUMENTED: a reader who
// finds the stuck-queued section must see the caveat, not assume a nightly
// alarm exists. These pins hold both halves of that state together, the
// same both-directions shape the funnel wiring pins (issue #1287) and the
// liveness record pins (issue #1281) use: while the step is absent, the
// caveat must stay; when the step lands, these same pins fail until the
// caveat drops in the same change, so the remainder can never silently
// disappear again - the shape that lost the mcp sibling's first two
// trackers (#1551, #1557, both closed by a closing keyword while the
// workflow half stayed unlanded).
//
// The pin set covers every doc surface that states the class's
// coverage: the runbook section, runbooks/SLO.md's row 20 and status
// note, and the root README's runbooks table. Each went stale on its
// own in this repository's history (the funnel and liveness landings
// each needed a follow-up to a surface the first PR missed), so all
// three carry the same both-directions key: while no executed workflow
// line invokes the mode, every surface must say so; the wiring PR
// flips all of them in the same change.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/detector-classes.md', import.meta.url),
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
const slo = readFileSync(
  new URL('../runbooks/SLO.md', import.meta.url),
  'utf8',
);
const readme = readFileSync(
  new URL('../README.md', import.meta.url),
  'utf8',
);

// The stuck-queued section of the scheduled-scan runbook: everything
// below is pinned within one section so a heading rename fails loudly
// here first.
const stuckSection = () =>
  runbook.split(
    '## A run that starts but never leaves `queued` (stuck-queued class)',
    2,
  )[1]?.split('\n## ', 1)[0];

// A non-comment executed invocation of the mode in the workflow: a
// comment mentioning the mode does not wire it (the family's standard
// keying, from the funnel and liveness pins).
const wiredInWorkflow = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('stuck-queued-count'));

// ── The tested half stays shipped and documented ──

test('the runbook documents the stuck-queued class with its guard mode', () => {
  const section = stuckSection();
  assert.ok(
    section,
    'the runbook must keep a stuck-queued section (heading "A run that starts but never leaves `queued` (stuck-queued class)"): without it the class the siblings recorded (35 console, 27 docs, 1 mcp zombies, all found by hand) has no documented detection path',
  );
  assert.match(
    section,
    /stuck-queued-count/,
    'the stuck-queued section must name the stuck-queued-count mode as the guard holding the class\'s count (issue #1308\'s script half)',
  );
  // The liveness-leg blind spot is the load-bearing "why" of this
  // section (a zombie updates the newest-run age), so pin it: dropping
  // it makes the section read as a duplicate of the never-started class.
  assert.match(
    section.replace(/\s+/g, ' '),
    /updates that timestamp/,
    'the section must keep the liveness-leg blind-spot proof: a zombie `queued` run updates the newest run\'s created_at, so check-liveness reads a stuck workflow as alive (the console runbook\'s own naming of this trap)',
  );
});

test('the patrol script ships the stuck-queued-count mode the runbook names', () => {
  assert.match(
    script,
    /stuck-queued-count\)/,
    'the patrol script must keep the stuck-queued-count mode; the runbook\'s stuck-queued section and the #1308 spec both name it',
  );
  // The dead-query-reds-the-detector polarity is the mode's load-bearing
  // exit arm (a dead query must never read as a clean queue); pin the
  // unparsable arm the regression suite exercises so it cannot be
  // dropped while the mode survives.
  assert.match(
    script,
    /stuck-queued-count: unparsable total_count/,
    'the mode must keep its fatal unparsable-total arm: a corrupt response reading as a clean queue is the failure shape the section\'s exit-status note documents',
  );
});

test('the stuck-queued section carries the manual fallback command', () => {
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.match(
    section,
    /startup_failure_patrol\.sh stuck-queued-count/,
    'the Detecting-it-manually block must invoke the patrol script\'s stuck-queued-count mode: until the wiring lands (issue #1308) this command is the class\'s only detector',
  );
});

// ── The wiring state stays honest (the both-directions core) ──

test('the unwired state stays documented: the caveat names what is missing', () => {
  // While no executed workflow line invokes the mode, the section must
  // carry the not-yet-invoked caveat anchored to this entry's own
  // subject. Anchoring matters both ways: the runbook carries several
  // near-identical "not yet invoked/wired" clauses whose own steps stay
  // genuinely unwired, so an un-anchored assertNotRegex would fail a
  // sibling entry's correct pending clause on the day this entry flips
  // (the #1263/#892 anchored-pin lesson).
  if (wiredInWorkflow()) {
    return;
  }
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /The mode is not yet invoked by any workflow/,
    'while startup-failure-patrol.yml invokes no stuck-queued-count, the section must say so: a reader who assumes a nightly alarm exists skips the manual check, and the mcp sibling lost two trackers to exactly that assumption (#1551, #1557)',
  );
});

test('the wiring state cannot lie in the other direction either: no unwired caveat once the step lands', () => {
  // The inverse arm: if startup-failure-patrol.yml gains a step that
  // runs stuck-queued-count, the caveat sentence must drop in the same
  // change (the #1281/#1287 flip shape). While the step is absent this
  // assertion is vacuous; it exists so the landing PR cannot add the
  // step and leave the "not yet invoked" claim behind.
  if (!wiredInWorkflow()) {
    return;
  }
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.doesNotMatch(
    section.replace(/\s+/g, ' '),
    /The mode is not yet invoked by any workflow/,
    'startup-failure-patrol.yml now runs stuck-queued-count, so the stuck-queued section must drop the not-yet-invoked caveat and describe the landed alarm step in the same change (the #1281 flip shape; issue #1308)',
  );
});

test('the wiring key ignores comment-only mentions of the mode', () => {
  // The family's standard keying: a comment line naming the mode is
  // documentation, not wiring. This pin holds the key itself, so a
  // future refactor of wiredInWorkflow cannot quietly start counting
  // comments as wiring and vacuously flip both direction pins.
  const commentedOnly = workflow
    .split('\n')
    .some((line) => line.trim().startsWith('#') && line.includes('stuck-queued-count'));
  if (commentedOnly && !wiredInWorkflow()) {
    // A comment-only mention must leave the unwired state intact: this
    // is exactly the state the key must distinguish from a wired one.
    const section = stuckSection();
    assert.match(
      section.replace(/\s+/g, ' '),
      /The mode is not yet invoked by any workflow/,
      'a comment-only workflow mention does not wire the mode: the unwired caveat must stay until an executed line invokes stuck-queued-count',
    );
  }
});

// ── The SLO table and the README index carry the same wiring state ──
// The runbook section is the primary record, but two other doc surfaces
// state the class's coverage: runbooks/SLO.md's row 20 and the root
// README's runbooks table. Each was the place a reader landed first in
// the funnel (#1287) and liveness (#1169) landings, and each went stale
// on its own in this repository's history, so both get the same
// both-directions pin the runbook paragraph holds: while the workflow
// does not invoke the mode, both must say so; the PR that lands the
// alarm step flips both in the same change (with the runbook pins
// above), so no surface can claim live coverage that does not exist or
// hide live coverage that does.

test('SLO 20 tracks the class with the unwired state spelled out', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 20 |'));
  assert.ok(
    row,
    'the SLO table must have a row 20 for the stuck-queued class: the run-that-never-starts count is a detection target with its own SLO, the same shape rows 18 (liveness) and 12 (burst) hold for their classes',
  );
  assert.match(
    row,
    /stuck-queued-count/,
    'SLO 20 must name the stuck-queued-count mode as the tested half',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      row,
      /not yet wired/,
      'startup-failure-patrol.yml now invokes stuck-queued-count but SLO 20 still says the workflow half is not yet wired; flip the row to the wired state in the wiring PR (issue #1308)',
    );
  } else {
    assert.match(
      row,
      /not yet wired/,
      'SLO 20 must state that the workflow half is not yet wired while no executed line of startup-failure-patrol.yml invokes stuck-queued-count: the row would otherwise document live coverage that does not exist',
    );
  }
});

test('the SLO 20 status note matches the wiring state', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 20**', 2)[1];
  assert.ok(
    note,
    'the SLO Status Notes must carry a SLO 20 bullet: the row alone does not record where the workflow remainder lives or why it is unwired',
  );
  const noteBody = note.split('- **SLO')[0];
  assert.match(
    noteBody,
    /stuck-queued-count/,
    'the SLO 20 note must name the stuck-queued-count mode',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      noteBody.replace(/\s+/g, ' '),
      /cannot push/,
      'startup-failure-patrol.yml now invokes stuck-queued-count but the SLO 20 note still explains the wiring as unpublishable; rewrite the note for the wired state in the wiring PR (issue #1308)',
    );
  } else {
    assert.match(
      noteBody.replace(/\s+/g, ' '),
      /cannot push/,
      'the SLO 20 note must keep explaining why the workflow half is unwired (the landing lane\'s token cannot push workflow files) while the alarm step is absent, so a reader knows where the remainder lives',
    );
  }
});

test('the README runbooks table indexes the stuck-queued row with its unwired state', () => {
  const row = readme
    .split('\n')
    .find((line) => line.includes('stuck `queued`'));
  assert.ok(
    row,
    'the README runbooks table must have a row for the stuck-queued class (a run created but never starting), pointing at the detector-classes section: the README table is the first place a triager lands',
  );
  assert.match(
    row,
    /detector-classes\.md#a-run-that-starts-but-never-leaves-queued-stuck-queued-class/,
    'the README row must deep-link the stuck-queued section anchor',
  );
  assert.match(
    row,
    /stuck-queued-count/,
    'the README row must name the stuck-queued-count manual fallback',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      row,
      /not yet wired/,
      'startup-failure-patrol.yml now invokes stuck-queued-count but the README row still says the alarm step is not yet wired; flip the row in the wiring PR (issue #1308)',
    );
  } else {
    assert.match(
      row,
      /not yet wired/,
      'the README row must keep stating the alarm step is not yet wired while no executed line of startup-failure-patrol.yml invokes stuck-queued-count',
    );
  }
});

// ── The outcome record carries the stuck window (issue #1317) ──
// One patrol run measures TWO windows - the burst window (list-runs) and
// the run-that-never-starts window (the "Check for stuck queued runs"
// step this suite pins above) - and the patrol job's
// STARTUP_FAILURE_PATROL_SUMMARY record must carry both, or a detected
// stuck window reads as a passing patrol in the one grep-able line a log
// pipeline or incident timeline can find (the console sibling's #25736
// finding, closed by #25737; the same class landed here with the #1313
// wiring). The record half (the mode's stuck legs) is script-side and
// landed; the env bindings that feed it are workflow-side, so this
// constant records the wiring state the same way the suite's other
// both-directions pins do: while the summary step binds no STUCK_ env,
// the constant is false and the pins below hold the record-half state
// only; the wiring PR (the exact env lines specced on #1317) flips it
// to true in the same change it lands the bindings, and the
// bindings-present pin then fails if either half ever drifts alone
// (the #25697 convention the console sibling used for its own flip).
const SUMMARY_STEP_BINDS_STUCK_LEGS = false;

const runbookIncidentClass = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/incident-class.md', import.meta.url),
  'utf8',
);

const patrolJobSummaryStep = () =>
  workflow
    .split('- name: Write patrol outcome record', 2)[1]
    ?.split('\n      - name: ', 1)[0] ?? '';

test('the patrol-summary mode ships the stuck legs the record documents', () => {
  // The record half (issue #1317's script half): the mode must emit the
  // stuck_status/stuck_run_count keys, default them to the literal
  // unknown when unbound (never clean/0), and exit 1 on a stuck
  // query_error. The shell regression suite (the patrol-summary section
  // of scripts/test_startup_failure_patrol.sh) holds the full contract;
  // these pins hold only that the legs exist in the mode the runbook
  // paragraph now describes, so the doc cannot claim legs the record
  // does not carry.
  assert.match(
    script,
    /stuck_status/,
    'the patrol-summary mode must carry the stuck_status leg (issue #1317): the runbook\'s outcome-record paragraph describes a two-window record',
  );
  assert.match(
    script,
    /STUCK_RUN_COUNT:-unknown/,
    'the stuck_run_count leg must default to the literal unknown, never 0: an absent measurement cannot read as a clean stuck window (the same polarity rule RUN_COUNT\'s unknown carries)',
  );
});

test('the runbook\'s outcome-record paragraph describes the two-window record', () => {
  // The incident-class page's "The patrol run leaves a record" paragraph
  // is the how-to-read surface for the record; it must say the record
  // carries both windows and name the stuck legs' vocabulary, or a
  // responder grepping a run log cannot interpret a stuck_status value.
  const paragraph = runbookIncidentClass
    .split('**The patrol run leaves a record.**', 2)[1]
    ?.split('\n\n**', 1)[0] ?? '';
  assert.match(
    paragraph.replace(/\s+/g, ' '),
    /carries both windows/,
    'the outcome-record paragraph must say the record carries both windows (issue #1317): a one-window description is the doc half of the gap the stuck legs close',
  );
  assert.match(
    paragraph.replace(/\s+/g, ' '),
    /stuck_status/,
    'the paragraph must name the stuck_status leg so a reader grepping a run log knows the vocabulary',
  );
  assert.match(
    paragraph.replace(/\s+/g, ' '),
    /never a clean window/,
    'the paragraph must keep the absent-measurement rule: an unknown stuck leg is never a clean window, the polarity a log pipeline depends on',
  );
});

test('the stuck-queued section records the two-window record alongside its wiring paragraph', () => {
  // The detector-classes page's stuck-queued section is the class's own
  // record; the outcome-record sentence names where the stuck window's
  // measurement goes (the patrol summary record), so a reader of the
  // section knows the measurement does not die in the step log.
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /outcome record carries this window too/,
    'the stuck-queued section must record that the patrol outcome record carries this window (issue #1317), the same both-directions shape the workflow-half paragraph carries',
  );
});

test('SLO 20\'s status note names the two-window record', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 20**', 2)[1];
  assert.ok(
    note,
    'the SLO Status Notes must keep the SLO 20 bullet the record clause rides',
  );
  const noteBody = note.split('- **SLO')[0];
  assert.match(
    noteBody.replace(/\s+/g, ' '),
    /STARTUP_FAILURE_PATROL_SUMMARY.*carries this window alongside the burst window/,
    'the SLO 20 note must record that the patrol summary carries the stuck window alongside the burst window (issue #1317)',
  );
});

test('the summary step binds the stuck legs when the wiring lands (the #25697 flip shape)', () => {
  // The both-directions core of the workflow half: while
  // SUMMARY_STEP_BINDS_STUCK_LEGS is false, the summary step must NOT
  // bind the stuck env (a binding over an unflipped constant is a
  // half-landed state the flip must land as one unit); once the wiring
  // PR flips the constant to true, the same pin demands both bindings
  // plus the stuck step's outputs write, so neither half can drift
  // alone. The exact replacement lines are specced on the issue.
  const step = patrolJobSummaryStep();
  const bindsStatus = /STUCK_STATUS:\s*\$\{\{ steps\.stuck\.outputs\.status \|\| 'unknown' \}\}/.test(step);
  const bindsCount = /STUCK_RUN_COUNT:\s*\$\{\{ steps\.stuck\.outputs\.count \|\| 'unknown' \}\}/.test(step);
  if (SUMMARY_STEP_BINDS_STUCK_LEGS) {
    assert.ok(
      bindsStatus,
      'SUMMARY_STEP_BINDS_STUCK_LEGS is true but the summary step does not bind STUCK_STATUS from the stuck step\'s outputs; land the binding or flip the constant back, together (issue #1317)',
    );
    assert.ok(
      bindsCount,
      'SUMMARY_STEP_BINDS_STUCK_LEGS is true but the summary step does not bind STUCK_RUN_COUNT from the stuck step\'s outputs; land the binding or flip the constant back, together (issue #1317)',
    );
    assert.match(
      workflow,
      /id: stuck/,
      'SUMMARY_STEP_BINDS_STUCK_LEGS is true but the stuck step has no id: stuck, so the bindings cannot read its outputs (issue #1317)',
    );
    assert.match(
      workflow.split('Check for stuck queued runs', 2)[1]?.split('\n      - name: ', 1)[0] ?? '',
      />> "\$GITHUB_OUTPUT"/,
      'SUMMARY_STEP_BINDS_STUCK_LEGS is true but the stuck step does not write its outputs to $GITHUB_OUTPUT before its alarm branch (issue #1317)',
    );
  } else {
    assert.ok(
      !bindsStatus && !bindsCount,
      'startup-failure-patrol.yml\'s summary step binds STUCK_STATUS/STUCK_RUN_COUNT but SUMMARY_STEP_BINDS_STUCK_LEGS is false: flip the constant to true in the same change (the #25697 convention; issue #1317)',
    );
  }
});
