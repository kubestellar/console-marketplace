// Guards the by-design-red exception doc (issue #1471, the 2026-12-19
// #1469/#1470 first firing): the failure monitor
// (workflow-failure-issue.yml) watches `Startup Failure Patrol` on
// `conclusion == 'failure'`, but the patrol's detection-success path IS
// a red run - its three detector alarm steps (`Check for stuck queued
// runs`, `Check for merges no check ever ran for`, `Check for
// event-caller startup failures`) file their class tracker and then
// exit 1 by design ("so a detected window reds the patrol job"), so
// every real detection also raised the monitor's false alarm - a
// fresh `Workflow failure: Startup Failure Patrol` twin when none was
// open (the monitor dedups by exact title before filing, so a
// back-to-back detected window instead commented `Still failing` on
// the still-open twin), with the close-on-recovery arm closing each
// twin as a false all-clear on the next green patrol run. The
// workflow-side fix (dropping the by-design exit 1, issue #1471's
// option 1) has landed on this branch: the suite now holds the PAIRED
// state - the two runbook surfaces must describe the workflow's real
// exit contract, and the detector-classes sections below with it, so
// a triager landing on a patrol run (or its Actions tab) can tell a
// detected window from a broken patrol from the repo itself.
//
// Both directions (the family's standard shape, from the
// merged-fork-unvalidated and event-caller wiring suites): while the
// patrol workflow keeps the exit-1 alarm-step contract, the doc
// surfaces must keep the exception wording; the moment a workflows
// lane drops the by-design exit 1 (the #1471 fix), these same pins
// fail until the wording flips in the same change - so neither half
// can silently drift from the other.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/runbook.md', import.meta.url),
  'utf8',
);
const incidentClass = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/incident-class.md', import.meta.url),
  'utf8',
);
const patrolWorkflow = readFileSync(
  new URL('../.github/workflows/startup-failure-patrol.yml', import.meta.url),
  'utf8',
);

// The three alarm steps whose exit-1-by-design contract is the false
// twin's mechanism. The names are the workflow's own step names, so a
// rename fails here first rather than silently unpinning the doc.
const ALARM_STEPS = [
  'Check for stuck queued runs',
  'Check for merges no check ever ran for',
  'Check for event-caller startup failures',
];

// The step bodies' executed (non-comment) lines: the exit 1 the doc
// names must sit in an executed line of the step it reddens.
function executedLines(text) {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

// One alarm step's step block, from its `- name: <step>` line to the
// next `- name:`/`- uses:` line at the same indent (the suite's
// standard block slicer; steps are indented exactly six spaces).
function stepBlock(workflowText, stepName) {
  const lines = workflowText.split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  if (start < 0) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^      (- name:|- uses:)/.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

// The by-design exit contract is live when every alarm step still
// carries an executed `exit 1` after its filing branch. This is the
// state the doc's exception wording is anchored to; the #1471
// workflow fix flips it, and the doc arms below flip with it.
const exitContractLive = ALARM_STEPS.every((step) => {
  const block = stepBlock(patrolWorkflow, step);
  return (
    block.length > 0 &&
    executedLines(block).some((line) => line.trim() === 'exit 1')
  );
});

test('the patrol workflow still carries the three alarm steps this doc names', () => {
  // The guard on the guard: the exit-contract derivation reads the
  // steps by name; a step that no longer exists must fail here
  // loudly (renamed, merged or split) rather than making the
  // exit-contract arm below vacuously green.
  for (const step of ALARM_STEPS) {
    assert.ok(
      stepBlock(patrolWorkflow, step).length > 0,
      `startup-failure-patrol.yml no longer carries the step "${step}" this suite keys on; update ALARM_STEPS in the same change (a renamed alarm step must keep its by-design exit contract or flip the doc arms below with it)`,
    );
  }
});

test('the runbook patrol row states the by-design-red exception while the exit contract stands', () => {
  if (!exitContractLive) return; // the #1471 fix landed; the flipped arms below own the wording
  const row = runbook
    .split('\n')
    .find((line) => line.startsWith('| `startup-failure-patrol.yml` |'));
  assert.ok(
    row,
    'the Detecting a Failure Today table must keep its startup-failure-patrol.yml row: the watch documentation and its by-design-red exception live there',
  );
  assert.match(
    row,
    /cannot tell a detected window from a broken patrol/,
    'the runbook patrol row states the monitor watches `Startup Failure Patrol` but does not name the by-design-red exception (issue #1471): a triager landing on a false `Workflow failure: Startup Failure Patrol` twin has no in-repo explanation while the patrol workflow keeps its exit-1 alarm steps',
  );
  assert.match(
    row,
    /`exit 1` by design/,
    "the exception must keep naming the alarm steps' exit-1-by-design contract - the mechanism is the sentence's load-bearing why",
  );
  assert.match(
    row,
    /#1471/,
    'the exception must cite issue #1471 (the finding that carries the workflow-side fix and the live evidence)',
  );
  assert.match(
    row,
    /STARTUP_FAILURE_PATROL_SUMMARY/,
    "the exception must point the triager at the run's own outcome record: `status: pass` with a detected window leg is the patrol succeeding, and that is the tell that separates a false twin from a broken patrol",
  );
});

test('the incident-class watch paragraph states the same exception', () => {
  if (!exitContractLive) return;
  const para = incidentClass.split('`workflow-failure-issue.yml` watches', 2)[1]?.split('\n\n', 1)[0] ?? '';
  assert.ok(
    para.length > 0,
    'the incident-class page must keep its `workflow-failure-issue.yml` watches paragraph: the SLO 12 coverage statement and its exception live there',
  );
  assert.match(
    para,
    /false-positive shape/,
    'the incident-class watch paragraph must name the false-positive shape (issue #1471): the SLO 12 coverage sentence without it reads as "a red patrol is always a broken patrol", which the three alarm steps make false on every detected window',
  );
  assert.match(
    para,
    /#1471/,
    'the incident-class exception must cite issue #1471',
  );
});

test('a landed exit-contract flip takes the exception wording with it', () => {
  // The mirror arm: once a workflows lane drops the by-design exit 1
  // (the #1471 fix), no doc surface may still tell a triager that a
  // detected window reds the patrol - the sentence would describe a
  // mechanism the workflow no longer carries, and the false twin it
  // warns about can no longer fire. The arms above no-op in that
  // state; this one owns the flip.
  //
  // The alternation must match each surface's real wording, not a
  // paraphrase of it: the runbook row writes the mechanism as
  // "`exit 1` by design" (backticked) while incident-class.md writes
  // "exit 1 by design" (plain) plus its "false-positive shape on the
  // patrol's detection path" phrasing, and the row's stale-after-flip
  // claims ("cannot tell a detected window from a broken patrol",
  // "reds the patrol job") are separate sentences from the exit-1
  // clause. Matching only one surface's phrasing left the other
  // surface's stale wording invisible to this arm (the review finding
  // on this PR): each alternative below is verified to occur verbatim
  // in the surface it guards. "reds the job" is its own alternative,
  // not a prefix overlap: incident-class.md's stuck-window how-to-read
  // paragraph wrote the contract as "the stuck step reds the job" -
  // neither "reds the patrol job" nor any exit-1 clause matched that
  // sentence, so it stayed invisible to every arm until the same
  // review round flagged it (regex alternation matches literal
  // substrings; "reds the job" does not occur inside "reds the
  // patrol job").
  if (exitContractLive) return;
  for (const [label, text] of [
    ['runbook.md', runbook],
    ['incident-class.md', incidentClass],
  ]) {
    assert.doesNotMatch(
      text,
    /exit 1 by design|`exit 1` by design|cannot tell a detected window from a broken patrol|reds the patrol job|reds the job|twin 30 seconds later|false-positive shape on the patrol's detection path/,
      `${label} still carries the by-design-red exception wording but startup-failure-patrol.yml no longer exits 1 on its alarm steps (the #1471 fix landed): flip the exception wording in the same change so the docs describe the workflow's real exit contract`,
    );
  }
});

test('the doc exception cannot outlive the alarm steps it names', () => {
  // The direct honesty arm (the merged-fork suite's shape): the three
  // step names the doc carries must be the workflow's real step
  // names, so a rename that misses the doc reddens here rather than
  // leaving the exception pointing at steps that no longer exist.
  if (!exitContractLive) return;
  for (const step of ALARM_STEPS) {
    for (const [label, text] of [
      ['runbook.md', runbook],
      ['incident-class.md', incidentClass],
    ]) {
      // incident-class names the mechanism in prose without the step
      // list; only the runbook row carries the step names.
      if (label === 'incident-class.md') continue;
      assert.ok(
        text.includes(`\`${step}\``),
        `runbook.md's by-design-red exception must keep naming the alarm step "${step}" it documents; a step rename must update the doc in the same change`,
      );
    }
  }
});

// ── detector-classes.md's three exit-contract statements (the review
// finding on this PR): the stuck-queued, merged-without-validation and
// event-caller sections each document their alarm step's exit
// behavior, and before issue #1471's fix they stated the red-the-job
// contract ("exits 1 so a detected ... reds the patrol job") with no
// false-twin note and no gate forcing their flip. The workflow-side
// flip retires the exit-1-by-design contract; these arms hold the
// three statements to the workflow's real exit state in both
// directions, the same shape the runbook/incident-class arms above
// hold, so a future re-introduction of the by-design exit 1 (or a
// flip that misses one of the three sections) reddens here instead of
// leaving a section describing a contract the workflow no longer
// carries.
const detectorClasses = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/detector-classes.md', import.meta.url),
  'utf8',
);

const DETECTOR_SECTIONS = [
  ['stuck-queued', '## A run that starts but never leaves `queued` (stuck-queued class)'],
  ['merged-without-validation', '## A merge no check ever ran for (merged-without-validation class)'],
  ['event-caller', '## An event-triggered workflow failing at startup (event-caller class)'],
];

function detectorSection(heading) {
  return (
    detectorClasses.split(heading, 2)[1]?.split('\n## ', 1)[0] ?? ''
  );
}

test('detector-classes keeps its three detector sections', () => {
  // The guard on the guard: the exit-contract derivation below reads
  // the sections by heading; a renamed heading must fail here loudly
  // rather than making the exit-contract arms vacuously green.
  for (const [label, heading] of DETECTOR_SECTIONS) {
    assert.ok(
      detectorSection(heading).length > 0,
      `detector-classes.md must keep its "${heading}" section: the ${label} alarm step's exit-contract statement lives there`,
    );
  }
});

test("the three detector sections' exit-contract statements follow the workflow's exit contract", () => {
  for (const [label, heading] of DETECTOR_SECTIONS) {
    const section = detectorSection(heading).replace(/\s+/g, ' ');
    if (exitContractLive) {
      // The pre-#1471 state: each section must state the by-design
      // red, so a triager landing on a false twin has the in-repo
      // explanation there too.
      assert.match(
        section,
        /exit(?:s|ing) 1 so a detected (zombie |window )?reds the patrol job/,
        `the ${label} section must state its alarm step's exit-1-by-design contract while startup-failure-patrol.yml keeps it: the mechanism behind the false-twin shape (issue #1471) is that sentence's load-bearing why`,
      );
    } else {
      // The #1471 landed state: the three statements must have
      // flipped; a section still claiming a detected window reds the
      // job describes a contract the workflow no longer carries.
      assert.doesNotMatch(
        section,
        /exit(?:s|ing) 1 so a detected (zombie |window )?reds the patrol job/,
        `the ${label} section still states its alarm step exits 1 so a detected window reds the patrol job, but startup-failure-patrol.yml no longer exits 1 on its alarm steps (the #1471 fix landed): flip the section's exit-contract statement in the same change`,
      );
      assert.match(
        section,
        /issue #1471's fix retired the exit-1-by-design contract/,
        `the ${label} section must state the exit-0 contract with its #1471 citation (a detected window is a green run whose record legs carry it) now the by-design exit 1 is retired`,
      );
    }
  }
});
