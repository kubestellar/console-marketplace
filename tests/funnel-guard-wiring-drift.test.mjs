// Guards the wiring-state half of the Contribute-funnel guard (issue #1287,
// the re-filed wiring half of #1202): the check-issue-urls mode (the
// closed-tracker funnel class's guard, twice hand-fixed #1121/#1194) has
// landed in scripts/startup_failure_patrol.sh with its regression section,
// but no workflow invokes it - issue #1202 closed on the script + test
// halves alone (PR #1209's closing keyword) and the wiring half had no
// tracker until #1287. Until the funnel job lands in
// startup-failure-patrol.yml, the runbook's manual command is the only
// detector for the class, and that state must stay DOCUMENTED: a reader who
// finds the funnel section must see the caveat, not assume a nightly guard
// exists. These pins hold both halves of that state together, the same
// both-directions shape the liveness record pins used for issue #1281:
// while the job is absent, the caveat must stay; when the job lands, these
// same pins fail until the caveat and the Status paragraph flip in the
// same change, so the remainder can never silently disappear again.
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

// The funnel section of the scheduled-scan runbook: everything below is
// pinned within one section so a heading rename fails loudly here first.
const funnelSection = () =>
  runbook.split(
    '## Marketplace Contribute funnel: stale tracker links',
    2,
  )[1]?.split('\n## ', 1)[0];

// ── The tested half stays shipped and documented ──

test('the runbook documents the Contribute-funnel class with its guard mode', () => {
  const section = funnelSection();
  assert.ok(
    section,
    'the runbook must keep a Contribute-funnel section (heading "Marketplace Contribute funnel: stale tracker links"): without it the twice-hand-fixed class (#1121, #1194) has no documented detection path',
  );
  assert.match(
    section,
    /check-issue-urls/,
    'the funnel section must name the check-issue-urls mode as the guard holding the hand-fixed state (#1202\'s script half)',
  );
  assert.match(
    section,
    /help-wanted/,
    'the section must keep the status: "help-wanted" scope note: only help-wanted entries promise live work, the ruling that keeps the 33 closed history links out of scope',
  );
});

test('the patrol script ships the check-issue-urls mode the runbook names', () => {
  assert.match(
    script,
    /check-issue-urls\)/,
    'the patrol script must keep the check-issue-urls mode; the runbook\'s funnel section and the #1202/#1287 specs both name it',
  );
  // The mode's fatal-on-parse-error contract (a dead check must never
  // report a false all-clear) is the load-bearing exit-status arm; the
  // section's manual-detection block documents it, so pin the docstring
  // claim to the mode's own error arms staying present.
  assert.match(
    script,
    /check-issue-urls: registry not found/,
    'the mode must keep its fatal registry-not-found arm: a dead check reporting all-clear is the failure shape the section\'s exit-status note documents',
  );
});

test('the funnel section carries the manual fallback command', () => {
  const section = funnelSection();
  assert.ok(section, 'the funnel section must exist');
  assert.match(
    section,
    /startup_failure_patrol\.sh check-issue-urls/,
    'the Detecting-it-manually block must invoke the patrol script\'s check-issue-urls mode: until the wiring lands (issue #1287) this command is the class\'s only detector',
  );
});

// ── The wiring state stays honest (the #1287 both-directions core) ──

test('the wired state stays documented: the funnel job is named as the detector', () => {
  // The funnel job has landed in startup-failure-patrol.yml (issue
  // #1287's workflow half), so the runbook's Status paragraph must say
  // so: "both halves have landed." Claiming the manual check is still
  // the only detector after the job lands is the mirror reader
  // dead-end: a responder skips the Actions tab and greps nothing.
  const section = funnelSection();
  assert.ok(section, 'the funnel section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /both halves have landed/,
    'the funnel Status paragraph must state the wired state: the funnel job now runs check-issue-urls nightly (issue #1287 landed), so the manual check is the between-runs fallback, not the only detector',
  );
  assert.match(
    section,
    /#1287/,
    'the Status paragraph must keep citing the tracker that carried the workflow half (#1287): the pre-#1287 text pointed only at #1202, which closed on the script half and left the workflow remainder with no home',
  );
});

test('the wiring state cannot lie in the other direction either: no unwired runbook claim once the job lands', () => {
  // The inverse arm of the both-directions pin: if startup-failure-patrol.yml
  // gains a job that runs check-issue-urls, the caveat sentence above must
  // go in the same change (flip the Status paragraph to the landed state,
  // the way the liveness record pins flipped for #1281). While the job is
  // absent this assertion is vacuous; it exists so the landing PR cannot
  // add the job and leave the "manual check is the detector" claim behind.
  const wired = /check-issue-urls/.test(workflow);
  if (wired) {
    const section = funnelSection();
    assert.ok(section, 'the funnel section must exist');
    // Whitespace-flattened, the same as the unwired arm above: the caveat
    // sentence wraps across lines in the runbook, and an unflattened
    // doesNotMatch is vacuously true (the #1263 wrapped-sentence lesson).
    assert.doesNotMatch(
      section.replace(/\s+/g, ' '),
      /Until the wiring lands, the manual check below is the detector/,
      'startup-failure-patrol.yml now runs check-issue-urls, so the funnel Status paragraph must drop the unwired caveat and describe the landed job in the same change (the #1281 flip shape; issue #1287)',
    );
  }
});

test('the landed funnel job keeps its tested contract in the workflow', () => {
  // The workflow half has landed (issue #1287); these pins hold the
  // landed shape so it cannot slide back: the job must invoke the
  // tested check-issue-urls mode, dedup through the tested
  // select-tracker mode, and record its outcome through the tested
  // funnel-summary mode - the same single-tested-place rule every other
  // patrol job follows.
  assert.match(
    workflow,
    /check-issue-urls/,
    'startup-failure-patrol.yml must keep running check-issue-urls in the funnel job: unwiring the mode without flipping the runbook Status paragraph back fails the wired-state pin above (issue #1287)',
  );
  assert.match(
    workflow,
    /funnel-summary/,
    'the funnel job must keep its outcome-record step invoking the tested funnel-summary mode (the #1281 shape): a run of the only detector for the class must leave a grep-able record on every exit path',
  );
  assert.match(
    workflow,
    /select-tracker/,
    'the funnel job must keep deduplicating through the tested select-tracker mode (issue #1245), the same single-tested-place rule the burst and liveness jobs follow',
  );
});

test('the owner-ruling state note stays scoped to the ruled entries', () => {
  // The ruled-stub history and its resolution, in the shape the note must
  // carry: the 2026-12-08 owner ruling ("Intentional CNCF community card
  // stub... the stub remains in registry.json") stands recorded with its
  // verbatim ruling text, and the 2026-12-12 resolution names the open
  // replacement trackers the five registry issueUrls were re-pointed at -
  // the "new open trackers" option the pre-2026-12-12 note recorded - and
  // the same-day graduation: console PR #25759 shipped the cards, the
  // trackers #1321-#1323 closed COMPLETED, and the four completed entries
  // graduated to available (the lifecycle the funnel check exists to
  // force: completed work leaves the help-wanted lane instead of
  // dead-ending its Contribute button at a closed tracker). The ruling
  // text, the re-point record, and the graduation record are what keep a
  // future reader of the manual check (or the landed job's output) from
  // re-filing #1121/#1194, from re-pointing the URLs back at the closed
  // trackers, or from re-flagging a landed card as a placeholder without
  // noticing what each step traded away. If the re-point or the
  // graduation is ever reverted, this note and the mode's output change
  // in the same PR (both directions).
  const section = funnelSection();
  assert.ok(section, 'the funnel section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /Intentional CNCF community card stub, not a defect/,
    'the Current state note must keep the owner ruling verbatim: it is the scoping that made the five stale lines an accepted state through 2026-12-12, not a re-opening of the #1121/#1194 gap',
  );
  assert.match(
    section,
    /kubeflow-monitoring/,
    'the note must keep naming the ruled entries: the re-point maps exactly these five entries, and the note is what tells a reader which tracker each entry now carries',
  );
  assert.match(
    section.replace(/\s+/g, ' '),
    /re-pointed at them \(.*#1324\)/,
    'the note must record the 2026-12-12 re-point itself: the five issueUrls were re-pointed at the then-open replacement trackers #1321-#1324, the fact that made the clean-window expectation true until the cards landed',
  );
  assert.match(
    section.replace(/\s+/g, ' '),
    /graduated to `?status: "available"`?|graduated to.*available/,
    'the note must record the same-day graduation: console PR #25759 shipped the kubeflow_status, metal3_status, and notary_status cards, #1321-#1323 closed COMPLETED, and the four completed entries left the help-wanted lane - completed work does not keep promising itself as live work',
  );
  assert.match(
    section.replace(/\s+/g, ' '),
    /cncf-operator-framework.*graduated.*#25758.*merged/,
    'the note must keep the ruling/resolution split explicit: the fifth entry (cncf-operator-framework) followed the same graduation lifecycle as the four above when console PR #25758 merged and #1324 closed COMPLETED - the #1108 pair is dropped, not kept; no entry may keep promising completed work',
  );
});

// ── The outcome record (issue #1287's script half) ──

test('the patrol script ships the funnel-summary mode the record needs', () => {
  // The funnel job's outcome record is emitted by a mode, not inline
  // workflow logic (the same single-tested-place rule every other
  // patrol mode follows), so the mode must stay shipped and keep the
  // record prefix the runbook documents.
  assert.match(
    script,
    /funnel-summary\)/,
    'the patrol script must keep the funnel-summary mode; the runbook\'s outcome-record subsection and the #1287 wiring spec both name it',
  );
  assert.match(
    script,
    /FUNNEL_SUMMARY:/,
    'the mode must keep emitting the FUNNEL_SUMMARY record (the grep-able outcome contract, the patrol-summary and liveness-summary shape)',
  );
});

test('the runbook documents the funnel job\'s outcome record and its landed workflow half', () => {
  // The outcome-record subsection must exist and stay honest about the
  // wired state: the funnel job invokes funnel-summary, so the record
  // appears in every run's log; the subsection must say so and carry
  // the landed workflow-half reference (the step copied from the
  // workflow, the #1281 landed-reference shape).
  const section = funnelSection();
  assert.ok(section, 'the funnel section must exist');
  assert.match(
    section,
    /funnel-summary/,
    'the funnel section must document the funnel-summary mode the wiring spec names (issue #1287)',
  );
  assert.match(
    section,
    /FUNNEL_SUMMARY/,
    'the outcome-record subsection must show the FUNNEL_SUMMARY record line so a responder grepping job logs knows the shape to look for',
  );
  assert.match(
    section.replace(/\s+/g, ' '),
    /every funnel run ends on the `FUNNEL_SUMMARY:` line|`FUNNEL_SUMMARY:` line appears in every funnel run/i,
    'with the funnel job landed, the outcome-record subsection must say the record appears in every funnel run: a responder grepping a run must be told what to find, and the landed workflow-half reference below is the copy of record',
  );
});

test('the outcome-record wiring state cannot lie in either direction', () => {
  // The both-directions core (the #1281 liveness-record flip shape):
  // while the workflow does not invoke funnel-summary, the pending
  // wording stays; once the funnel job lands, the same pins fail until
  // the subsection drops the pending wording in the same change. This
  // is what makes the wiring PR and the runbook flip one reviewable
  // unit instead of a silent doc lie in either direction.
  const wired = /funnel-summary/.test(workflow);
  // The #1287 wiring landed; a LATER pending half may still be
  // legitimate (the checked_count leg's workflow half, issue #1529,
  // carries its own pending paragraph beside the landed #1287 half).
  // The #1287 flip shape keyed on the mode's invocation cannot tell
  // the landed half's wording from a sibling leg's pending note, so
  // the pending detector is scoped to the #1287 workflow-half block
  // itself: the landed reference paragraph ("**Workflow half
  // (landed).**" carrying the copied step), not the whole subsection.
  const landedReference = runbook
    .split('### The funnel job\'s outcome record', 2)[1]
    ?.split('\n## ', 1)[0] ?? '';
  const landedBlock = landedReference
    .split('**Workflow half (landed).**', 2)[1]
    ?.split('\n**The', 1)[0] ?? '';
  const pendingPresent = /wiring half|pending/i.test(landedBlock);
  if (wired) {
    assert.ok(
      !pendingPresent,
      'startup-failure-patrol.yml invokes funnel-summary but the runbook\'s outcome-record subsection still describes the wiring as pending: flip the subsection to the wired state in the same change that lands the funnel job (issue #1287)',
    );
  } else {
    assert.ok(
      pendingPresent,
      'startup-failure-patrol.yml no longer invokes funnel-summary but the runbook\'s outcome-record subsection does not describe the wiring as pending: restore the pending wording or the funnel job, together (issue #1287)',
    );
  }
});
test('the ruled-stub replay arm stays recorded with its landed state (issue #1297)', () => {
  // The Auto-QA re-file clock on #1251's seven-day suppression expired
  // 2026-12-16T07:21:37Z; option (b) (PR #1298) landed the permanent
  // ruled-stub disposition arm on 2026-12-11, before the first scan past
  // the expiry, so the predicted re-file NEVER fires and the record must
  // say so: a reader triaging a fresh installability issue must be told
  // the expected shape (the skip line) and that a filing means a
  // non-placeholder finding or a failing arm, not the ruled stub state.
  // The both-directions shape (the #1299 flip lesson): the runbook
  // paragraph and this pin flip together - the prediction-era record
  // ("re-files predictably") must not survive the landed arm.
  const section = funnelSection();
  assert.ok(section, 'the funnel section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /cannot re-file it: the ruled-stub replay arm landed/,
    'the Current-state note must record the landed arm, not the pre-#1298 prediction: the re-file clock is closed and the record that says otherwise is stale',
  );
  assert.doesNotMatch(
    section.replace(/\s+/g, ' '),
    /re-files predictably/,
    'the pre-#1298 prediction wording must be gone: PR #1298 landed before the window expired, so the re-file never fires and the prediction-era record is a doc lie',
  );
  assert.match(
    section,
    /2026-12-16T07:21:37Z/,
    'the record must keep the suppression-expiry instant: it is the boundary the arm makes moot, and the audit trail for why the arm landed when it did',
  );
  assert.match(
    section,
    /#1298/,
    'the record must cite PR #1298, the change that landed the arm (option (b) of issue #1297)',
  );
  // The workflow-side contract: the arm's skip line is the greppable
  // evidence trail, and the marker string is the data-side key. Both
  // must stay present for the runbook's expected-shape text to be true.
  // The Auto-QA workflow, not the patrol workflow: the dedup lives in
  // marketplace-auto-qa.yml (the patrol workflow has no issue-creation
  // path), so read it here rather than reuse the suite's `workflow`
  // constant.
  const autoQaWorkflow = readFileSync(
    new URL('../.github/workflows/marketplace-auto-qa.yml', import.meta.url),
    'utf8',
  );
  assert.match(
    autoQaWorkflow,
    /Skipping ruled-stub replay/,
    'the Auto-QA workflow must keep the skip line the runbook names as the expected run-log shape',
  );
  // The disposition path for a filing that DOES appear: investigate
  // before re-litigating the stub ruling.
  assert.match(
    section.replace(/\s+/g, ' '),
    /investigate before re-litigating the stub ruling/,
    'the record must carry the fresh-filing disposition: a post-2026-12-11 installability issue is a non-placeholder finding or a failing arm, and the reader must be told to investigate it rather than re-close it as the ruled stub state',
  );
});

// ── The SLO table and the README index carry the class (issue #1414) ──
// The runbook section is the primary record, but two other doc surfaces
// state the class's coverage: runbooks/SLO.md's SLO table and the root
// README's Operational Runbooks table. Every one of the four sibling
// patrol classes (burst, liveness, stuck-queued,
// merged-without-validation) is indexed on both with a drift pin
// holding its row there - the funnel class was the only one absent
// from both, five days after its detector landed and went
// incident-live (the 2026-12-16 #1396 red window, in which a triager
// grepping the SLO table for what monitors exist found four of the
// five patrol classes). These arms close that asymmetry with the same
// both-directions shape the stuck-queued (SLO 20) and
// merged-without-validation (SLO 22) pins use: while the funnel job is
// wired, both surfaces must carry the row in the wired state, and a
// future unwiring cannot leave a live-coverage row behind.
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

// A non-comment executed invocation of the mode in the workflow: the
// family's standard keying (a comment mentioning the mode does not
// wire it), the same shape the wired-claim arm above uses.
const funnelWired = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('check-issue-urls'));

test('SLO 26 tracks the class with the wired state spelled out', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 26 |'));
  assert.ok(
    row,
    'the SLO table must have a row 26 for the Contribute-funnel class: the stale-tracker detection is a detection target with its own SLO, the same shape rows 12 (burst), 18 (liveness), 20 (stuck-queued) and 22 (merged-without-validation) hold for their classes - until issue #1414 it was the only patrol-detected class with no row',
  );
  assert.match(
    row,
    /check-issue-urls/,
    'SLO 26 must name the check-issue-urls mode as the tested half',
  );
  if (funnelWired()) {
    assert.doesNotMatch(
      row,
      /not yet wired/,
      'startup-failure-patrol.yml runs the funnel job but SLO 26 still says the workflow half is not yet wired; flip the row to the wired state in the wiring PR',
    );
  } else {
    assert.match(
      row,
      /not yet wired/,
      'SLO 26 must state that the workflow half is not yet wired while no executed line of startup-failure-patrol.yml invokes check-issue-urls: the row would otherwise document live coverage that does not exist',
    );
  }
});

test('the SLO 26 status note matches the wiring state', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 26**', 2)[1];
  assert.ok(
    note,
    'the SLO Status Notes must carry a SLO 26 bullet: the row alone does not record the class\'s incident history (#1121, #1194, the 2026-12-12 graduation, the #1396 first-run red) or the index gap this row closed (issue #1414)',
  );
  const noteBody = note.split('- **SLO')[0];
  assert.match(
    noteBody,
    /check-issue-urls/,
    'the SLO 26 note must name the check-issue-urls mode',
  );
  assert.match(
    noteBody,
    /#1414/,
    'the SLO 26 note must cite the tracker that carried the index gap (issue #1414): the note is the record of which surfaces were missing and when they landed',
  );
  if (funnelWired()) {
    assert.doesNotMatch(
      noteBody.replace(/\s+/g, ' '),
      /cannot push/,
      'the funnel job is wired but the SLO 26 note still explains the wiring as unpublishable; rewrite the note for the wired state',
    );
  }
});

test('the README runbooks table indexes the Contribute-funnel row with its wired state', () => {
  const row = readme
    .split('\n')
    .find((line) => line.includes('help-wanted') && line.includes('issueUrl'));
  assert.ok(
    row,
    'the README runbooks table must have a row for the Contribute-funnel class (a help-wanted entry whose issueUrl points at a closed issue), pointing at the detector-classes section: the README table is the first place a triager lands, and until issue #1414 it was the only patrol-detected class with no row',
  );
  assert.match(
    row,
    /detector-classes\.md#marketplace-contribute-funnel-stale-tracker-links-help-wanted-class/,
    'the README row must deep-link the Contribute-funnel section anchor',
  );
  assert.match(
    row,
    /check-issue-urls/,
    'the README row must name the check-issue-urls mode as the manual fallback',
  );
  if (funnelWired()) {
    assert.match(
      row,
      /funnel/,
      'the README row must name the funnel job as the nightly detector while it is wired: a row naming only the manual command documents less coverage than exists',
    );
  }
});

test('a funnel SLO row or README row cannot outlive the detector it indexes', () => {
  // The inverse direction, keyed directly on the current state: if the
  // funnel job is ever unwired (renamed, restructured into another
  // workflow, removed), the SLO row and the README row must flip back
  // to the unwired state in the same change - the same inverse arm the
  // wired-claim pin above holds for the runbook Status paragraph. While
  // the job is wired this assertion is vacuous; it exists so the
  // unwiring PR cannot leave live-coverage rows behind.
  if (funnelWired()) return;
  const row = slo.split('\n').find((line) => line.startsWith('| 26 |'));
  if (row) {
    assert.match(
      row,
      /not yet wired/,
      'startup-failure-patrol.yml invokes no check-issue-urls but SLO 26 still describes the wired funnel job: flip the row back to the unwired state in the PR that unwires it',
    );
  }
  const readmeRow = readme
    .split('\n')
    .find((line) => line.includes('help-wanted') && line.includes('issueUrl'));
  if (readmeRow) {
    assert.doesNotMatch(
      readmeRow,
      /funnel' job in `startup-failure-patrol\.yml`.*wired 2026-12-11/,
      'startup-failure-patrol.yml invokes no check-issue-urls but the README row still names the wired funnel job: flip the row back to the manual-command-only state in the PR that unwires it',
    );
  }
});
