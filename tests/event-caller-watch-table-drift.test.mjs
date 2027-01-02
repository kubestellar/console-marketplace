// Pins the event-caller-failure-count mode's EVENT_CALLER_WATCH_TABLE to
// the repository's actual workflow state, in both directions (the fold on
// #1426, the console-kb #4311 / kubestellar/console #26039 /
// kubestellar-mcp #1712 sibling class: the event-triggered
// reusable-caller workflows no startup-failure detector this repository
// runs can see). The watch table is the mode's membership set: the
// count's --jq projection filters the window's startup_failure runs by
// workflow `name`, so a table entry whose workflow file no longer exists
// counts nothing (a stale entry, harmless but misleading), and an
// event-triggered reusable-caller workflow the table omits is as
// invisible as it was before the mode landed (the exact gap the fold
// files: greetings' five issues-event startup_failure runs sat
// undetected for 28.6 hours before a chance audit found them, #355).
// Neither direction fails any behavior test on its own - the projection
// is a string built from the table, and no other suite compares it to
// the filesystem.
//
// Both directions are pinned:
//   - every table entry's file column must exist under
//     .github/workflows/ and the workflow's top-level `name:` must equal
//     the entry's name column (the projection filters on the name the
//     Actions API reports, which is the workflow file's top-level
//     `name:`, not the file name - a rename that leaves the file name
//     alone silently stops the entry from counting);
//   - every .github/workflows/*.yml that fires on one of the three event
//     triggers the class covers (`issues`, `issue_comment`,
//     `pull_request`), delegates its job body to a `kubestellar/infra`
//     reusable (the stale-pin shape that produced both recorded incident
//     classes: the June 30/July 1 greetings window and the 2026-12-04/09
//     org-wide pull_request_target burst), AND is not already covered by
//     another startup-failure detector must be in the table: an eighth
//     caller landing un-enumerated fails here.
//
// What "already covered by another detector" means in THIS repository
// (the four layers the fold on #1426 names):
//   - a `pull_request_target`-ONLY trigger (no other trigger) puts the
//     workflow entirely inside the patrol's burst projection. The
//     projection's cover is EVENT-scoped, not FILE-scoped: list-runs
//     queries `status=startup_failure` with no `event=` server-side
//     filter and selects `.event == "pull_request_target"` inside its
//     --jq projection, so a workflow that ALSO fires on `issues`
//     (greetings.yml, ai-fix.yml) has those runs dropped by the
//     projection exactly like the pure event callers. The recorded
//     instance of the class IS greetings' five issues-event runs
//     (#355, 28.6 hours undetected), which is why both carry a class
//     trigger AND stay in the table; copilot-automation.yml is the
//     pull_request_target-only file that lives wholly in the burst
//     projection;
//   - a `schedule:` trigger puts the workflow inside the liveness job's
//     WATCHED_SCHED staleness set - stale.yml and scorecard.yml live
//     there.
//
// The table is read from scripts/patrol-modes/patrol_lib.sh's
// EVENT_CALLER_WATCH_TABLE constant (the pipe-separated `file|name`
// lines), never hand-copied here, so this suite cannot drift from the
// constant it pins. Pure filesystem reads: no network, no GitHub API
// calls, no workflow changes.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import test from 'node:test';

const lib = readFileSync(
  new URL('../scripts/patrol-modes/patrol_lib.sh', import.meta.url),
  'utf8',
);
const workflowsDir = new URL('../.github/workflows/', import.meta.url);

// The watch table, read from the library's own constant: slice the
// multi-line assignment block. Reading the constant - not a hand-copied
// list here - is the both-directions pin's other half: a table edit
// cannot leave this suite asserting the old set.
function readWatchTable() {
  const match = lib.match(
    /^EVENT_CALLER_WATCH_TABLE="([^"]+)"/m,
  );
  if (!match) return null;
  return match[1]
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [file, name] = line.split('|');
      return { file, name };
    });
}

// The workflow's top-level `name:` value, or empty when absent.
function workflowName(text) {
  const match = text.match(/^name:[ \t]*(.+)$/m);
  if (!match) return '';
  return match[1].trim().replace(/^"(.*)"$/, '$1');
}

// Whether the workflow carries one of the three class triggers
// (two-space indentation: the `on:` block's direct keys).
function hasClassTrigger(text) {
  return /^  (issues|issue_comment|pull_request):/m.test(text);
}

// Whether the workflow triggers on pull_request_target (the burst
// projection's class). NOT a coverage test on its own: the burst
// projection's cover is event-scoped (its --jq select keeps only
// pull_request_target-event runs), so a workflow that ALSO fires on
// issues/issue_comment/pull_request has those runs dropped by the
// projection too - its pull_request_target trigger covers exactly its
// pull_request_target runs and nothing else.
function hasPrTargetTrigger(text) {
  return /^  pull_request_target:/m.test(text);
}

// Whether the workflow runs on a schedule (the liveness job's
// staleness set).
function hasSchedule(text) {
  return /^  schedule:/m.test(text);
}

// Whether the workflow delegates to a kubestellar/infra reusable.
function usesInfraReusable(text) {
  return text.includes('uses: kubestellar/infra/');
}

test('the watch table constant exists and carries the eight recorded class members', () => {
  const table = readWatchTable();
  assert.ok(
    table,
    'the EVENT_CALLER_WATCH_TABLE constant was not found in scripts/patrol-modes/patrol_lib.sh - the event-caller-failure-count mode filters its query on it',
  );
  assert.ok(
    table.length >= 3,
    `implausibly few watch-table entries (${table.length}) - the extraction is likely broken`,
  );
  // The class this mode covers has eight members: the five pure event
  // callers (add-help-wanted, assignment-helper, copilot-dco, feedback,
  // label-helper), the two dual-trigger callers (greetings, ai-fix)
  // whose issues-event runs the burst projection's event filter drops
  // even though their pull_request_target runs it keeps, and - since
  // the #1604 widening (the homebrew-tap #1294 / PR #1295 port) - the
  // pull_request_target + workflow_dispatch caller copilot-automation,
  // whose DISPATCHED runs the burst projection's event filter drops
  // the same way (a dispatch run's event is workflow_dispatch, never
  // pull_request_target) and which push-dispatch-failure-count also
  // covers by event. A change to that set is a class change - update
  // the runbook's event-caller section and this pin in the same PR.
  assert.strictEqual(
    table.length,
    8,
    `the watch table carries ${table.length} entries, expected the eight recorded class members (add-help-wanted, ai-fix, assignment-helper, copilot-automation, copilot-dco, feedback, greetings, label-helper)`,
  );
  for (const expected of [
    'add-help-wanted.yml',
    'ai-fix.yml',
    'assignment-helper.yml',
    'copilot-automation.yml',
    'copilot-dco.yml',
    'feedback.yml',
    'greetings.yml',
    'label-helper.yml',
  ]) {
    assert.ok(
      table.some((entry) => entry.file === expected),
      `the watch table must keep its ${expected} entry: the recorded class membership (the fold on #1426 plus the dual-trigger correction) names it; a wholesale table replacement cannot quietly drop a member`,
    );
  }
});

test('the dual-trigger members stay in the table: their class-trigger runs are burst-blind', () => {
  // The class-boundary correction (the mcp #1715 sibling finding, this
  // repository's instance): greetings.yml and ai-fix.yml carry BOTH a
  // pull_request_target trigger and an issues trigger. The burst
  // projection selects `.event == "pull_request_target"` inside its
  // --jq projection, so their issues-event startup_failure runs are
  // dropped exactly like the pure event callers' runs - and the
  // class's recorded instance IS one of those runs (greetings' five
  // issues-event runs, #355, 28.6 hours undetected). Without this pin
  // a re-application of the old file-scoped exclusion ("carries
  // pull_request_target, so list-runs covers it") silently drops the
  // workflow that produced the incident from the incident class's
  // detector.
  const table = readWatchTable();
  assert.ok(table);
  for (const file of ['greetings.yml', 'ai-fix.yml']) {
    const entry = table.find((row) => row.file === file);
    assert.ok(
      entry,
      `${file} must stay in EVENT_CALLER_WATCH_TABLE: it fires on issues (a class trigger) as well as pull_request_target, and the burst projection's --jq select drops its issues-event startup_failure runs - the recorded instance of this class is greetings' five issues-event runs (issue #355)`,
    );
    const text = readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8');
    assert.ok(
      hasClassTrigger(text),
      `${file} was expected to carry a class trigger (issues/issue_comment/pull_request); if that trigger was removed, its burst-blindness premise changed - update this pin and the table together`,
    );
  }
});

test('every watch-table entry names a workflow file that exists', () => {
  const table = readWatchTable();
  assert.ok(table);
  for (const entry of table) {
    const path = new URL(`../.github/workflows/${entry.file}`, import.meta.url);
    assert.ok(
      existsSync(path),
      `watch-table entry '${entry.file}' names no workflow file: a deleted workflow leaves a stale entry that can never fire on the deleted callee; remove it from EVENT_CALLER_WATCH_TABLE in scripts/patrol-modes/patrol_lib.sh in the same change`,
    );
  }
});

test("every watch-table entry's name column matches its workflow's top-level name:", () => {
  const table = readWatchTable();
  assert.ok(table);
  for (const entry of table) {
    const path = new URL(`../.github/workflows/${entry.file}`, import.meta.url);
    const actual = workflowName(readFileSync(path, 'utf8'));
    assert.strictEqual(
      actual,
      entry.name,
      `watch-table entry '${entry.file}' (table '${entry.name}') drifted from the workflow's top-level name: '${actual}' - the mode's --jq projection filters on the name the Actions API reports, so a mismatched entry counts nothing; update EVENT_CALLER_WATCH_TABLE in the same change`,
    );
  }
});

test('every unlisted event-triggered infra-delegating workflow is in the table', () => {
  const table = readWatchTable();
  assert.ok(table);
  const tableFiles = new Set(table.map((entry) => entry.file));
  const unlisted = [];
  for (const file of readdirSync(workflowsDir)) {
    if (!file.endsWith('.yml')) continue;
    const text = readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8');
    if (!hasClassTrigger(text)) continue;
    if (!usesInfraReusable(text)) continue;
    // A pull_request_target trigger only covers that trigger's OWN
    // runs: the burst projection selects `.event ==
    // "pull_request_target"` inside its --jq projection, so the
    // class-trigger runs of a multi-trigger workflow stay invisible
    // to it. The file is excluded ONLY when pull_request_target is
    // its sole event trigger - a workflow with BOTH a class trigger
    // and a pull_request_target trigger needs the table (greetings'
    // and ai-fix's shape, the recorded instance being greetings'
    // issues-event runs), and since the #1604 widening (the
    // homebrew-tap #1294 / PR #1295 port) a workflow_dispatch
    // trigger breaks prt-only the same way a class event does: a
    // dispatch run's event is `workflow_dispatch`, never
    // `pull_request_target`, so a pull_request_target +
    // workflow_dispatch caller (copilot-automation's shape) has
    // dispatched runs the burst projection drops and MUST land
    // enumerated (its entry covers the dispatch arm; the
    // push-dispatch-failure-count mode covers the event class-wide,
    // and the two arms partition rather than double-count - the
    // burst arm keys on the event, the watch-table arm on the name).
    const triggers = [...text.matchAll(/^  ([a-z_]+):/gm)].map((m) => m[1]);
    const prTargetOnly = triggers.includes('pull_request_target') &&
      !triggers.some((t) => t === 'issues' || t === 'issue_comment' ||
        t === 'pull_request' || t === 'workflow_dispatch');
    if (prTargetOnly) continue;
    if (hasSchedule(text)) continue;
    if (!tableFiles.has(file)) unlisted.push(file);
  }
  assert.deepStrictEqual(
    unlisted,
    [],
    `event-triggered infra-delegating workflows missing from the table: ${unlisted.join(', ')} - these fire on issues/issue_comment/pull_request events, delegate to a kubestellar/infra reusable, and no other startup-failure detector covers them (the fold on #1426 class); add each to EVENT_CALLER_WATCH_TABLE in scripts/patrol-modes/patrol_lib.sh or record why it is out of class`,
  );
});

test("no watch-table entry sits inside another startup-failure detector's class", () => {
  const table = readWatchTable();
  assert.ok(table);
  const duplicateClass = [];
  for (const entry of table) {
    const path = new URL(`../.github/workflows/${entry.file}`, import.meta.url);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    // A pull_request_target trigger is a duplicate ONLY when the file
    // carries no class trigger AND no workflow_dispatch trigger: the
    // burst projection's event-scoped select covers
    // pull_request_target runs and drops
    // issues/issue_comment/pull_request runs, so a dual-trigger entry
    // (greetings, ai-fix) is covered for one event type and blind for
    // the other - in class, not duplicate - and since the #1604
    // widening a workflow_dispatch trigger keeps the entry in class
    // for its dispatched runs the same way (a dispatch run's event is
    // workflow_dispatch, never pull_request_target; the homebrew-tap
    // #1294 / PR #1295 boundary correction). A schedule: trigger is
    // always a duplicate (the liveness staleness set is file-scoped).
    if (hasPrTargetTrigger(text) && !hasClassTrigger(text) &&
        !/^  workflow_dispatch:/m.test(text)) {
      duplicateClass.push(`${entry.file}(pull_request_target)`);
    }
    if (hasSchedule(text)) duplicateClass.push(`${entry.file}(schedule)`);
  }
  assert.deepStrictEqual(
    duplicateClass,
    [],
    `watch-table entries another detector wholly covers: ${duplicateClass.join(', ')} - a pull_request_target-only trigger puts every run the workflow can produce inside the patrol's burst projection, and a schedule: trigger inside the liveness job's staleness set; remove the duplicate entry from EVENT_CALLER_WATCH_TABLE in the same change`,
  );
});

test("the projection's membership set is derived from the watch table", () => {
  // The awk pipeline that builds EVENT_CALLER_WATCH_NAMES_JQ from
  // EVENT_CALLER_WATCH_TABLE must still exist in the library, so the two
  // cannot drift apart.
  assert.match(
    lib,
    /EVENT_CALLER_WATCH_NAMES_JQ="\$\(printf '%s\\n' "\$EVENT_CALLER_WATCH_TABLE"/,
    "EVENT_CALLER_WATCH_NAMES_JQ must be built from EVENT_CALLER_WATCH_TABLE (the awk pipeline in scripts/patrol-modes/patrol_lib.sh), never hand-copied, or the projection's membership set can drift from the table this suite pins",
  );
});
