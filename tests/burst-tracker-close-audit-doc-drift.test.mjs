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
  // hold the classification: the events projection carries each
  // close's own actor, a User close audits OK without the all-clear,
  // and the all-clear requirement stays on bot/unknown closes (the
  // class every collateral close belongs to).
  assert.match(
    script,
    /actor: \(if \.actor == null then null else \{type: \.actor\.type\} end\)/,
    'the events projection must carry each close event\'s actor.type, the evidence-class discriminator the #1262 classification keys on (per close, not per finally-closed tracker)',
  );
  assert.match(
    script,
    /close_actor/,
    'the events tsv parse must read the close\'s actor into close_actor',
  );
  assert.match(
    script,
    /if \[ "\$close_actor" = "User" \]/,
    'the human-close arm must key on the exact User actor type, per close event',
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
    /VIOLATION - closed by \$\{close_actor\} with no clean-window all-clear/,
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

test('the audit judges every close a tracker\'s history carries (the console-kb #4131 / mcp #1533 contract)', () => {
  // The under-judging this port fixes: a collateral-closed tracker
  // that a lane reopens returns to state=open, vanishes from a
  // closed-only listing, and takes its past closes with it, while
  // the events endpoint still carries every one of them. Measured
  // live 2026-12-13: the finally-closed-only read reported 2
  // violations over 5 trackers while the chain's event history held
  // 45 collateral bot closes. These pins hold the per-close contract
  // to the script's real shape: both listing states walked, the
  // events read, one verdict per close event, and the record's
  // closes field keeping "N trackers, M closes" distinguishable.
  assert.match(
    script,
    /walk_state closed/,
    'the audit must walk the closed-state listing (the finally-closed trackers)',
  );
  assert.match(
    script,
    /walk_state open/,
    'the audit must walk the open-state listing beside the closed one: a reopened tracker carries its past closes as violations the closed-only walk cannot see (the #4131 contract)',
  );
  assert.match(
    script,
    /issues\/\$\{tracker_number\}\/events\?per_page=\$\{EVENTS_PAGE_SIZE\}&page=\$\{events_page\}/,
    'the audit must read each tracker\'s close-event history, paged with the EVENTS_PAGE_SIZE constant',
  );
  assert.match(
    script,
    /EVENTS_PAGE_CAP=20/,
    'the events walk must carry a loud page cap: a missed close event is a missed verdict',
  );
  assert.match(
    script,
    /closes_judged=\$\(\(closes_judged \+ 1\)\)/,
    'the per-close loop must count every close it judges (the closes field\'s source)',
  );
  assert.match(
    script,
    /"closes":%s/,
    'the record must carry the closes field: without it "N trackers, N closes" reads as complete over an under-judged window',
  );
  assert.match(
    script,
    /grep -qxF "\$tracker_number" <<< "\$seen_numbers"/,
    'the per-tracker dedup between the two listing walks must key on the exact number, so a tracker appearing in both listings is judged once',
  );
  // The fallback polarity: a closed tracker with no readable close
  // events is still judged once (finally-closed verdicts cannot
  // silently disappear); an open tracker with none is compliant by
  // being open.
  assert.match(
    script,
    /if \[ "\$tracker_state" != "closed" \]; then\s*\n\s*continue/,
    'an open tracker with no close events has nothing to judge: the reopen is the remediation, not the violation',
  );
});

test('the runbook records the per-close-event contract', () => {
  // The doc half: a responder reading "trackers: 5, closes: 48,
  // violations: 45" in a patrol record must find the paragraph that
  // explains why closes exceeds trackers and why a reopened
  // tracker's past closes are judged at all. Without it the next
  // reader assumes the finally-closed-only contract and reads the
  // violation count as a bug.
  const section = runbook.split(
    '### Closing the loop: the tracker\'s close condition',
    2,
  )[1]?.split('\n### ', 1)[0];
  assert.ok(
    section,
    'the Closing the loop section must exist',
  );
  assert.match(
    section,
    /judges every close a tracker's history carries/,
    'the runbook must carry the per-close-event paragraph (the #4131 contract port)',
  );
  assert.match(
    section,
    /one verdict per close event/,
    'the runbook must state the per-close verdict rule in those words',
  );
  assert.match(
    section,
    /walks an\s+open-state listing beside the closed one/,
    'the runbook must record the open-state walk: the mechanism that sees a reopened tracker\'s past closes',
  );
  assert.match(
    section,
    /N trackers, M closes/,
    'the runbook must explain the record\'s closes field and what it distinguishes',
  );
});
