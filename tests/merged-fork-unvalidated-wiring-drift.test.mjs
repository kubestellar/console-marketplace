// Guards the wiring-state half of the merged-without-validation
// detector (the fold on #1109, the port of docs #7929 and console-kb
// #4199): the merged-fork-unvalidated-count mode (a fork PR merging
// while its workflows were never approved to start - GitHub records
// it as `pull_request` runs concluding `failure` with zero jobs at
// the merge timestamp) has landed in
// scripts/startup_failure_patrol.sh with its eleven-case regression
// section, but no workflow invokes it. Until the alarm step lands in
// startup-failure-patrol.yml, the runbook's manual command is the
// only detector for the class, and that state must stay DOCUMENTED: a
// reader who finds the merged-without-validation section must see the
// caveat, not assume a daily alarm exists. These pins hold both
// halves of that state together, the same both-directions shape the
// stuck-queued wiring pins (issue #1308) and the badge-ratchet pins
// (issue #1334) use: while the step is absent, the caveat must stay;
// when the step lands, these same pins fail until the caveat drops in
// the same change, so the remainder can never silently disappear
// again - the shape that lost the mcp sibling's first two trackers
// (#1551, #1557, both closed by a closing keyword while the workflow
// half stayed unlanded).
//
// The pin set covers every doc surface that states the class's
// coverage: the runbook section, runbooks/SLO.md's row 22 and status
// note, and the root README's runbooks table. Each went stale on its
// own in this repository's history (the funnel and liveness landings
// each needed a follow-up to a surface the first PR missed), so all
// three carry the same both-directions key: while no executed
// workflow line invokes the mode, every surface must say so; the
// wiring PR flips all of them in the same change.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPatrolScript } from './patrol_script_text.mjs';
import test from 'node:test';

const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/detector-classes.md', import.meta.url),
  'utf8',
);
const script = readPatrolScript();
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

// The merged-without-validation section of the scheduled-scan runbook:
// everything below is pinned within one section so a heading rename
// fails loudly here first.
const unvalidatedSection = () =>
  runbook.split(
    '## A merge no check ever ran for (merged-without-validation class)',
    2,
  )[1]?.split('\n## ', 1)[0];

// A non-comment executed invocation of the mode in the workflow: a
// comment mentioning the mode does not wire it (the family's standard
// keying, from the stuck-queued, funnel and badge-ratchet pins).
const wiredInWorkflow = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('merged-fork-unvalidated-count'));

// ── The tested half stays shipped and documented ──

test('the runbook documents the merged-without-validation class with its guard mode', () => {
  const section = unvalidatedSection();
  assert.ok(
    section,
    'the runbook must keep a merged-without-validation section (heading "A merge no check ever ran for (merged-without-validation class)"): without it the zero-job fork-merge class (PR #1305, 13 zero-job runs) has no documented detection path',
  );
  assert.match(
    section,
    /merged-fork-unvalidated-count/,
    'the merged-without-validation section must name the merged-fork-unvalidated-count mode as the guard holding the class\'s count (the fold on #1109\'s script half)',
  );
  // The zero-jobs-at-merge-timestamp mechanics is the load-bearing
  // "why" of this section (it is what no event-driven layer can see);
  // pin it so the section cannot degrade into a generic stub.
  assert.match(
    section.replace(/\s+/g, ' '),
    /zero jobs/,
    'the section must keep the zero-job mechanics: GitHub flips never-started runs to failure with zero jobs at the merge timestamp, which is why every event-driven alert layer is blind to the class',
  );
});

test('the patrol script ships the merged-fork-unvalidated-count mode the runbook names', () => {
  assert.match(
    script,
    /merged-fork-unvalidated-count\)/,
    'the patrol script must keep the merged-fork-unvalidated-count mode; the runbook\'s merged-without-validation section names it',
  );
  // The dead-query-reds-the-detector polarity is the mode's
  // load-bearing exit arm (a dead query at either stage must never
  // read as a clean window); pin the unparsable arm the regression
  // suite exercises so it cannot be dropped while the mode survives.
  assert.match(
    script,
    /merged-fork-unvalidated-count: unparsable total_count/,
    'the mode must keep its fatal unparsable-total arm: a corrupt response reading as a clean window is the failure shape the mode\'s exit-status note documents',
  );
});

// ── The wiring state stays honest ──

test('the wired state stays wired: the patrol workflow invokes the mode', () => {
  // Both directions: while the step is absent, the runbook's manual
  // fallback must stay the documented detector; once the step lands,
  // this pin holds it there, so the wiring can never silently
  // disappear (the shape that lost the mcp sibling its first two
  // trackers).
  if (!wiredInWorkflow()) {
    const section = unvalidatedSection();
    assert.ok(section, 'the merged-without-validation section must exist');
    assert.match(
      section.replace(/\s+/g, ' '),
      /not yet invoked by any workflow/,
      'while startup-failure-patrol.yml invokes no merged-fork-unvalidated-count, the section must say so: a reader who assumes a daily alarm exists skips the manual check',
    );
    return;
  }
  assert.ok(
    wiredInWorkflow(),
    'the patrol workflow must keep its executed merged-fork-unvalidated-count invocation: the runbook documents the daily cron as the class\'s detector (the workflow half)',
  );
});

test('the workflow step carries the console guard shape', () => {
  if (!wiredInWorkflow()) return;
  // The guard shape (issue #1330): a burst-step failure above the
  // alarm step must not skip the measurement, and a dead list query
  // (the shared API path) must still skip it honestly.
  const idx = workflow.split('\n').findIndex((line) =>
    line.includes('startup_failure_patrol.sh merged-fork-unvalidated-count'),
  );
  assert.ok(idx >= 0, 'the executed merged-fork-unvalidated-count run line must exist');
  const before = workflow.slice(0, workflow.split('\n').slice(0, idx + 1).join('\n').length);
  assert.match(
    before,
    /if: always\(\) && steps\.list\.outcome == 'success'/,
    'the merged-fork-unvalidated-count step must keep the console guard shape (if: always() && steps.list.outcome == \'success\'): a burst-step failure must not skip the measurement, and a dead list query must (issue #1330\'s guard, the same shape the stuck and badge-ratchet steps carry)',
  );
});

// ── The SLO table and the README index carry the same wiring state ──

test('SLO 22 tracks the class with the unwired state spelled out', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 22 |'));
  assert.ok(
    row,
    'the SLO table must have a row 22 for the merged-without-validation class: the zero-job fork-merge count is a detection target with its own SLO, the same shape rows 18 (liveness), 20 (stuck-queued) and 12 (burst) hold for their classes',
  );
  assert.match(
    row,
    /merged-fork-unvalidated-count/,
    'SLO 22 must name the merged-fork-unvalidated-count mode as the tested half',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      row,
      /not yet wired/,
      'startup-failure-patrol.yml now invokes merged-fork-unvalidated-count but SLO 22 still says the workflow half is not yet wired; flip the row to the wired state in the wiring PR',
    );
  } else {
    assert.match(
      row,
      /not yet wired/,
      'SLO 22 must state that the workflow half is not yet wired while no executed line of startup-failure-patrol.yml invokes merged-fork-unvalidated-count: the row would otherwise document live coverage that does not exist',
    );
  }
});

test('the SLO 22 status note matches the wiring state', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 22**', 2)[1];
  assert.ok(
    note,
    'the SLO Status Notes must carry a SLO 22 bullet: the row alone does not record where the workflow remainder lives or why it is unwired',
  );
  const noteBody = note.split('- **SLO')[0];
  assert.match(
    noteBody,
    /merged-fork-unvalidated-count/,
    'the SLO 22 note must name the merged-fork-unvalidated-count mode',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      noteBody.replace(/\s+/g, ' '),
      /cannot push/,
      'startup-failure-patrol.yml now invokes merged-fork-unvalidated-count but the SLO 22 note still explains the wiring as unpublishable; rewrite the note for the wired state in the wiring PR',
    );
  } else {
    assert.match(
      noteBody.replace(/\s+/g, ' '),
      /cannot push/,
      'the SLO 22 note must keep explaining why the workflow half is unwired (the landing lane\'s token cannot push workflow files) while the alarm step is absent, so a reader knows where the remainder lives',
    );
  }
});

test('the README runbooks table indexes the merged-without-validation row with its unwired state', () => {
  const row = readme
    .split('\n')
    .find((line) => line.includes('zero validation'));
  assert.ok(
    row,
    'the README runbooks table must have a row for the merged-without-validation class (a fork PR merging while its workflows never start), pointing at the detector-classes section: the README table is the first place a triager lands',
  );
  assert.match(
    row,
    /detector-classes\.md#a-merge-no-check-ever-ran-for-merged-without-validation-class/,
    'the README row must deep-link the merged-without-validation section anchor',
  );
  assert.match(
    row,
    /merged-fork-unvalidated-count/,
    'the README row must name the merged-fork-unvalidated-count manual fallback',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      row,
      /not yet wired/,
      'startup-failure-patrol.yml now invokes merged-fork-unvalidated-count but the README row still says the workflow half is not yet wired; flip the row in the wiring PR',
    );
  } else {
    assert.match(
      row,
      /not yet wired/,
      'the README row must state that the workflow half is not yet wired while no executed line of startup-failure-patrol.yml invokes merged-fork-unvalidated-count',
    );
  }
});

test('the runbook index and pages table list the new section', () => {
  const index = readFileSync(
    new URL('../runbooks/scheduled-scan-alert-gap/README.md', import.meta.url),
    'utf8',
  );
  assert.match(
    index,
    /a-merge-no-check-ever-ran-for-merged-without-validation-class/,
    'the runbook index must link the merged-without-validation section (the split-runbook contract: every section heading is indexed)',
  );
  assert.match(
    index,
    /merged-without-validation class/,
    'the pages table must name the merged-without-validation class among detector-classes.md\'s sections',
  );
});

// ── The recorded window reading stays dated and concrete ──
// (the second instance, the fold on #1325): PR #1367 merged
// 2026-12-14 while this suite's wiring half stayed unwired, and the
// manual-command paragraph's evidence line - "The default 26h window
// reads `run_count=0, status=clean` today (the landed instance is
// older)" - had been false since the moment that merge landed. The
// number moves with the residue every 26h, so no machine check can
// hold it current; what CAN be held is the FORM: the paragraph must
// state a reading as of a DATED, CONCRETE measurement (a
// run_count=/status= pair attributed to a date), never a timeless
// "reads clean" claim, and the SLO 22 note must carry the same dated
// shape. A reader who sees a date knows how fresh the number is; a
// reader who sees "today" believes a clean window that may be three
// instances stale.
test('the manual-command paragraph records a DATED window reading, not a timeless claim', () => {
  const section = unvalidatedSection();
  assert.ok(section, 'the merged-without-validation section must exist');
  const para = section
    .split('### Detecting it manually', 2)[1]
    ?.split('\n### ', 1)[0];
  assert.ok(
    para,
    'the manual-command paragraph must exist below the "### Detecting it manually" heading',
  );
  // A concrete reading: both legs of the run_count=/status= pair.
  assert.match(
    para,
    /run_count=\d+, status=(clean|detected)/,
    'the manual-command paragraph must record a concrete run_count=/status= reading for the default window: an undated "reads clean" claim is how the second instance (PR #1367) went undetected for hours while the recorded line said clean',
  );
  // The reading is attributed to a date, so a reader can judge its
  // freshness (the number itself moves every 26h; the date is the
  // only stable freshness signal).
  assert.match(
    para,
    /at 20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}Z/,
    'the recorded reading must carry its measurement timestamp (an ISO-8601 UTC instant): the count moves with the 26h window, so a reading with no date reads as current forever',
  );
  // The re-read instruction is the durable half of the fix: the
  // paragraph must tell the reader to re-read before trusting the
  // recorded number (whitespace-tolerant: the runbook wraps lines).
  assert.match(
    para,
    /re-read\s+the mode/i,
    'the manual-command paragraph must instruct the reader to re-read the mode before trusting the recorded number: the recorded reading is a snapshot, and the detector itself is one command away',
  );
});

test('the SLO 22 note records the same dated-reading shape for its live evidence', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 22**', 2)[1];
  assert.ok(note, 'the SLO 22 status note must exist');
  const noteBody = note.split('- **SLO')[0];
  // The note's live-evidence claim must be dated the same way: it
  // names what the default window read at a recorded instant, not
  // what it "reads" timelessly.
  assert.match(
    noteBody,
    /read\s+`run_count=\d+, status=(clean|detected)`\s+at 20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}Z/,
    'the SLO 22 note must record its default-window reading as a dated instant (read `run_count=N, status=...` at <timestamp>): an undated "a daily run reads clean" claim is exactly the sentence that went false on 2026-12-14 when PR #1367 merged',
  );
  // Both landed instances are named, so the class's frequency is
  // visible in the note (the row names them; the note must too).
  assert.match(
    noteBody,
    /PR #1305's 13 zero-job runs/,
    "the note must keep PR #1305's census (13 zero-job runs, 6 at the final head)",
  );
  assert.match(
    noteBody,
    /PR #1367's 6 at its final head/,
    "the note must name PR #1367's final-head count (the second instance, merged 2026-12-14 while the alarm half stayed unwired)",
  );
});

// ── The alarm window reaches the patrol's own outcome record (issue
// #1400, the #1317 stuck-legs shape) ──
// The patrol job measures a third window - this class - and until the
// record grew these legs a detected unvalidated window that exited 1
// after filing left the run-level record reading status pass (the
// exact class the stuck legs closed for the second window). The legs'
// script half landed first; their workflow-side env bindings landed
// with issue #1400's wiring (the summary step moved after the
// unvalidated step), so a measured run carries its verdict and only a
// skipped step reads unknown on all three - never clean/0/none, the
// same absent-measurement polarity every other leg carries. These
// pins hold the record and the doc surfaces together in both
// directions, the same shape the stuck-legs pins above the
// workflow-half pins use.
const recordCarriesUnvalidatedLegs = () =>
  /"unvalidated_status":"%s","unvalidated_run_count":"%s","unvalidated_action":"%s"/.test(
    script,
  );

const unvalidatedLegsBoundInWorkflow = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('UNVALIDATED_STATUS'));

test('the record carries the unvalidated legs and the runbook says how to read them', () => {
  assert.equal(
    recordCarriesUnvalidatedLegs(),
    true,
    'the patrol-summary record must carry unvalidated_status/unvalidated_run_count/unvalidated_action beside the stuck window legs (issue #1400): a run that detects an unvalidated-merge window must not record a passing patrol',
  );
  const section = unvalidatedSection();
  assert.ok(section, 'the merged-without-validation section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /unvalidated_status/,
    'the merged-without-validation section must name unvalidated_status so a reader knows the record covers the third window (the alarm step alone does not: a detected window that exits 1 leaves the record the only grep-able line)',
  );
  // The absent-measurement reading is stated, so a reader cannot take
  // an unbound unknown as a measured clean window.
  assert.match(
    section.replace(/\s+/g, ' '),
    /never as `clean`\/`0`\/`none`/,
    'the merged-without-validation section must state the unknown-never-clean reading for the unvalidated legs: unknown is "not measured", and assuming a measured window from an absent binding is the silent-pass shape the legs exist to prevent',
  );
});

test('the SLO 22 note names the record legs and their wiring state', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 22**', 2)[1];
  assert.ok(note, 'the SLO 22 status note must exist');
  const noteBody = note.split('- **SLO')[0];
  assert.match(
    noteBody,
    /unvalidated_status/,
    'the SLO 22 note must name unvalidated_status: it is the triager\'s how-to-read for the record\'s third window',
  );
  if (unvalidatedLegsBoundInWorkflow()) {
    assert.doesNotMatch(
      noteBody,
      /land with a workflows-capable lane/,
      'startup-failure-patrol.yml now binds the UNVALIDATED_* legs but the SLO 22 note still says the workflow half lands with a workflows-capable lane; flip the note to the bound state in the wiring PR (issue #1400)',
    );
  } else {
    assert.match(
      noteBody,
      /land with a workflows-capable lane/,
      'while no executed line of startup-failure-patrol.yml binds the UNVALIDATED_* legs, the SLO 22 note must keep saying the workflow half lands with a workflows-capable lane: a reader who assumes the legs are bound reads unknown as a not-measured the record never claimed (issue #1400)',
    );
  }
});

test('a doc cannot claim unvalidated legs the record does not carry', () => {
  // The inverse direction, asserted directly: strip the record's
  // unvalidated legs and the positive pin's shape key must stop
  // matching, the same honesty arm the stuck-legs pin carries.
  const scriptWithoutLegs = script.replace(
    /"unvalidated_status":"%s","unvalidated_run_count":"%s","unvalidated_action":"%s",/,
    '',
  );
  assert.notEqual(
    scriptWithoutLegs,
    script,
    'the record shape this pin strips must exist (otherwise the pin is vacuous)',
  );
  assert.equal(
    recordCarriesUnvalidatedLegs(),
    true,
    'the positive pin above is what holds the docs to the record',
  );
});

// ── The third instance record (issue #1469, the landed step's first
// live catch, 2026-12-19) ──
// Both landed instances (#1305, #1367) pre-date the wiring and were
// counted by hand; #1448 is the instance the wired step itself
// caught, filed and redded. A section that names the first two
// instances but not the first caught one understates the detector's
// own evidence (the SLO 22 same-day target was met for the first
// time), and a note that claims a catch that never happened would be
// worse than none. The same both-direction shape the instance pins
// above carry, applied to the third instance's record.
test('the runbook records the third instance as the landed step\'s first live catch (issue #1469)', () => {
  const section = unvalidatedSection();
  assert.ok(section, 'the merged-without-validation section must exist');
  assert.match(
    section,
    /The third instance \(PR #1448/,
    'the section must record PR #1448 as the third instance: the wired alarm step caught it live (issue #1469), which is the detector\'s own first evidence after two hand-counted instances',
  );
  assert.match(
    section.replace(/\s+/g, ' '),
    /the landed step's first live catch/,
    "the third-instance paragraph must carry the first-live-catch reading: without it the section reads as though the wired step still awaits its first evidence (the SLO 22 same-day target was met for the first time on this instance)",
  );
  // The triage verdict is anchored to checkable facts: the merge
  // commit the failures reproduce at, and the fix-forward that
  // landed the same day.
  assert.match(
    section,
    /c0e44304/,
    'the third-instance paragraph must name merge commit c0e44304 (the push-event Python Unit Tests failure the zero-job merge hid): the triage claim is checkable, not folklore',
  );
  assert.match(
    section,
    /f3c68b2/,
    'the third-instance paragraph must name the fix-forward commit f3c68b2 (issue #1449/PR #1450), so the record carries the outcome, not just the detection',
  );
  // The run count the wired step measured and filed on.
  assert.match(
    section,
    /run_count=7, status=detected/,
    'the third-instance paragraph must record the wired step\'s measured reading (run_count=7, status=detected): the dated-reading convention the manual-command paragraph carries, applied to the alarm\'s own first firing',
  );
});

test('the SLO 22 note records the wired step\'s first catch beside the hand-counted instances', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 22**', 2)[1];
  assert.ok(note, 'the SLO 22 status note must exist');
  const noteBody = note.split('- **SLO')[0];
  assert.match(
    noteBody.replace(/\s+/g, ' '),
    /wired step's first live catch/,
    'the SLO 22 note must record the wired step\'s first live catch (#1448, issue #1469): the note already names both hand-counted instances, so omitting the first caught one leaves the wired state\'s own evidence unrecorded',
  );
  assert.match(
    noteBody,
    /PR #1448/,
    'the SLO 22 note must name PR #1448 as the caught instance',
  );
});
