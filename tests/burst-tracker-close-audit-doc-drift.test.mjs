import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the doc half of the #1238 folded finding (the port of
// console-kb's specs 8 and 9): the patrol's clean-window resolution,
// its outcome record, and the close audit must stay wired into
// .github/workflows/startup-failure-patrol.yml, and the runbook must
// keep documenting the tracker's close condition the wiring serves.
// Before this landed, the close condition's second half ("a patrol
// window reports a clean pass") had no detector - every post-list
// step was gated on run_count != '0', so on a clean window the patrol
// went green and silent exactly when the tracker needed its
// all-clear - and the collateral-close war of 2026-12-08 (28 closes
// on the #1238 chain) had no observer of the close contract. These
// tests pin the wired state so it cannot slide back unnoticed, the
// same shape tests/scheduled-workflow-liveness-doc-drift.test.mjs
// holds for the liveness job.
const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/incident-class.md', import.meta.url),
  'utf8',
);
const workflow = readFileSync(
  new URL('../.github/workflows/startup-failure-patrol.yml', import.meta.url),
  'utf8',
);
const script = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);

test('the patrol script ships the modes the wiring invokes', () => {
  assert.match(
    script,
    /clean-window-body\)/,
    'the patrol script must keep the clean-window-body mode; the workflow step and the runbook both name it',
  );
  assert.match(
    script,
    /patrol-summary\)/,
    'the patrol script must keep the patrol-summary mode; the outcome-record step invokes it',
  );
  assert.match(
    script,
    /audit-tracker-closes\)/,
    'the patrol script must keep the audit-tracker-closes mode; the close-audit step invokes it',
  );
});

test('the clean-window resolution step stays wired', () => {
  assert.match(
    workflow,
    /- name: Comment clean window on open tracker/,
    'startup-failure-patrol.yml must keep the clean-window comment step (the tracker close condition\'s second half has no other detector)',
  );
  assert.match(
    workflow,
    /startup_failure_patrol\.sh clean-window-body/,
    'the clean-window step must render its body through the tested clean-window-body mode, not inline markdown',
  );
  assert.match(
    workflow,
    /if: steps\.list\.outputs\.run_count == '0'/,
    'the clean-window step must stay gated on a clean window (run_count == 0)',
  );
});

test('the outcome record step stays wired on every exit path', () => {
  assert.match(
    workflow,
    /- name: Write patrol outcome record/,
    'startup-failure-patrol.yml must keep the outcome-record step',
  );
  assert.match(
    workflow,
    /PATROL_STATUS: \$\{\{ steps\.list\.outcome == 'success' && \(steps\.list\.outputs\.run_count == '0' && 'pass' \|\| 'burst'\) \|\| 'query_error' \}\}/,
    'PATROL_STATUS must key on the list step\'s outcome, not its count: keying on the count alone is exactly how a failed query reads as a clean window',
  );
  assert.match(
    workflow,
    /RUN_COUNT: \$\{\{ steps\.list\.outputs\.run_count \|\| 'unknown' \}\}/,
    'RUN_COUNT must fall back to the literal unknown so a dead query can never be read as a clean zero',
  );
});

test('the close-audit step stays wired after the outcome record', () => {
  assert.match(
    workflow,
    /- name: Audit closed burst trackers/,
    'startup-failure-patrol.yml must keep the close-audit step (the collateral-close class has no other observer)',
  );
  const recordIdx = workflow.indexOf('- name: Write patrol outcome record');
  const auditIdx = workflow.indexOf('- name: Audit closed burst trackers');
  assert.ok(
    recordIdx !== -1 && auditIdx !== -1 && auditIdx > recordIdx,
    'the audit step must run after the outcome-record step (the record must exist on every path the audit shares)',
  );
});

test('the runbook documents the close condition and its human-closes rule', () => {
  const section = runbook.split(
    '### Closing the loop: the tracker\'s close condition',
    2,
  )[1]?.split('\n### ', 1)[0];
  assert.ok(
    section,
    'the runbook must keep the Closing the loop section (the durable home of the tracker\'s close condition)',
  );
  assert.match(
    section,
    /stays open until TWO conditions/,
    'the close condition must name both halves: the burst clears AND a patrol window reports a clean pass',
  );
  assert.match(
    section,
    /ending an\nincident stays a human act|ending an incident stays a human act/,
    'the human-closes rule must stay: the patrol renders the all-clear, a maintainer closes the tracker',
  );
  assert.match(
    section,
    /audit-tracker-closes/,
    'the section must name the audit mode as the close-event observer',
  );
});

test('the all-clear heading is one constant shared by both modes', () => {
  // The cross-mode contract: the heading the clean-window-body mode
  // renders is the heading the audit accepts as the only compliant
  // close evidence. Two literals would drift apart silently, making
  // every compliant close read as a violation (the console-kb
  // CLEAN_WINDOW_HEADING lesson).
  assert.ok(
    !script.includes('## Clean window: pull_request_target startup_failure burst\n') ||
      script.match(/CLEAN_WINDOW_HEADING="## Clean window: pull_request_target startup_failure burst"/),
    'the all-clear heading must live in the CLEAN_WINDOW_HEADING constant, not as loose literals',
  );
  assert.match(
    script,
    /BURST_TRACKER_TITLE="Workflow failure: pull_request_target startup_failure burst"/,
    'the tracker title must stay the single dedup/audit key',
  );
});

test('the audit refuses a possibly-truncated comment page', () => {
  // console-kb #4118's contract, landed there as #4119 and carried by
  // this port: a per-tracker comment read that comes back exactly
  // full can hold the all-clear past page 1, so the audit must fail
  // loudly on it instead of judging the close on a partial read. The
  // doc block on COMMENTS_PAGE_SIZE states the rule; these pins hold
  // the code to it.
  assert.match(
    script,
    /COMMENTS_PAGE_SIZE=100/,
    'the audit must carry the COMMENTS_PAGE_SIZE constant the refusal compares against',
  );
  assert.match(
    script,
    /comment timeline for #\$\{tracker_number\} possibly truncated/,
    'the audit must fail loudly (exit 1) on a full comment page, naming the tracker it refused to judge',
  );
  assert.match(
    script,
    /comments\?per_page=\$\{COMMENTS_PAGE_SIZE\}/,
    'the comment read must use the COMMENTS_PAGE_SIZE constant, not a loose 100 that can drift from the refusal',
  );
  assert.match(
    runbook,
    /refused rather than judged/,
    'the runbook must record the full-page refusal so a responder reading a red audit knows the timeline needs a by-hand walk',
  );
});

test('the audit classifies by closer: a human close is its own evidence (issue #1262)', () => {
  // The #1262 finding: the burst can end with the tracker already
  // closed by a human's root-cause fix (the 2026-12-09 owner close of
  // #1238 after policy 28093), which can never carry the all-clear -
  // select-tracker searches open issues only, so the closed tracker
  // cannot receive the comment the old audit demanded. These pins
  // hold the classification: the listing projection carries the
  // closer, a User close audits OK without the all-clear, and the
  // all-clear requirement stays on bot/unknown closes (the class
  // every collateral close belongs to).
  assert.match(
    script,
    /closer: \(\.closed_by\.type \/\/ "unknown"\)/,
    'the listing projection must carry closed_by.type, the evidence-class discriminator the #1262 classification keys on',
  );
  assert.match(
    script,
    /tracker_closer/,
    'the tsv parse must read the closer field into tracker_closer',
  );
  assert.match(
    script,
    /if \[ "\$tracker_closer" = "User" \]/,
    'the human-close arm must key on the exact User closer type',
  );
  assert.match(
    script,
    /OK - closed by a human/,
    'a human close must audit OK with a reason naming its evidence class',
  );
  // The guard against widening: the violation line names the closer,
  // so a bot close without the all-clear stays a violation and an
  // unknown closer never inherits the human class by absence.
  assert.match(
    script,
    /VIOLATION - closed by \$\{tracker_closer\} with no clean-window all-clear/,
    'the violation line must name the closer class it judged',
  );
});

test('the runbook records the human-close evidence class (issue #1262)', () => {
  // The doc half of #1262: the runbook's audit paragraph must state
  // the two evidence classes, so a responder reading an audit line
  // ("OK - closed by a human") knows why no all-clear was demanded,
  // and a responder reading a VIOLATION knows it applies to bot
  // closes only. Without the record the next reader assumes the
  // original single-evidence contract still holds.
  const section = runbook.split(
    '### Closing the loop: the tracker\'s close condition',
    2,
  )[1]?.split('\n### ', 1)[0];
  assert.ok(
    section,
    'the Closing the loop section must exist (checked by the sibling test; kept here for the section slice)',
  );
  assert.match(
    section,
    /A human close is its own evidence class/,
    'the runbook must carry the #1262 human-close evidence-class paragraph',
  );
  assert.match(
    section,
    /only evidence the close contract accepts \*\*from a bot close\*\*/,
    'the all-clear sentence must scope its requirement to bot closes, not all closes',
  );
  assert.match(
    section,
    /searches OPEN issues only/,
    'the runbook must record WHY a closed tracker can never receive the all-clear (the mechanism behind #1262)',
  );
});
