// Pins the event-caller-failure-count mode's EVENT_CALLER_WATCH_TABLE to
// the repository's actual workflow state, in both directions (the fold on
// #1426, the console-kb #4311 / kubestellar/console #26039 /
// kubestellar-mcp #1712 sibling class: the five event-triggered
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
//     another startup-failure detector must be in the table: a sixth
//     caller landing un-enumerated fails here.
//
// What "already covered by another detector" means in THIS repository
// (the four layers the fold on #1426 names):
//   - a `pull_request_target` trigger puts the workflow inside the
//     patrol's burst projection (list-runs' server-side
//     event=pull_request_target filter) - greetings.yml, ai-fix.yml and
//     copilot-automation.yml live there;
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
// projection's class - covered by list-runs).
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

test('the watch table constant exists and carries the five recorded class members', () => {
  const table = readWatchTable();
  assert.ok(
    table,
    'the EVENT_CALLER_WATCH_TABLE constant was not found in scripts/patrol-modes/patrol_lib.sh - the event-caller-failure-count mode filters its query on it',
  );
  assert.ok(
    table.length >= 3,
    `implausibly few watch-table entries (${table.length}) - the extraction is likely broken`,
  );
  // The class this mode covers has five members (add-help-wanted,
  // assignment-helper, copilot-dco, feedback, label-helper); a change to
  // that set is a class change - update the runbook's event-caller
  // section and this pin in the same PR.
  assert.strictEqual(
    table.length,
    5,
    `the watch table carries ${table.length} entries, expected the five recorded class members (add-help-wanted, assignment-helper, copilot-dco, feedback, label-helper)`,
  );
  for (const expected of [
    'add-help-wanted.yml',
    'assignment-helper.yml',
    'copilot-dco.yml',
    'feedback.yml',
    'label-helper.yml',
  ]) {
    assert.ok(
      table.some((entry) => entry.file === expected),
      `the watch table must keep its ${expected} entry: the recorded class membership (the fold on #1426) names it; a wholesale table replacement cannot quietly drop a member`,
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
    if (hasPrTargetTrigger(text)) continue;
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
    if (hasPrTargetTrigger(text)) duplicateClass.push(`${entry.file}(pull_request_target)`);
    if (hasSchedule(text)) duplicateClass.push(`${entry.file}(schedule)`);
  }
  assert.deepStrictEqual(
    duplicateClass,
    [],
    `watch-table entries another detector already covers: ${duplicateClass.join(', ')} - a pull_request_target trigger puts the workflow inside the patrol's burst projection and a schedule: trigger inside the liveness job's staleness set; remove the duplicate entry from EVENT_CALLER_WATCH_TABLE in the same change`,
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
