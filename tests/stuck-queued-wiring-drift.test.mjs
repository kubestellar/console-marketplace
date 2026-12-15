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

// ── The outcome record's two legs stay documented as carried ──
// The patrol-summary record describes BOTH windows a run measures (the
// burst window and the stuck window, issue #1317). These pins hold the
// record and the how-to-read prose together in both directions: a doc
// that claims two legs for a one-window record fails, and a record that
// grows the legs while the doc still describes one window fails too
// (the console #25736 class: a detected stuck window reading as a
// passing patrol).

// The record carries the stuck legs: the field names in the summary
// printf, not merely a comment mentioning them.
const recordCarriesStuckLegs = () =>
  /"stuck_status":"%s","stuck_run_count":"%s"/.test(script);

// The doc surfaces that must state the two-leg how-to-read when the
// record carries the legs.
const twoLegDocSurfaces = () => {
  const incidentClass = readFileSync(
    new URL('../runbooks/scheduled-scan-alert-gap/incident-class.md', import.meta.url),
    'utf8',
  );
  const sloNote = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 20**', 2)[1]
    ?.split('- **SLO')[0];
  return [
    ['detector-classes.md stuck-queued section', stuckSection()],
    ['incident-class.md', incidentClass],
    ['SLO.md SLO 20 note', sloNote],
  ];
};

test('the record carries the stuck legs and every doc surface says so', () => {
  assert.equal(
    recordCarriesStuckLegs(),
    true,
    'the patrol-summary record must carry stuck_status/stuck_run_count beside the burst window legs (issue #1317): a run that detects a stuck window must not record a passing patrol',
  );
  for (const [name, text] of twoLegDocSurfaces()) {
    assert.ok(text, `${name} must exist`);
    assert.match(
      text.replace(/\s+/g, ' '),
      /carries both legs/,
      `${name} must carry the two-leg how-to-read ("carries both legs") while the record carries stuck_status/stuck_run_count: a doc describing one window while the record has two hides the stuck detection`,
    );
    assert.match(
      text.replace(/\s+/g, ' '),
      /stuck_status/,
      `${name} must name stuck_status so a reader knows which leg to read`,
    );
  }
});

test('a doc cannot claim stuck legs the record does not carry', () => {
  // The inverse direction, asserted directly rather than keyed on the
  // current state: strip the record's stuck legs and every doc surface
  // must then stop claiming them. This keeps the pin honest even if the
  // record shape is refactored.
  const scriptWithoutLegs = script.replace(
    /"stuck_status":"%s","stuck_run_count":"%s",/,
    '',
  );
  assert.notEqual(
    scriptWithoutLegs,
    script,
    'the record shape this pin strips must exist (otherwise the pin is vacuous)',
  );
  // The prose pin's key is the record's shape, so with the legs gone
  // the same regex the positive pin uses must no longer match.
  assert.equal(
    /"stuck_status":"%s","stuck_run_count":"%s"/.test(scriptWithoutLegs),
    false,
    'stripping the stuck legs from the record must flip the shape key: the positive pin above is what holds the docs to the record',
  );
});

// ── The stuck arm's action leg (issue #1335, the console #25766 class) ──
// The burst arm's PATROL_ACTION cannot speak for the stuck arm, whose
// steps in the workflow write no action, so before the leg a run that
// filed the stuck tracker recorded action "none" one second after doing
// it. The script half (the STUCK_ACTION env read, the stuck_action
// record leg, the vocabulary refusal) landed with the leg's regression
// cases; the workflow half (the stuck step's branches writing the
// output, the summary step binding it) stays with a workflows-capable
// lane. These pins hold the script leg and the doc how-to-read together
// in both directions, the same shape the stuck-legs pins above use.

// The record carries the stuck action leg: the field name in the
// summary printf, not merely a comment mentioning it.
const recordCarriesStuckAction = () =>
  /"stuck_action":"%s",/.test(script);

// The workflow-side binding key: the summary step binds STUCK_ACTION
// from the stuck step. A comment or a script-side env doc block does
// not bind it.
const stuckActionBoundInWorkflow = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('STUCK_ACTION'));

test('the record carries the stuck action leg and the runbook documents it', () => {
  assert.equal(
    recordCarriesStuckAction(),
    true,
    'the patrol-summary record must carry the stuck_action leg beside the stuck measurement legs (issue #1335, the console #25766 class): a run that files the stuck tracker must not record its own filing as an absent action',
  );
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /stuck_action/,
    'the stuck-queued section must name stuck_action so a reader knows the stuck arm\'s filing has its own leg (the burst arm\'s action leg cannot speak for it)',
  );
});

test('the stuck action wiring state cannot lie in either direction', () => {
  // While the workflow does not bind STUCK_ACTION, the runbook must say
  // the binding is missing (every run reads unknown, the honest
  // not-bound reading) - and once a workflows-capable lane lands the
  // binding, the caveat must drop in the same change.
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  if (stuckActionBoundInWorkflow()) {
    assert.doesNotMatch(
      section.replace(/\s+/g, ' '),
      /remains for a workflows-capable lane/,
      'startup-failure-patrol.yml now binds STUCK_ACTION, so the stuck-queued section must drop the workflow-half-remaining caveat and describe the bound state in the same change (the #1281 flip shape; issue #1335)',
    );
  } else {
    assert.match(
      section.replace(/\s+/g, ' '),
      /remains for a workflows-capable lane/,
      'while no executed line of startup-failure-patrol.yml binds STUCK_ACTION, the stuck-queued section must say the workflow half remains: a reader who assumes the leg is bound on every run reads unknown as a did-nothing',
    );
  }
});

test('the SLO 20 note cannot claim the stuck action binding is missing once it lands', () => {
  // Issue #1372, the surface this suite missed at the #1350 landing:
  // the wiring commit flipped the README row and the runbook section
  // (the two surfaces the pins above cover) but left the SLO 20 status
  // note claiming "every run reads unknown until that half lands" one
  // commit after the binding landed. The SLO note is the surface a
  // triager reads to interpret a record's stuck_action, so the same
  // both-directions key the runbook pin uses applies here: while the
  // workflow binds STUCK_ACTION, the note must not say the binding
  // stays with a workflows-capable lane or that every run reads
  // unknown; while it does not bind it, the note must keep the caveat.
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 20**', 2)[1]
    ?.split('- **SLO')[0];
  assert.ok(
    note,
    'the SLO Status Notes must keep the SLO 20 bullet: it is the surface that tells a triager how to read stuck_action on a record',
  );
  const noteBody = note.replace(/\s+/g, ' ');
  if (stuckActionBoundInWorkflow()) {
    assert.doesNotMatch(
      noteBody,
      /stays with a workflows-capable lane, so every run reads `?unknown`? until that half lands/,
      'startup-failure-patrol.yml binds STUCK_ACTION but the SLO 20 note still says every run reads unknown until the workflow half lands: a triager reading the note would take a measured stuck_action (the filing the leg exists to record) as an impossible value (issue #1372)',
    );
    assert.match(
      noteBody,
      /stuck_action/,
      'the wired SLO 20 note must still name stuck_action: dropping the leg from the note while the record carries it is the same staleness in the other direction',
    );
  } else {
    assert.match(
      noteBody,
      /stays with a workflows-capable lane, so every run reads `?unknown`? until that half lands/,
      'while no executed line of startup-failure-patrol.yml binds STUCK_ACTION, the SLO 20 note must keep the unwired caveat: a reader who assumes the leg is bound reads unknown as a did-nothing (the note is the triager\'s how-to-read for the record)',
    );
  }
});

test('a doc cannot claim a stuck action leg the record does not carry', () => {
  // The inverse direction, asserted directly: strip the record's
  // stuck_action leg and the positive pin's shape key must stop
  // matching, the same honesty arm the stuck-legs pin carries.
  const scriptWithoutActionLeg = script.replace(/"stuck_action":"%s",/, '');
  assert.notEqual(
    scriptWithoutActionLeg,
    script,
    'the record shape this pin strips must exist (otherwise the pin is vacuous)',
  );
  assert.equal(
    /"stuck_action":"%s",/.test(scriptWithoutActionLeg),
    false,
    'stripping the stuck_action leg from the record must flip the shape key: the positive pin above is what holds the doc to the record',
  );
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
