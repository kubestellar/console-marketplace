import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the monitor summary record contract (issue #1428, the SLO 29
// row): `workflow-failure-issue.yml` ("Open Issue on Workflow Failure",
// the monitor behind SLOs 5/6/10/13/14) and
// `workflow-failure-watcher.yml` ("Workflow Failure Watcher", SLO 11's
// mutual-watch half) are the alert layer's own workflows, and they leave
// no bounded, machine-readable record on any run they ever took -
// verified live 2026-12-17 on firing run 49752723586 (auto-filed #1396),
// firing run 49880723549 (auto-filed #1410) and comment run 47733124144
// (commented on #1163): zero structured lines in each, while every
// workflow the monitor watches emits its own record. The skipped-run
// shape is the sharpest half: 55 of the monitor's last 100 runs
// concluded `skipped` (zero log lines), so a correctly-silent monitor
// and a gate-drifted one are indistinguishable from the Actions tab -
// the record's `action` leg is that state's only grep-able observable
// once the workflow half lands.
//
// These pins hold the script half, the docs and the workflow wiring
// state together in BOTH directions (the scan-summary-wiring-drift
// unwired shape, which the scan record's own suite used before its
// workflow half landed in PRs #1392/#1393): while no executed workflow
// line invokes the script, the runbook must keep the not-yet wording
// anchored to `MONITOR_SUMMARY:`; the moment a step lands in EITHER
// workflow, the wording must be dropped in the same PR, and the wiring
// is complete only when BOTH workflows invoke the script (the
// three-workflow lesson from the scan suite: a partial landing keeps
// the pending wording, because the claim "every run leaves a record"
// is false for the unwired workflow).
const script = readFileSync(new URL('../scripts/monitor_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_monitor_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/monitor-ci-summary-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const monitorWorkflow = readFileSync(new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url), 'utf8');
const watcherWorkflow = readFileSync(new URL('../.github/workflows/workflow-failure-watcher.yml', import.meta.url), 'utf8');

// A non-comment executed invocation of the script in a workflow: a
// comment mentioning the script does not wire it (the family's standard
// keying, from the scan-summary and lint-summary suites). The monitor's
// `run:` blocks are multi-line, so the whole file's executed lines are
// joined, not read one line at a time.
const wiredIn = (workflowText) =>
  workflowText
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .join('\n')
    .includes('monitor_summary.py');

const wiredWorkflows = [
  ['workflow-failure-issue.yml', wiredIn(monitorWorkflow)],
  ['workflow-failure-watcher.yml', wiredIn(watcherWorkflow)],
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

test('the job and action legs carry the env-default re-validation guards too', () => {
  // Issue #1407's shape on both legs: --job's and --action's defaults are
  // env-sourced (JOB_NAME / MONITOR_ACTION), so argparse's choices check
  // never sees a typo'd env value or the documented "unknown" default; the
  // call pins (not just the import) are what hold the guards on these
  // legs: the import alone is satisfied by the status leg's call.
  assert.match(script, /validate_choices_default\(\s*parser,\s*"--job",\s*args\.job,\s*"JOB_NAME",\s*sorted\(JOB_SPECS\)/);
  assert.match(script, /validate_choices_default\(\s*parser,\s*"--action",\s*args\.action,\s*"MONITOR_ACTION",\s*list\(ACTION_CHOICES\)/);
});

test('the action vocabulary is closed and carries the absent-measurement leg', () => {
  // The one-leg-per-run contract: the two monitor jobs are mutually
  // exclusive by their own gates, so one closed vocabulary covers every
  // run. `unknown` must be IN the vocabulary (an unbound filing arm is a
  // state the record carries, never a refusal), and `none` must be the
  // only measured-did-nothing reading.
  assert.match(script, /ACTION_CHOICES = \("file", "comment", "close", "none", "unknown"\)/);
});

test('the watched_count leg is derived from the tree, not pasted', () => {
  // The tap's #810 class: a JOB_NAME arm with no counter reports
  // watched_count:0 on every run. The count must come from the workflow's
  // own watch list at run time, never a literal.
  assert.match(script, /JOB_SPECS/);
  assert.match(script, /count_watch_list/);
  assert.doesNotMatch(script, /"watched_count":\s*\d/);
});

test('the count reads only the workflow_run trigger block', () => {
  // The same quoted-entry shape appears inside the watcher's inline label
  // script, so the scoping (partition on `  workflow_run:` up to
  // `    types:`) is what keeps the count honest; a whole-file match would
  // count the label list too.
  assert.match(script, /partition\("  workflow_run:"\)/);
  assert.match(script, /partition\("    types:"\)/);
});

test('the exit contract carries the verdict after the record is emitted', () => {
  // Emit-before-exit (the patrol-summary contract): an unmeasured or
  // failing leg must not read as a green step either.
  assert.match(script, /return 0 if args\.status == "pass" else 1/);
  assert.match(script, /print\(f"\{SUMMARY_PREFIX\}/);
});

test('the unit-test suite exists and covers the polarity arms', () => {
  assert.ok(existsSync(new URL('../tests/test_monitor_summary.py', import.meta.url)));
  assert.match(testsPy, /an_unknown_status_emits_the_record_then_exits_nonzero/);
  assert.match(testsPy, /an_env_sourced_typo_status_is_refused/);
  assert.match(testsPy, /an_env_sourced_typo_action_is_refused/);
  assert.match(testsPy, /a_missing_workflow_file_maps_to_zero_never_a_crash/);
  assert.match(testsPy, /watch_list_derivation_is_not_a_pasted_constant/);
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
  // The load-bearing "why" of this row: 55 of the last 100 runs concluded
  // skipped with zero log lines, so the record's action leg is the only
  // observable that separates correctly-silent from gate-drifted. Pin it
  // so the runbook cannot degrade into a generic stub.
  const flattened = runbook.replace(/\s+/g, ' ');
  assert.match(flattened, /concluded `skipped`/);
});

test('the runbook documents the closed action vocabulary', () => {
  // The vocabulary IS the record's contract: file, comment, close, none,
  // unknown. A runbook that does not name it teaches an unanswerable
  // record.
  for (const word of ['`file`', '`comment`', '`close`', '`none`', '`unknown`']) {
    assert.ok(runbook.includes(word), `runbook must document the ${word} action`);
  }
});

test('the runbook carries the grep command and the by-hand re-run', () => {
  // The two commands a triager needs: read a past run's verdict by grep,
  // and re-derive it from any checkout between runs.
  assert.match(runbook, /grep 'MONITOR_SUMMARY:'/);
  assert.match(runbook, /monitor_summary\.py --job monitor/);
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
  // must say the workflow half is not yet wired (the manual command is the
  // only way to get a record); once both steps land, the wording must
  // drop in the same change.
  if (!allWired) {
    const missing = wiredWorkflows.filter(([, wired]) => !wired).map(([name]) => name);
    assert.match(
      runbook,
      /he workflow half is not yet wired/i,
      `the workflow half is unwired (${missing.join(', ')}) but the runbook does not say so; the Current Status must keep the not-yet wording anchored to the MONITOR_SUMMARY record`,
    );
  } else {
    assert.doesNotMatch(
      runbook,
      /he workflow half is not yet wired/i,
      'both workflows invoke monitor_summary.py but the runbook still says the workflow half is unwired; flip the Current Status in the same PR',
    );
  }
});

test('a partial wiring keeps the pending wording', () => {
  // The three-workflow member's own case carried to two: a landing of one
  // of the two steps must keep the pending wording, because the claim
  // ("every run leaves a record") is false for the unwired workflow.
  if (wiredCount > 0 && wiredCount < wiredWorkflows.length) {
    assert.match(
      runbook,
      /he workflow half is not yet wired/i,
      `the monitor-summary wiring landed on only ${wiredCount} of ${wiredWorkflows.length} workflows, so the runbook must keep the pending wording until the last step lands`,
    );
  }
});

test('the wired state, when complete, keeps the step in both workflows', () => {
  // The mirror arm: once both invoke the script (this test is what holds
  // them there), a workflow that drops its step fails here first while
  // the runbook says the record is wired.
  if (allWired) {
    for (const [name, text] of Object.entries({ monitor: monitorWorkflow, watcher: watcherWorkflow })) {
      assert.ok(
        text
          .split('\n')
          .some((line) => !line.trim().startsWith('#') && line.includes('monitor_summary.py')),
        `${name} lost the monitor_summary.py invocation while the wiring state is complete; restore it or flip the runbook back to the unwired state in the same change`,
      );
    }
  }
});

// ── SLO 29 and the README index row ──

test('SLO 29 tracks the monitor record and states its wiring state', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 29 |'));
  assert.ok(
    row,
    'runbooks/SLO.md has no row 29 for the MONITOR_SUMMARY record: every sibling record carries its row (fuzz 7, validate-json 8, unit tests 9, render-smoke 15, auto-qa 16, registry-drift 17, lint 24, scan 25, card-test-coverage 27, marketplace-quality 28); add the row in the same change that indexes this record (issue #1428)',
  );
  assert.match(row, /monitor-ci-summary-gap\.md/, 'SLO 29 must link the runbook');
  assert.match(row, /MONITOR_SUMMARY/, 'SLO 29 must name the record in its detection-mechanism column');
  if (!allWired) {
    assert.match(
      row,
      /not met for the workflow half/,
      'SLO 29 must state the script-half-landed / workflow-half-parked state while neither workflow invokes the script; flip the row with the wiring in the same change',
    );
  } else {
    assert.doesNotMatch(
      row,
      /not met for the workflow half/,
      'both workflows invoke monitor_summary.py but SLO 29 still says the workflow half is not met; flip the row in the same change that lands the wiring',
    );
  }
});

test('README links the monitor runbook with the record', () => {
  // The lookup is scoped to table rows: the Repository Structure tree
  // also names the runbook (its membership is pinned by
  // readme-inventory-counts-drift), and a bare .find() on any line
  // containing the name would hit the tree line first (issue #1394).
  const row = readme
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('monitor-ci-summary-gap.md'));
  assert.ok(row, 'the README Operational Runbooks row for the monitor record must stay findable');
  assert.match(row, /MONITOR_SUMMARY/, 'the README row must name the record');
});

// ── The SLO status note carries the row's why ──

test('the SLO status note records the alert-layer blind spot and the parked half', () => {
  // The note bullet spans many lines: read from the SLO 29 bullet to the
  // next top-level bullet or heading, the SLO table's own split shape.
  const noteStart = slo.split('\n').findIndex((line) => line.startsWith('- **SLO 29**'));
  assert.ok(
    noteStart >= 0,
    'runbooks/SLO.md has no SLO 29 status note bullet; the row and its note must land together (the SLO 27/28 form)',
  );
  const rest = slo.split('\n').slice(noteStart);
  const end = rest.findIndex((line, i) => i > 0 && (line.startsWith('- **') || line.startsWith('## ')));
  const note = rest.slice(0, end < 0 ? rest.length : end).join('\n');
  assert.match(note, /49752723586/, 'the note must cite the verified firing run');
  if (!allWired) {
    assert.match(
      note,
      /parked for a workflows-permission lane/,
      'while the workflow half is unwired, the SLO 29 note must name the parked state and its reason',
    );
  }
});

// ── The runbook's unit-test count is derived from the file (the #1410
// incident class, the lint/scan/card-test-coverage/marketplace-quality
// count arms) ──

const monitorTestCount = (testsPy.match(/^def test/gm) ?? []).length;
const verificationSection = runbook
  .split('## Verification', 2)[1]
  ?.split('\n## ', 1)[0] ?? '';

test('the runbook states the unit-test count the test file actually carries', () => {
  // The count claim exists as a fact about the tree ("what unit-tested
  // means"); pin its form so the section cannot drift into prose with no
  // number at all (the #1410 finding's sibling, caught only by audit).
  assert.match(
    verificationSection,
    new RegExp(`\\b${monitorTestCount} tests\\b`),
    `tests/test_monitor_summary.py carries ${monitorTestCount} tests but the runbook's Verification section does not state that count: recompute the number from the file (the source-driven count shape, PR #1406, the #1410 incident class) whenever the suite grows`,
  );
});
