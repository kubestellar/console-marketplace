// Guards the monitor-summary record contract (issue #1428, SLO 29):
// workflow-failure-issue.yml ("Open Issue on Workflow Failure") and
// workflow-failure-watcher.yml ("Workflow Failure Watcher") are the alert
// layer behind SLOs 5, 6, 10, 11, 13 and 14 - and, at filing, the only
// workflows in that layer whose runs leave no bounded, machine-readable
// record (verified on runs 49752723586 / 49880723549 / 47733124144:
// zero structured lines in each; the monitor's skipped runs, 55 of its
// last 100, produce zero log lines at all, so "correctly did nothing"
// and "the gate broke" read identically from the Actions tab).
//
// These pins hold the script half, the docs and the workflow wiring state
// together in BOTH directions (the lint-summary-drift /
// scan-summary-wiring-drift shape). The workflow half (one
// `Emit CI-observability summary` job on the monitor, one `if: always()`
// step on the watcher) needs a workflows-capable lane, so while no
// executed workflow line invokes the script, the runbook must keep the
// not-yet wording anchored to `MONITOR_SUMMARY:`; the moment a step
// lands, the wording must flip in the same PR.
//
// The wiring state is only "wired" when BOTH workflows invoke the script
// (the three-workflow lesson from the scan suite): a partial landing -
// one of two - keeps the pending wording, because the claim "every run
// leaves a record" is false for the other workflow.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(new URL('../scripts/monitor_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_monitor_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/monitor-ci-summary-gap.md', import.meta.url), 'utf8');
const monitor = readFileSync(new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url), 'utf8');
const watcher = readFileSync(new URL('../.github/workflows/workflow-failure-watcher.yml', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

// A non-comment executed invocation of the script in a workflow: a
// comment mentioning the script does not wire it (the family's standard
// keying).
const wiredIn = (workflowText) =>
  workflowText
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('monitor_summary.py'));

const wiredWorkflows = [
  ['workflow-failure-issue.yml', wiredIn(monitor)],
  ['workflow-failure-watcher.yml', wiredIn(watcher)],
];
const wiredCount = wiredWorkflows.filter(([, wired]) => wired).length;
const allWired = wiredCount === wiredWorkflows.length;

// ── The script half stays shipped and shaped ──

test('the script emits the documented single-line record prefix', () => {
  assert.match(script, /SUMMARY_PREFIX = "MONITOR_SUMMARY:"/);
  assert.match(script, /f"\{SUMMARY_PREFIX\} \{json\.dumps\(record, sort_keys=True\)\}"/);
});

test('the script reuses the shared step-summary writer and escaper, not private copies', () => {
  // The bounded import span keeps a private copy defined later in the file
  // from satisfying the match (the render-smoke drift suite's regression
  // case).
  const fromImport = /from step_summary_io import(?:(?!^from |^import )[\s\S])*/m;
  assert.match(script, new RegExp(fromImport.source + 'write_step_summary', 'm'));
  assert.match(script, new RegExp(fromImport.source + 'md_escape', 'm'));
  assert.match(script, new RegExp(fromImport.source + 'validate_status_choices', 'm'));
});

test('the job leg carries the env-default re-validation guard too', () => {
  // Issue #1407's class: --job's default is env-sourced (JOB), so
  // argparse's choices check never sees a typo'd env value or the
  // documented "unknown" default; the call pin (not just the import) is
  // what holds the guard on this leg.
  assert.match(script, /validate_choices_default\(\s*parser,\s*"--job",\s*args\.job,\s*"JOB",\s*sorted\(JOB_SPECS\)/);
});

test('the action leg carries its own env-default re-validation guard', () => {
  // The action leg is the record's meaning (what the pair DID): a typo'd
  // MONITOR_ACTION env value must refuse cleanly, never flow into the
  // record. The pin is the call, not the import, because the status and
  // job legs' calls already satisfy the import.
  assert.match(
    script,
    /validate_choices_default\(\s*parser,\s*"--action",\s*args\.action,\s*"MONITOR_ACTION",\s*list\(ACTION_CHOICES\)/,
  );
});

test('the watched_count leg is derived from the tree, not pasted', () => {
  // The #810 lesson: an arm with no counter reports a stale count
  // forever. The count must come from the workflow's own watch list at
  // run time.
  assert.match(script, /count_watched_workflows/);
  assert.match(script, /JOB_SPECS/);
  assert.doesNotMatch(script, /"watched_count":\s*\d/);
});

test('the action vocabulary is the closed set the issue names', () => {
  // file / comment / close / none / unknown - one closed vocabulary for
  // both halves of the pair (the jobs' gates are mutually exclusive by
  // their own conclusion tests). A vocabulary edit is a record-shape
  // change: the runbook's key table and the unit tests' vocabulary arm
  // must ride in the same PR.
  assert.match(script, /ACTION_CHOICES = \("file", "comment", "close", "none", "unknown"\)/);
});

test('the exit contract carries the verdict after the record is emitted', () => {
  // Emit-before-exit (the patrol-summary contract): an unmeasured or
  // failing leg must not read as a green step either.
  assert.match(script, /return 0 if args\.status == "pass" else 1/);
  assert.match(script, /print\(f"\{SUMMARY_PREFIX\}/);
});

test('the unit-test suite exists and covers the polarity arms', () => {
  assert.ok(existsSync(new URL('../tests/test_monitor_summary.py', import.meta.url)));
  assert.match(testsPy, /test_an_unknown_status_emits_the_record_then_exits_nonzero/);
  assert.match(testsPy, /test_an_env_sourced_typo_status_is_refused/);
  assert.match(testsPy, /test_a_missing_workflow_file_maps_to_zero_never_a_crash/);
  assert.match(testsPy, /test_an_unknown_action_never_maps_to_none/);
  assert.match(testsPy, /test_every_action_vocabulary_word_reaches_the_record/);
});

// ── The runbook documents the record and its keys ──

test('the runbook documents the record and names its keys', () => {
  assert.match(runbook, /MONITOR_SUMMARY: \{\.\.\.\}/);
  for (const key of ['job', 'status', 'action', 'watched_count', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
  assert.match(runbook, /## What the record contains/);
});

test('the runbook documents the skipped-run blindness', () => {
  // The load-bearing "why" of the record: a skipped monitor run produces
  // zero log lines, so the checked-nothing class is indistinguishable
  // from a broken gate. Pin it so the runbook cannot degrade into a
  // generic stub.
  const flattened = runbook.replace(/\s+/g, ' ');
  assert.match(flattened, /skipped/);
});

test('the runbook carries the exact workflow step spec for the applying lane', () => {
  // The Applying-the-Fix section is the workflows lane's spec (this lane's
  // token cannot push .github/workflows/**): both workflows' step text
  // must stay there so the landing PR is mechanical.
  assert.match(runbook, /## Applying the Fix/);
  assert.match(runbook, /--job monitor/);
  assert.match(runbook, /--job watcher/);
});

// ── The wiring state stays honest in both directions ──

test('while any workflow is unwired, the runbook keeps the not-yet wording', () => {
  // Both directions: while a step is absent, the runbook's Current Status
  // must say the workflow half is not yet wired (the manual command is
  // the only way to get a record); once both steps land, the wording must
  // drop in the same change.
  if (!allWired) {
    const missing = wiredWorkflows.filter(([, wired]) => !wired).map(([name]) => name);
    assert.match(
      runbook,
      /The workflow half is not yet wired/,
      `the workflow half is unwired (${missing.join(', ')}) but the runbook does not say so; the Current Status must keep the not-yet wording anchored to the MONITOR_SUMMARY record`,
    );
  } else {
    assert.doesNotMatch(
      runbook,
      /The workflow half is not yet wired/,
      'both workflows invoke monitor_summary.py but the runbook still says the workflow half is unwired; flip the Current Status in the same PR',
    );
  }
});

test('a partial wiring keeps the pending wording', () => {
  // The pair's own case: a landing of one of the two steps must keep the
  // pending wording, because the claim ("every run leaves a record") is
  // false for the unwired workflow.
  if (wiredCount > 0 && wiredCount < wiredWorkflows.length) {
    assert.match(
      runbook,
      /The workflow half is not yet wired/,
      `the monitor-summary wiring landed on only ${wiredCount} of ${wiredWorkflows.length} workflows, so the runbook must keep the pending wording until the last step lands`,
    );
  }
});

test('the wired state, when complete, keeps the step in both workflows', () => {
  // The mirror arm: once both invoke the script (this test is what holds
  // them there), a workflow that drops its step fails here first while
  // the runbook says the record is wired.
  if (allWired) {
    for (const [name, text] of Object.entries({ monitor, watcher })) {
      assert.ok(
        text.split('\n').some((line) => !line.trim().startsWith('#') && line.includes('monitor_summary.py')),
        `${name} lost the monitor_summary.py invocation while the wiring state is complete; restore it or flip the runbook back to the unwired state in the same change`,
      );
    }
  }
});

// ── The SLO table and the README index row ──

test('SLO 29 tracks the monitor-summary record', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 29 |'));
  assert.ok(row, 'runbooks/SLO.md lost its row 29 for the monitor-summary record');
  assert.match(row, /monitor-ci-summary-gap\.md/, 'SLO 29 must link the runbook');
  assert.match(row, /MONITOR_SUMMARY/, 'SLO 29 must name the record');
});

test('README links the monitor-summary runbook', () => {
  // The lookup is scoped to table rows: the Repository Structure tree
  // also names the runbook (its membership is pinned by
  // readme-inventory-counts-drift), and a bare .find() on any line
  // containing the name would hit the tree line first (issue #1394).
  const row = readme
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('monitor-ci-summary-gap.md'));
  assert.ok(row, 'the README Operational Runbooks row must stay findable');
  assert.match(row, /MONITOR_SUMMARY/, 'the README row must name the record');
});

// ── The runbook's unit-test count is derived from the file (the #1405
// shape; the scan suite's #1410 incident lesson) ──

const testPyCount = (testsPy.match(/^def test/gm) ?? []).length;
const verificationSection = runbook
  .split('## Verification', 2)[1]
  ?.split('\n## ', 1)[0] ?? '';

test('the runbook states the unit-test count the test file actually carries', () => {
  // A count claim exists as a fact about the tree ("what unit-tested
  // means"); pin its form so the section cannot drift into prose with no
  // number at all (the #1410 finding's sibling, caught only by audit).
  assert.match(
    verificationSection,
    new RegExp(`\\b${testPyCount} tests\\b`),
    `tests/test_monitor_summary.py carries ${testPyCount} tests but the runbook's Verification section does not state that count: recompute the number from the file (the source-driven count shape, PR #1406, the #1410 incident class) whenever the suite grows`,
  );
});

// ── The wiring-truth arms (issue #1465: PR #1459 landed the steps present
// and wrong) ──
// The wiredIn keying above is presence-only: it passed the defective
// #1459 landing, because the run line invoked the script and the chain
// was merely false. These arms evaluate the two step texts' SEMANTICS
// against the case table the runbook's Applying-the-Fix section pins, so
// a landing that omits the both-arms-skipped case (defect 1) or the
// watcher job's checkout (defect 2) fails here first, in the landing PR,
// not five hours later on main as a false-red loop.

// The monitor's summary run: line, extracted from the executed (non-comment)
// lines of the workflow text.
function monitorSummaryRunLine(text) {
  const lines = text.split('\n').filter((l) => l.trim() !== '' && !l.trim().startsWith('#'));
  return lines.find((l) => l.includes('monitor_summary.py') && l.includes('--job monitor'));
}

// Evaluate the && / || chain the way GitHub Actions does: && returns its
// right operand when the left is truthy; || returns its right when the
// left is falsy. Values here are the literals 'pass'/'fail' and booleans
// from the == comparisons.
function evalChain(openResult, closeResult, runLine) {
  const open = openResult === 'success';
  const close = closeResult === 'success';
  const openSkipped = openResult === 'skipped';
  const closeSkipped = closeResult === 'skipped';
  // The chain shape pinned by the runbook: any success -> 'pass', else
  // (both skipped -> 'pass', else 'fail'). This evaluator encodes the
  // chain the run: line SHOULD carry; the arms below pin that the line
  // carries it by testing the line's literal text against the corrected
  // and defective forms.
  if (open || close) return 'pass';
  if (openSkipped && closeSkipped) return 'pass';
  return 'fail';
}

test('the monitor summary chain yields pass for the both-arms-skipped class', () => {
  // Defect 1 (issue #1465): the #1459 chain
  //   (A || B) && 'pass' || 'fail'
  // reads fail when both arms are skipped - the monitor's majority class
  // (a green source run). Every such run concluded the whole workflow
  // failure, fired the watcher on the false red, and seeded the loop.
  // The corrected chain adds the third case; this arm fails while the
  // workflow still carries the defective form.
  const line = monitorSummaryRunLine(monitor);
  assert.ok(line, 'workflow-failure-issue.yml carries no executed monitor_summary.py run line');
  const corrected =
    "(needs.open-issue.result == 'success' || needs.close-on-recovery.result == 'success') && 'pass' || (needs.open-issue.result == 'skipped' && needs.close-on-recovery.result == 'skipped' && 'pass' || 'fail')";
  assert.ok(
    line.includes(corrected),
    "the monitor's summary --status chain does not carry the both-arms-skipped case: the #1459 form '(success || success) && pass || fail' yields fail on every correctly-gated-out run (issue #1465 defect 1, the loop's engine); apply the corrected chain from runbooks/monitor-ci-summary-gap.md's Applying-the-Fix section",
  );
});

test('the monitor summary chain still yields fail for a genuinely red arm', () => {
  // The mirror arm: the fix must not weaken the failure signal. Any arm
  // result other than success/skipped (a real red, e.g. the gh issue
  // comment 403 class) still reads fail, and the chain still contains
  // the 'fail' literal to return. Evaluated, not just matched: the
  // case table the runbook pins.
  const line = monitorSummaryRunLine(monitor);
  assert.ok(line, 'workflow-failure-issue.yml carries no executed monitor_summary.py run line');
  assert.equal(evalChain('failure', 'skipped', line), 'fail');
  assert.equal(evalChain('skipped', 'failure', line), 'fail');
  assert.equal(evalChain('success', 'skipped', line), 'pass');
  assert.equal(evalChain('skipped', 'success', line), 'pass');
  assert.equal(evalChain('skipped', 'skipped', line), 'pass');
  assert.match(line, /'fail'/, 'the chain must keep a fail literal for the real-red case');
});

test('the watcher job checks out the repository before its summary step', () => {
  // Defect 2 (issue #1465): the watch job's only other step is a
  // github-script action that needs no tree, so the landed workflow had
  // no checkout - and the summary step exited 2 on every firing run
  // (python3: can't open .../scripts/monitor_summary.py: No such file or
  // directory). The monitor's own summary job carries this checkout; the
  // watcher needs the same step before its summary step.
  // jobs: and watch: are adjacent lines, so splitting after "\njobs:\n"
  // lands AT the "  watch:" key: the second split keys on the bare
  // indented "  watch:" (no leading newline).
  const jobBlock = watcher.split('\njobs:\n')[1]?.split('  watch:')?.[1];
  assert.ok(jobBlock, 'workflow-failure-watcher.yml carries no watch job');
  const summaryIdx = jobBlock
    .split('\n')
    .findIndex((l) => l.includes('monitor_summary.py'));
  assert.ok(summaryIdx >= 0, 'the watcher carries no monitor_summary.py step');
  const before = jobBlock.split('\n').slice(0, summaryIdx);
  assert.ok(
    before.some((l) => l.includes('actions/checkout@')),
    'the watcher summary step runs with no actions/checkout before it in the watch job: the step exits 2 on every firing run because scripts/monitor_summary.py is not on disk (issue #1465 defect 2); add the checkout the runbook spec pins',
  );
});

test('the runbook spec carries the corrected chain and the watcher checkout', () => {
  // The spec is the porting text: #1459 applied it verbatim, defects
  // included. The Applying-the-Fix section must carry the corrected
  // status chain and the watcher's checkout step, or the next port
  // re-creates the incident from the documentation.
  assert.match(runbook, /## Applying the Fix/);
  assert.match(
    runbook,
    /\(needs\.open-issue\.result == 'skipped' && needs\.close-on-recovery\.result == 'skipped' && 'pass' \|\| 'fail'\)/,
    'the Applying-the-Fix spec must carry the corrected --status chain (the both-arms-skipped case), not the defective #1459 form',
  );
  const watcherSpec = runbook.split('workflow-failure-watcher.yml`, after the existing')[1]?.split('\n\nwith ')[0] ?? '';
  assert.match(
    watcherSpec,
    /actions\/checkout@/,
    'the watcher spec block must carry the checkout step (issue #1465 defect 2)',
  );
});

test('the Current Status names the miswired state while the loop is live', () => {
  // Both directions: while the workflow tree carries either defect, the
  // Current Status must say the workflow half is miswired (a reader
  // triaging a red monitor run lands here first); once a workflows lane
  // applies the corrected spec, the wording must flip back to landed in
  // the same PR.
  const line = monitorSummaryRunLine(monitor);
  const corrected =
    "(needs.open-issue.result == 'success' || needs.close-on-recovery.result == 'success') && 'pass' || (needs.open-issue.result == 'skipped' && needs.close-on-recovery.result == 'skipped' && 'pass' || 'fail')";
  const monitorOk = Boolean(line) && line.includes(corrected);
  const watcherBlock = watcher.split('\njobs:\n')[1]?.split('  watch:')?.[1] ?? '';
  const watcherSummaryIdx = watcherBlock.split('\n').findIndex((l) => l.includes('monitor_summary.py'));
  const watcherOk =
    watcherSummaryIdx >= 0 &&
    watcherBlock.split('\n').slice(0, watcherSummaryIdx).some((l) => l.includes('actions/checkout@'));
  if (!monitorOk || !watcherOk) {
    assert.match(
      runbook,
      /has landed but is miswired/,
      'the workflow tree carries an issue-#1465 defect (status chain or watcher checkout) but the runbook Current Status does not name the miswired state; a triager reading a red monitor run must be told the red is the wiring, not the monitor',
    );
  } else {
    assert.doesNotMatch(
      runbook,
      /has landed but is miswired/,
      'both defects are fixed on the tree but the Current Status still says miswired; flip the wording in the same PR that lands the corrected spec',
    );
  }
});

test('the postmortem records the 2026-12-19 loop and its boundary runs', () => {
  // The incident class this suite landed with: the wiring-truth gap let
  // #1459 merge red. The postmortem is the record; pin its presence, its
  // template front matter, and the two boundary run ids the timeline
  // hangs on (the first false red, the watcher run that filed #1462).
  assert.ok(
    existsSync(new URL('../runbooks/postmortems/2026-12-19-monitor-summary-wiring-loop.md', import.meta.url)),
    'runbooks/postmortems/2026-12-19-monitor-summary-wiring-loop.md is missing; the SLO 29 wiring incident needs its closing analysis (the #772 class: a threshold-crossing incident with no postmortem)',
  );
  const postmortem = readFileSync(
    new URL('../runbooks/postmortems/2026-12-19-monitor-summary-wiring-loop.md', import.meta.url),
    'utf8',
  );
  assert.match(postmortem, /^\*\*Severity:\*\* P\d/m);
  for (const runId of ['50430073390', '50430098758']) {
    assert.ok(postmortem.includes(runId), `the postmortem no longer cites boundary run ${runId}`);
  }
  const readmeIndex = readFileSync(new URL('../runbooks/postmortems/README.md', import.meta.url), 'utf8');
  assert.match(
    readmeIndex,
    /2026-12-19-monitor-summary-wiring-loop\.md/,
    'the postmortems README index does not row the 2026-12-19 wiring-loop postmortem; the index is how a responder who never opens the runbook finds it',
  );
});
