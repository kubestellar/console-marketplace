// Guards the wiring-state half of the push-dispatch detector (issue
// #1604, the homebrew-tap #1294 / PR #1295 class port): the
// push-dispatch-failure-count mode landed in the patrol family with
// its pd1-pd11 regression section, and the workflow half - the
// patrol job's `Check for push/dispatch startup failures` step plus
// the PUSH_DISPATCH_* record legs - landed with the same issue's
// wiring (the workflows-capable scanner lane, as the issue, the
// runbook section and SLO 34 all named). Both halves landing in one
// issue is the state these pins hold: a silent un-wiring (a refactor
// that drops the step, a summary-step edit that drops the bindings)
// would re-open the exact blindness the mode exists to close - the
// recorded 8 OpenSSF Scorecard push-event startup_failure runs on
// main (June 25 + July 9/10 windows, every one zero-job) sat
// invisible to every detector until a chance audit caught the last
// two after the window had ended.
//
// The pin set covers every doc surface that states the class's
// coverage, the same both-directions shape the stuck-queued
// (tests/stuck-queued-wiring-drift.test.mjs), stuck-inprogress
// (tests/stuck-inprogress-wiring-drift.test.mjs), event-caller
// (tests/event-caller-wiring-drift.test.mjs) and masked-flaky
// (tests/flaky-render-smoke-wiring-drift.test.mjs) pins use: while
// the step is absent, the caveat must stay; while the step is
// present, the runbook section, the SLO row, the SLO status note
// and the README row must say so - so the coverage claim can
// neither silently arrive before the wiring does nor silently
// disappear after it (the #1484 false-close class the wiring-pin
// family exists to prevent).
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
const index = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/README.md', import.meta.url),
  'utf8',
);

// The push-dispatch section of the scheduled-scan runbook:
// everything below is pinned within one section so a heading rename
// fails loudly here first.
const pushDispatchSection = () =>
  runbook.split(
    '## A push or dispatched run failing at startup (push-dispatch class)',
    2,
  )[1]?.split('\n## ', 1)[0];

// A non-comment executed invocation of the mode in the workflow: a
// comment mentioning the mode does not wire it (the family's standard
// keying, from the stuck-queued, funnel and liveness pins).
const wiredInWorkflow = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('push-dispatch-failure-count'));

// ── The tested half stays shipped and documented ──

test('the runbook documents the push-dispatch class with its guard mode', () => {
  const section = pushDispatchSection();
  assert.ok(
    section,
    'the runbook must keep a push-dispatch section (heading "A push or dispatched run failing at startup (push-dispatch class)"): without it the class the 8 recorded OpenSSF Scorecard push runs proved real has no documented detection path',
  );
  assert.match(
    section,
    /push-dispatch-failure-count/,
    "the push-dispatch section must name the push-dispatch-failure-count mode as the guard holding the class's count (issue #1604's script half)",
  );
  // The partition property is the section's load-bearing "why this
  // mode and not the burst arm" argument: the two arms partition the
  // startup_failure space instead of double-counting it. Dropping it
  // makes the section read as a duplicate of the burst class.
  assert.match(
    section.replace(/\s+/g, ' '),
    /partition the startup_failure space/,
    'the section must keep the partition property: list-runs covers pull_request_target, the event-caller mode covers the watch table names, and this mode covers the remaining events - the three arms partition the space without double-counting',
  );
});

test('the patrol script ships the push-dispatch-failure-count mode the runbook names', () => {
  assert.match(
    script,
    /push-dispatch-failure-count\)/,
    "the patrol script must keep the push-dispatch-failure-count mode; the runbook's push-dispatch section and issue #1604 both name it",
  );
  // The dead-query-reds-the-detector polarity is the mode's
  // load-bearing exit arm (a dead query must never read as a clean
  // window); pin the unparsable arm the regression suite exercises
  // so it cannot be dropped while the mode survives.
  assert.match(
    script,
    /push-dispatch-failure-count: unparsable page_runs marker/,
    "the mode must keep its fatal unparsable-page arm: a corrupt response reading as a clean window is the failure shape the mode's exit-status note documents",
  );
  // The raw-count pagination marker is the mode's other load-bearing
  // property (pagination keys on the count BEFORE the event filter,
  // so a full mixed page pages on - the #1248 early-stop class).
  assert.match(
    script,
    /push-dispatch-failure-count: page cap exhausted/,
    'the mode must keep its fatal page-cap arm: a capped walk is a truncated measurement and must never read as a clean window (the #1248 page-ceiling class)',
  );
});

test('the push-dispatch section carries the manual fallback command', () => {
  const section = pushDispatchSection();
  assert.ok(section, 'the push-dispatch section must exist');
  assert.match(
    section,
    /startup_failure_patrol\.sh push-dispatch-failure-count/,
    "the Detecting-it-manually block must invoke the patrol script's push-dispatch-failure-count mode: the by-hand count is the class's between-runs backstop",
  );
});

// ── The wiring state stays honest (the both-directions core) ──

test('the wired state stays wired: the patrol workflow invokes the mode', () => {
  // Both directions: while the step is absent, the runbook's
  // workflow-half caveat must stay; once the step lands (it landed
  // with issue #1604's wiring, the scanner lane), this pin holds it
  // there, so the wiring can never silently disappear (the shape
  // that lost the mcp sibling its first two trackers).
  if (!wiredInWorkflow()) {
    const section = pushDispatchSection();
    assert.ok(section, 'the push-dispatch section must exist');
    assert.match(
      section.replace(/\s+/g, ' '),
      /not yet landed/,
      'while startup-failure-patrol.yml invokes no push-dispatch-failure-count, the section must say so: a reader who assumes a daily alarm exists skips the manual check, and the recorded June/July windows are exactly the cost of that assumption',
    );
    return;
  }
  assert.ok(
    wiredInWorkflow(),
    "the patrol workflow must keep its executed push-dispatch-failure-count invocation: the runbook documents the daily cron as the class's detector (issue #1604's workflow half)",
  );
});

test('the workflow step carries the console guard shape', () => {
  if (!wiredInWorkflow()) return;
  // The guard shape (issue #1330): a burst-step failure above the
  // alarm step must not skip the measurement, and a dead list query
  // (the shared API path) must still skip it honestly.
  const idx = workflow.split('\n').findIndex((line) =>
    line.includes('startup_failure_patrol.sh push-dispatch-failure-count'),
  );
  assert.ok(idx >= 0, 'the executed push-dispatch-failure-count run line must exist');
  const before = workflow.slice(0, workflow.split('\n').slice(0, idx + 1).join('\n').length);
  assert.match(
    before,
    /if: always\(\) && steps\.list\.outcome == 'success'/,
    "the push-dispatch-failure-count step must keep the console guard shape (if: always() && steps.list.outcome == 'success'): a burst-step failure must not skip the measurement, and a dead list query must (issue #1330's guard, the same shape the stuck, unvalidated, event-caller, stuck-inprogress and flaky-render-smoke steps carry)",
  );
});

test('the unwired caveat cannot stay once the step lands', () => {
  // The inverse arm: startup-failure-patrol.yml runs
  // push-dispatch-failure-count, so the section must not carry the
  // not-yet-landed caveat (the stuck-queued flip shape, #1281/#1287).
  if (!wiredInWorkflow()) return;
  const section = pushDispatchSection();
  assert.ok(section, 'the push-dispatch section must exist');
  assert.doesNotMatch(
    section.replace(/\s+/g, ' '),
    /not yet landed/,
    'startup-failure-patrol.yml now runs push-dispatch-failure-count, so the push-dispatch section must describe the landed alarm step and not carry a not-yet-landed caveat (the #1281 flip shape; issue #1604)',
  );
});

test('the wiring key ignores comment-only mentions of the mode', () => {
  // The family's standard keying: a comment line naming the mode is
  // documentation, not wiring. This pin holds the key itself, so a
  // future refactor of wiredInWorkflow cannot quietly start counting
  // comments as wiring and vacuously flip both direction pins.
  const commentedOnly = workflow
    .split('\n')
    .some((line) => line.trim().startsWith('#') && line.includes('push-dispatch-failure-count'));
  if (commentedOnly && !wiredInWorkflow()) {
    // A comment-only mention must leave the unwired state intact:
    // this is exactly the state the key must distinguish from a
    // wired one.
    const section = pushDispatchSection();
    assert.match(
      section.replace(/\s+/g, ' '),
      /not yet landed/,
      'a comment-only workflow mention does not wire the mode: the unwired caveat must stay until an executed line invokes push-dispatch-failure-count',
    );
  }
});

// ── The SLO table and the README index carry the same wiring state ──

test('SLO 34 tracks the class with the wired state spelled out', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 34 |'));
  assert.ok(
    row,
    'the SLO table must have a row 34 for the push-dispatch class: the push/dispatch startup_failure count is a detection target with its own SLO, the same shape rows 18 (liveness), 20 (stuck-queued) and 22 (unvalidated) hold for their classes',
  );
  assert.match(
    row,
    /push-dispatch-failure-count/,
    'SLO 34 must name the push-dispatch-failure-count mode as the tested half',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      row,
      /not yet wired|Workflow half not met/,
      'startup-failure-patrol.yml now invokes push-dispatch-failure-count but SLO 34 still says the workflow half is not met; flip the row to the wired state in the wiring PR (issue #1604)',
    );
  } else {
    assert.match(
      row,
      /not yet wired/,
      'SLO 34 must state that the workflow half is not yet wired while no executed line of startup-failure-patrol.yml invokes push-dispatch-failure-count: the row would otherwise document live coverage that does not exist',
    );
  }
});

test('the SLO 34 status note matches the wiring state', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 34', 2)[1];
  assert.ok(
    note,
    'the SLO Status Notes must carry an SLO 34 entry: a row without a note is the half-documented state the stuck-queued landing had to follow up on',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      note,
      /waits on a workflows-capable lane/,
      'the workflow half landed but the SLO 34 note still says it waits on a workflows-capable lane; flip the note with the wiring PR (issue #1604)',
    );
    assert.match(
      note,
      /push-dispatch-failure-count/,
      'the SLO 34 note must name the landed mode so the wired claim names exactly what runs',
    );
  } else {
    assert.match(
      note,
      /waits on a workflows-capable lane/,
      'the SLO 34 note must state the workflow half waits on a workflows-capable lane while no executed line of startup-failure-patrol.yml invokes push-dispatch-failure-count',
    );
  }
});

test('the README runbooks table row matches the wiring state', () => {
  const row = readme
    .split('\n')
    .find((line) => line.startsWith('| A `push`-event or dispatched run on `main` concludes'));
  assert.ok(
    row,
    "the README Operational Runbooks table must carry the push-dispatch row: the table is the triage index a responder lands on first (issue #1348's finding was exactly a row missing or malformed here)",
  );
  assert.match(
    row,
    /push-dispatch-failure-count/,
    'the README row must name the push-dispatch-failure-count mode as the manual backstop command',
  );
  if (wiredInWorkflow()) {
    assert.doesNotMatch(
      row,
      /needs a workflows-capable lane, so the runbook's one-line manual invocation remains the class's only live detector until it lands/,
      "startup-failure-patrol.yml now invokes push-dispatch-failure-count but the README row still says the manual invocation remains the class's only live detector; flip the row with the wiring PR (issue #1604)",
    );
  } else {
    assert.match(
      row,
      /needs a workflows-capable lane/,
      'the README row must state that the workflow half needs a workflows-capable lane while no executed line of startup-failure-patrol.yml invokes push-dispatch-failure-count: the row would otherwise send a responder looking for an alarm that does not exist',
    );
  }
});

test('the split runbook index lists the push-dispatch section', () => {
  // The index page is the entry point for the split runbook (issue
  // #1286 preserved every heading anchor in it); a section that
  // exists but is not indexed is unfindable from the index.
  assert.match(
    index,
    /push-dispatch class\)/,
    "the scheduled-scan-alert-gap index must list the push-dispatch section: a detector class missing from the index page is unfindable from the split runbook's own entry point",
  );
  assert.match(
    index,
    /detector-classes\.md#a-push-or-dispatched-run-failing-at-startup-push-dispatch-class/,
    "the index entry must deep-link the section's real anchor",
  );
});

// ── The query-shape ratchet: the mode must keep its event filter in
// the projection, and the partition property must hold ──

test('the mode keeps the event filter in the jq projection', () => {
  // The mode's defining property: the event filter selects push and
  // workflow_dispatch runs and drops pull_request_target (list-runs
  // owns that arm - the two arms partition the startup_failure space
  // instead of double-counting it). A refactor that moved the filter
  // server-side or dropped it changes the class the mode counts.
  assert.match(
    script,
    /map\(select\(\.event == "push" or \.event == "workflow_dispatch"\)\)/,
    'the push_dispatch_jq projection must keep its event filter: it selects push and workflow_dispatch runs and drops pull_request_target, so the burst arm (list-runs) and this arm partition the startup_failure space without double-counting',
  );
});
