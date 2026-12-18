// Guards the recovery half of the event-caller tracker's close contract
// (issue #1446, the #1238 recovery-gap class on the fourth window): the
// runbook's triage step 3 names "the same all-clear contract the burst
// trackers carry", but no workflow step can satisfy it for this tracker -
// the patrol's only all-clear step (`Comment clean window on open
// tracker`) is gated on the burst window's run_count, searches the burst
// dedup title, and renders the burst CLEAN_WINDOW_HEADING, so it can
// neither select the event-caller tracker nor attest this class's window.
// The script half of the fix landed with this suite (the
// event-caller-clean-window-body mode); the workflow half - a `Comment
// clean event-caller window` step - is specified in issue #1446 for a
// workflows-permission lane or a human.
//
// Both directions, the wiring-drift family's shape (stuck-queued,
// funnel-guard, registry-drift-summary): while no executed line of
// startup-failure-patrol.yml invokes event-caller-clean-window-body, the
// runbook's recovery-half paragraph and triage note must say the
// all-clear is BY HAND (a reader who assumes a daily all-clear exists
// skips the manual step and the tracker waits forever); once the step
// lands, these same pins fail until the runbook flips to the wired state
// in the same change. The mode itself must also stay shipped and
// burst-distinct: a mode whose heading drifts onto the burst
// CLEAN_WINDOW_HEADING would let a maintainer close this tracker on
// evidence about a different class.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPatrolScript } from './patrol_script_text.mjs';
import test from 'node:test';

const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/detector-classes.md', import.meta.url),
  'utf8',
);
const script = readPatrolScript();
const dispatcher = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);
const workflow = readFileSync(
  new URL('../.github/workflows/startup-failure-patrol.yml', import.meta.url),
  'utf8',
);

// The event-caller section: everything between the class heading and the
// next class heading, so a rename fails loudly here first.
const eventCallerSection = () =>
  runbook.split(
    '## An event-triggered workflow failing at startup (event-caller class)',
    2,
  )[1]?.split('\n## ', 1)[0];

// A non-comment executed invocation of the mode in the workflow: a
// comment mentioning the mode does not wire it (the family's standard
// keying).
const wiredInWorkflow = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('event-caller-clean-window-body'));

// ── The script half stays shipped and dispatchable ──

test('the patrol script ships the event-caller-clean-window-body mode', () => {
  assert.match(
    script,
    /event-caller-clean-window-body\)/,
    'the patrol script must keep the event-caller-clean-window-body mode; the runbook\'s recovery-half paragraph and triage step 3 name it as this class\'s all-clear renderer',
  );
  // The dispatcher's unknown-mode error string must name it too (the
  // mode-registry derivation gate holds the arm/error/suite lockstep,
  // this pin holds the name for a reader of the runbook's by-hand
  // command).
  assert.match(
    dispatcher,
    /event-caller-failure-count\|event-caller-clean-window-body\)/,
    'the unknown-mode error string must name event-caller-clean-window-body beside event-caller-failure-count',
  );
});

test('the mode renders this class\'s heading, never the burst heading', () => {
  // The heading is the evidence class the close contract accepts; the
  // burst heading names the pull_request_target burst, so a body that
  // carries it attests the wrong class.
  assert.match(
    script,
    /## Clean window: event-triggered workflow failing at startup/,
    'the mode must keep its class-specific heading; the burst CLEAN_WINDOW_HEADING cannot serve this tracker',
  );
  // The rendered heading must not be the burst heading string: extract
  // the mode file's printf and pin it against the burst constant.
  const burstHeading = script.match(
    /CLEAN_WINDOW_HEADING="## Clean window: pull_request_target startup_failure burst"/,
  );
  assert.ok(
    burstHeading,
    'the burst CLEAN_WINDOW_HEADING constant must stay in patrol_lib.sh (the burst all-clear reads it)',
  );
  const modeFile = readFileSync(
    new URL('../scripts/patrol-modes/event-caller-clean-window-body.sh', import.meta.url),
    'utf8',
  );
  // The heading pins scope to executed lines (printf bodies): the
  // header comments explain the burst-distinctness in prose, so only
  // what the mode actually renders is pinned.
  const modeExecuted = modeFile
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
  assert.doesNotMatch(
    modeExecuted,
    /pull_request_target startup_failure burst/,
    'the event-caller clean-window body must never carry the burst heading text: a maintainer closing this tracker on burst evidence closes it on a comment about a different class',
  );
  assert.doesNotMatch(
    modeExecuted,
    /CLEAN_WINDOW_HEADING/,
    'the mode must not read the burst constant: the two headings are evidence for two different tracker classes',
  );
});

test('the mode keys its window on the arm\'s own constant', () => {
  const modeFile = readFileSync(
    new URL('../scripts/patrol-modes/event-caller-clean-window-body.sh', import.meta.url),
    'utf8',
  );
  assert.match(
    modeFile,
    /EVENT_CALLER_WINDOW_HOURS:-26/,
    'the all-clear body must read EVENT_CALLER_WINDOW_HOURS (the arm\'s own window constant), never the burst LOOKBACK_HOURS: the all-clear attests the window the arm actually measured',
  );
  // Scope to executed lines: the header comments explain the split in
  // prose (naming lookback_hours as the thing NOT read), so only the
  // non-comment body is pinned.
  const executedLines = modeFile
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
  assert.doesNotMatch(
    executedLines,
    /lookback_hours/,
    'the mode must not read the burst lookback_hours variable',
  );
});

test('the regression suite exercises the mode', () => {
  const suite = [
    readFileSync(
      new URL('../scripts/test_startup_failure_patrol.sh', import.meta.url),
      'utf8',
    ),
    ...readFileSync(
      new URL('../scripts/patrol-suite/event-caller-clean-window-body.test.sh', import.meta.url),
      'utf8',
    ).length
      ? [readFileSync(
          new URL('../scripts/patrol-suite/event-caller-clean-window-body.test.sh', import.meta.url),
          'utf8',
        )]
      : [],
  ].join('\n');
  assert.match(
    suite,
    /event-caller-clean-window-body/,
    'the flat suite must exercise the mode (the mode-registry derivation gate holds this too; this pin keeps the section beside the mode it tests)',
  );
});

// ── The runbook states whichever state is true (the both-directions core) ──

test('the runbook documents the recovery half with its landed script half', () => {
  const section = eventCallerSection();
  assert.ok(section, 'the event-caller section must exist');
  assert.match(
    section,
    /event-caller-clean-window-body/,
    'the event-caller section must name the event-caller-clean-window-body mode as this class\'s all-clear renderer (issue #1446\'s script half)',
  );
});

test('the recovery state matches the wiring, in both directions', () => {
  const section = eventCallerSection();
  assert.ok(section, 'the event-caller section must exist');
  if (!wiredInWorkflow()) {
    // Unwired: the all-clear is by hand, and the runbook must say so.
    assert.match(
      section.replace(/\s+/g, ' '),
      /the all-clear is posted by hand until the workflow half lands/,
      'while startup-failure-patrol.yml invokes no event-caller-clean-window-body, the triage step must say the all-clear is by hand: a reader who assumes a daily all-clear exists skips the manual step and the tracker waits forever',
    );
    assert.match(
      section.replace(/\s+/g, ' '),
      /Recovery half \(script half landed, issue[\s\S]*?the workflow half waits on a workflows-permission lane or a human\)/,
      'the recovery-half paragraph must state the split state: script half landed, workflow half waiting',
    );
  } else {
    // Wired: the by-hand caveat must be gone.
    assert.doesNotMatch(
      section,
      /by hand until the workflow half lands/,
      'startup-failure-patrol.yml now invokes event-caller-clean-window-body but the runbook still says the all-clear is by hand; flip the triage note, the recovery-half paragraph and this pin in the wiring PR',
    );
    assert.match(
      section.replace(/\s+/g, ' '),
      /Comment clean event-caller window/,
      'the recovery-half paragraph must name the landed step while the workflow invokes the mode',
    );
  }
});

test('the workflow half, when wired, carries the measured-clean gate', () => {
  if (!wiredInWorkflow()) return;
  // The gate must be the measured clean window (count == 0), never a
  // bare outcome: the alarm step exits 0 on both clean and detected
  // windows, so the outcome alone cannot distinguish them.
  const idx = workflow.split('\n').findIndex((line) =>
    line.includes('startup_failure_patrol.sh event-caller-clean-window-body'),
  );
  assert.ok(idx >= 0, 'the executed event-caller-clean-window-body run line must exist');
  const before = workflow.slice(0, workflow.split('\n').slice(0, idx + 1).join('\n').length);
  assert.match(
    before,
    /steps\.event-caller\.outputs\.count == '0'/,
    "the clean-event-caller-window step must gate on the measured clean window (steps.event-caller.outputs.count == '0'), never a bare outcome: the alarm step exits 0 on both clean and detected windows",
  );
  assert.match(
    before,
    /if: always\(\) && steps\.event-caller\.outcome == 'success'/,
    "the clean-event-caller-window step must keep the console guard shape so a burst-arm failure above it cannot skip the all-clear while a dead event-caller query still skips it honestly",
  );
});
