// The checked_count leg's drift pin (issue #1529, the scope-blind
// all-clear class): the funnel record's measurement-scope leg - the
// number of help-wanted entries the check step actually queried - is
// held to the tree in BOTH directions, the same shape every
// measurement-leg landing in this family carried (STUCK_RUN_COUNT,
// UNVALIDATED_RUN_COUNT, EVENT_CALLER_RUN_COUNT).
//
// What happened without it: since 2026-12-13 the registry has held
// zero help-wanted entries, so every nightly funnel run selected an
// empty set, queried the Issues API zero times, and still printed
// FUNNEL_SUMMARY: {"level":"info","status":"pass","stale_count":"0",
// "action":"none",...} - byte-identical to a measured-clean window
// over live trackers AND to a silently-broken selection. The stranded
// telemetry fold on the dedupe checklist (#1507's "Folded findings
// stranded without an issue" row) carried the spec; this suite is the
// pin that lands with it.
//
// The pin has three sides, each derived from the tree it describes:
//
//   1. the script side: check-issue-urls prints its checked_count=<n>
//      line after the successful walk only (the dead-check arms exit
//      before it), and funnel-summary reads FUNNEL_CHECKED_COUNT with
//      the absent word "unknown" (never "0") and emits it between
//      stale_count and action in the record and the table;
//   2. the runbook side: the outcome-record subsection's key table
//      carries the row, the record line shows the leg, and the
//      workflow-half paragraph states the pending state with the
//      exact replacement a workflows-capable lane applies;
//   3. the workflow side: while no executed line of the funnel job
//      exports FUNNEL_CHECKED_COUNT, the runbook must say the workflow
//      half is pending; the day a workflows-permission lane lands the
//      export, the pending paragraph and this arm flip together (the
//      both-directions rule every wiring pin in this family carries).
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
const checkMode = readFileSync(
  new URL('../scripts/patrol-modes/check-issue-urls.sh', import.meta.url),
  'utf8',
);
const funnelMode = readFileSync(
  new URL('../scripts/patrol-modes/funnel-summary.sh', import.meta.url),
  'utf8',
);

// ── Side 1: the script half ──

test('check-issue-urls prints its selection-scope line after the successful walk', () => {
  // The count line is the measurement the record's leg binds; it must
  // stay printed by the mode, after the walk (never before a query can
  // fail), and its value must be the walk's own counter - incremented
  // only on the far side of each successful query.
  assert.match(
    checkMode,
    /checked_count=\$\(\(checked_count \+ 1\)\)/,
    'check-issue-urls must keep incrementing checked_count on the far side of each successful query: a count that includes unqueried entries would overstate the scope',
  );
  assert.match(
    checkMode,
    /printf 'checked_count=%s\\n' "\$checked_count"/,
    'check-issue-urls must keep printing its checked_count=<n> line (issue #1529): without it an empty selection prints nothing and the funnel record cannot name its scope',
  );
});

test('the count line prints only on the successful path', () => {
  // The dead-check arms (failed query, unparsable registry, missing
  // registry, off-shape issueUrl) all exit 1; the count line must sit
  // after the walk so none of them can print a checked-zero. The
  // regression suite exercises this (the no-count-line arms); this pin
  // holds the structural fact the suite's behavior depends on.
  const exitLines = checkMode
    .split('\n')
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => /^\s*exit 1\s*$/.test(line));
  const countLine = checkMode
    .split('\n')
    .findIndex((line) => line.includes("printf 'checked_count="));
  assert.ok(
    exitLines.length > 0,
    'check-issue-urls must keep its fatal arms (exit 1): the dead-check polarity is what keeps a dead check from reading as a checked-zero',
  );
  for (const { index } of exitLines) {
    assert.ok(
      countLine > index,
      'the checked_count line must print after every exit-1 arm in check-issue-urls: a dead check that exits 1 must never also print a count line (the dead-check arm of issue #1529)',
    );
  }
});

test('funnel-summary reads the scope leg with the absent word unknown', () => {
  // The absent-measurement rule every measurement leg carries: absent
  // means the literal unknown, never "0" - the workflow half that
  // exports FUNNEL_CHECKED_COUNT has not landed yet, and a clean zero
  // the record did not measure is exactly the scope-blind all-clear
  // this leg exists to prevent.
  assert.match(
    funnelMode,
    /checked_count="\$\{FUNNEL_CHECKED_COUNT:-unknown\}"/,
    'funnel-summary must read FUNNEL_CHECKED_COUNT with the "unknown" fallback: the absent word is never "0" (issue #1529\'s absent-measurement rule)',
  );
  assert.match(
    funnelMode,
    /"stale_count":"%s","checked_count":"%s","action":"%s"/,
    'the FUNNEL_SUMMARY record must carry the checked_count leg between stale_count and action (the measurement legs first, action last - the record family\'s shape)',
  );
  assert.match(
    funnelMode,
    /\| Checked trackers \| \$\{checked_count\} \|/,
    'the Summary-tab table must carry the Checked trackers row so a reader of the Actions tab sees the scope beside the verdict',
  );
});

test('the dispatcher contract block documents FUNNEL_CHECKED_COUNT', () => {
  // The #1489 lockstep site: the env-var contract block is derived
  // against the code by tests/patrol-env-var-contract-drift.test.mjs,
  // so the entry must name the read the mode performs - this arm is
  // the prose-level guard that the entry also says what the leg means
  // (the absent-measurement rule), which the derivation gate cannot
  // check.
  assert.match(
    script,
    /#   FUNNEL_CHECKED_COUNT - funnel-summary only: the check step's/,
    'the dispatcher\'s env-var contract block must document FUNNEL_CHECKED_COUNT with its meaning: an operator overriding it on a manual dispatch reads the contract block first (issue #1489\'s class)',
  );
  assert.match(
    script,
    /absent\s+means the literal "unknown", never "0"/,
    'the contract entry must state the absent-measurement rule for FUNNEL_CHECKED_COUNT: the absent word is never a clean zero',
  );
});

// ── Side 2: the runbook half ──

test('the outcome-record subsection documents the checked_count leg', () => {
  const subsection = runbook
    .split("### The funnel job's outcome record", 2)[1]
    ?.split('\n## ', 1)[0] ?? '';
  assert.ok(
    subsection.length > 0,
    'the outcome-record subsection must exist (the funnel-guard-wiring suite pins this too; both suites fail if the heading moves without a paired edit)',
  );
  assert.match(
    subsection,
    /\| `checked_count` \|/,
    'the key table must carry the checked_count row: a responder reading the record\'s shape from the runbook must find every leg (issue #1529)',
  );
  assert.match(
    subsection,
    /"checked_count":"5"/,
    'the record-line example must show the leg between stale_count and action, the shape a grepping reader finds in the job log',
  );
});

// ── Side 3: the workflow half, both directions ──

// A non-comment executed line that exports or binds
// FUNNEL_CHECKED_COUNT in the funnel job: the wiring-half detector.
const workflowHalfLanded = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('FUNNEL_CHECKED_COUNT'));

test('the runbook states the checked_count workflow-half state the workflow carries', () => {
  // The both-directions rule every wiring pin in this family holds:
  // while no executed line of the funnel job exports the binding, the
  // runbook must say the workflow half is pending (and carry the exact
  // replacement); the day a workflows-capable lane lands the export,
  // the pending paragraph must flip in the same change.
  const subsection = runbook
    .split("### The funnel job's outcome record", 2)[1]
    ?.split('\n## ', 1)[0] ?? '';
  if (!workflowHalfLanded()) {
    assert.match(
      subsection.replace(/\s+/g, ' '),
      /The `checked_count` leg's workflow half \(pending, issue \[#1529\]\(https:\/\/github\.com\/kubestellar\/console-marketplace\/issues\/1529\)\)/,
      'startup-failure-patrol.yml does not yet export FUNNEL_CHECKED_COUNT, so the outcome-record subsection must state the pending state (issue #1529): a reader must not expect a measured zero on live runs before the workflow half lands',
    );
    assert.match(
      subsection,
      /FUNNEL_CHECKED_COUNT: \$\{\{ env\.FUNNEL_CHECKED_COUNT \|\| 'unknown' \}\}/,
      'the pending paragraph must carry the exact two-line replacement a workflows-permission lane applies (the mechanical-landing rule every pending workflow half in this runbook follows)',
    );
  } else {
    assert.doesNotMatch(
      subsection.replace(/\s+/g, ' '),
      /The `checked_count` leg's workflow half \(pending, issue \[#1529\]\(https:\/\/github\.com\/kubestellar\/console-marketplace\/issues\/1529\)\)/,
      'startup-failure-patrol.yml now exports FUNNEL_CHECKED_COUNT, so the outcome-record subsection must flip its pending paragraph to the wired state in the same change (the both-directions rule, issue #1529)',
    );
  }
});
