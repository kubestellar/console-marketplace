// Guards the wiring-state half of the event-caller detector (the fold on
// #1426, the console-kb #4311 / console #26039 / kubestellar-mcp #1712
// sibling class): the event-caller-failure-count mode in
// scripts/patrol-modes/event-caller-failure-count.sh detects the
// event-triggered reusable-caller startup failures no other detector can
// see (four layers deep), and it is CI-tested dead code from the
// workflow layer's perspective until a workflow step invokes it. Both
// halves land in the same change here, so these pins hold the WIRED
// state in both directions: while the step is present, the runbook
// section, the SLO row and the README row must say so; if a refactor
// silently drops the step, these same pins fail until the docs flip
// back - the same both-directions shape the stuck-queued wiring pins
// (issue #1308) and the merged-fork-unvalidated pins (the fold on
// #1109) use, the shape that lost the mcp sibling its first two
// trackers (#1551, #1557, both closed by a closing keyword while the
// workflow half stayed unlanded).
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

// The event-caller section of the scheduled-scan runbook: everything
// below is pinned within one section so a heading rename fails loudly
// here first.
const eventCallerSection = () =>
  runbook.split(
    '## An event-triggered workflow failing at startup (event-caller class)',
    2,
  )[1]?.split('\n## ', 1)[0];

// A non-comment executed invocation of the mode in the workflow: a
// comment mentioning the mode does not wire it (the family's standard
// keying, from the stuck-queued, funnel and merged-fork pins).
const wiredInWorkflow = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('event-caller-failure-count'));

// ── The tested half stays shipped and documented ──

test('the runbook documents the event-caller class with its guard mode', () => {
  const section = eventCallerSection();
  assert.ok(
    section,
    'the runbook must keep an event-caller section (heading "An event-triggered workflow failing at startup (event-caller class)"): without it the class the fold on #1426 records (greetings\' five issues-event runs undetected for 28.6 hours) has no documented detection path',
  );
  assert.match(
    section,
    /event-caller-failure-count/,
    "the event-caller section must name the event-caller-failure-count mode as the guard holding the class's count (the fold on #1426's script half)",
  );
});

test('the patrol script ships the event-caller-failure-count mode the runbook names', () => {
  assert.match(
    script,
    /event-caller-failure-count\)/,
    "the patrol script must keep the event-caller-failure-count mode; the runbook's event-caller section names it",
  );
  // The dead-query-reds-the-detector polarity is the mode's
  // load-bearing exit arm (a dead query must never read as a clean
  // window); pin the unparsable arm the regression suite exercises so
  // it cannot be dropped while the mode survives.
  assert.match(
    script,
    /event-caller-failure-count: unparsable page_runs marker/,
    "the mode must keep its fatal unparsable-page arm: a corrupt response reading as a clean window is the failure shape the mode's exit-status note documents",
  );
});

test('the event-caller section carries the manual fallback command', () => {
  const section = eventCallerSection();
  assert.ok(section, 'the event-caller section must exist');
  assert.match(
    section,
    /startup_failure_patrol\.sh event-caller-failure-count/,
    "the Detecting-it-manually block must invoke the patrol script's event-caller-failure-count mode: the by-hand count is the class's between-runs backstop",
  );
});

// ── The wiring state stays honest (the both-directions core) ──

test('the wired state stays wired: the patrol workflow invokes the mode', () => {
  // Both directions: while the step is absent, the runbook's manual
  // fallback must stay the documented detector; once the step lands
  // (it landed with the fold on #1426's change), this pin holds it
  // there, so the wiring can never silently disappear (the shape that
  // lost the mcp sibling its first two trackers).
  if (!wiredInWorkflow()) {
    const section = eventCallerSection();
    assert.ok(section, 'the event-caller section must exist');
    assert.match(
      section.replace(/\s+/g, ' '),
      /not yet invoked by any workflow/,
      'while startup-failure-patrol.yml invokes no event-caller-failure-count, the section must say so: a reader who assumes a daily alarm exists skips the manual check',
    );
    return;
  }
  assert.ok(
    wiredInWorkflow(),
    "the patrol workflow must keep its executed event-caller-failure-count invocation: the runbook documents the daily cron as the class's detector (the workflow half)",
  );
});

test('the workflow step carries the console guard shape', () => {
  if (!wiredInWorkflow()) return;
  // The guard shape (issue #1330): a burst-step failure above the
  // alarm step must not skip the measurement, and a dead list query
  // (the shared API path) must still skip it honestly.
  const idx = workflow.split('\n').findIndex((line) =>
    line.includes('startup_failure_patrol.sh event-caller-failure-count'),
  );
  assert.ok(idx >= 0, 'the executed event-caller-failure-count run line must exist');
  const before = workflow.slice(0, workflow.split('\n').slice(0, idx + 1).join('\n').length);
  assert.match(
    before,
    /if: always\(\) && steps\.list\.outcome == 'success'/,
    "the event-caller-failure-count step must keep the console guard shape (if: always() && steps.list.outcome == 'success'): a burst-step failure must not skip the measurement, and a dead list query must (issue #1330's guard, the same shape the stuck and unvalidated steps carry)",
  );
});

// ── The SLO table and the README index carry the same wiring state ──

test('SLO 30 tracks the class with the wired state spelled out', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 30 |'));
  assert.ok(
    row,
    'the SLO table must have a row 30 for the event-caller class: the event-triggered reusable-caller startup-failure count is a detection target with its own SLO, the same shape rows 18 (liveness), 20 (stuck-queued) and 22 (unvalidated) hold for their classes',
  );
  assert.match(
    row,
    /event-caller-failure-count/,
    'SLO 30 must name the event-caller-failure-count mode as the tested half',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      row,
      /not yet wired/,
      'startup-failure-patrol.yml now invokes event-caller-failure-count but SLO 30 still says the workflow half is not yet wired; flip the row to the wired state in the wiring PR',
    );
  } else {
    assert.match(
      row,
      /not yet wired/,
      'SLO 30 must state that the workflow half is not yet wired while no executed line of startup-failure-patrol.yml invokes event-caller-failure-count: the row would otherwise document live coverage that does not exist',
    );
  }
});

test('the SLO 30 status note matches the wiring state', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 30**', 2)[1];
  assert.ok(
    note,
    'the SLO Status Notes must carry a SLO 30 bullet: the row alone does not record where the wiring half lives',
  );
  const noteBody = note.split('- **SLO')[0];
  assert.match(
    noteBody,
    /event-caller-failure-count/,
    'the SLO 30 note must name the event-caller-failure-count mode',
  );
  if (wiredInWorkflow()) {
    assert.match(
      noteBody.replace(/\s+/g, ' '),
      /both halves/,
      "the SLO 30 note must record both halves landed while the workflow invokes the mode (the fold on #1426's state), so a reader knows the daily cron is the class's detector",
    );
  }
});

test('the README runbooks table indexes the event-caller row', () => {
  const row = readme
    .split('\n')
    .find((line) => line.includes('event-caller-failure-count'));
  assert.ok(
    row,
    'the README runbooks table must have a row for the event-caller class (an event-triggered reusable-caller workflow failing at startup), pointing at the detector-classes section: the README table is the first place a triager lands',
  );
  assert.match(
    row,
    /detector-classes\.md#an-event-triggered-workflow-failing-at-startup-event-caller-class/,
    'the README row must deep-link the event-caller section anchor',
  );
});
