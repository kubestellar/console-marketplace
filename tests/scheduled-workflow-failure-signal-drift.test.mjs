// The three-list drift gate (issue #1200, Option A as the owner ruled it:
// warning-only for one release, then enforced). The failure-signal wiring
// for unattended workflows lives in three hand-maintained places, none
// derived from the workflow tree and none bound to the others by any test:
//
//   1. workflow-failure-issue.yml's workflow_run watch list
//   2. WATCHED_SCHED in scripts/startup_failure_patrol.sh (check-liveness)
//   3. runbooks/scheduled-scan-alert-gap.md's coverage tables/sections
//
// Seven landed instances of the class (#573/#545, #598, #849, #890, #1086,
// #1116, #1169) were each found only after a red or silent window. This
// suite derives the scheduled set from the tree so instance eight fails
// its own PR instead. The shape is the mcp sibling's proven
// scripts/__tests__/scheduled-workflow-doc-drift.test.sh (10 cases, both
// directions), adapted to this repository's three-list form.
//
// Owner ruling on #1200 (2026-12-09): "do it, as a warning-only gate first
// (one release), then enforce. The workflow-without-test pattern has
// recurred; a ratchet with a grace period is the low-risk form." The
// WARNING_ONLY constant below is that grace period: while true, a failure
// logs a ::warning:: instead of failing the suite. Flipping it to false is
// the enforcement step (one line, after one green release window). The
// derivation cases themselves are written as hard assertions gated on that
// constant, so the enforcement flip changes no test bodies.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Grace-period switch per the owner ruling on #1200. While true, each
// derived mismatch prints a ::warning:: annotation and the suite stays
// green; set to false once the ratchet has survived one release window.
const WARNING_ONLY = true;

const WORKFLOWS_DIR = new URL('../.github/workflows/', import.meta.url);
const monitorWorkflow = readFileSync(
  new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url),
  'utf8',
);
const patrolScript = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);
const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap.md', import.meta.url),
  'utf8',
);

// ── Derivation: the scheduled set from the workflow tree ──

function scheduledWorkflows() {
  const files = readdirSync(WORKFLOWS_DIR).filter((name) => name.endsWith('.yml'));
  const scheduled = [];
  for (const file of files) {
    const text = readFileSync(new URL(file, WORKFLOWS_DIR), 'utf8');
    const nameMatch = text.match(/^name:\s*(.+)$/m);
    if (!nameMatch) {
      continue; // a workflow without a display name cannot be watched by name
    }
    // The mcp pattern: a top-level `schedule:` block under `on:`. The
    // two-space anchor keeps job-level or step-level matches out.
    if (/^  schedule:/m.test(text)) {
      scheduled.push({ file, name: nameMatch[1].trim().replace(/^['"]|['"]$/g, '') });
    }
  }
  return scheduled.sort((a, b) => a.file.localeCompare(b.file));
}

// The monitor's workflow_run watch list: every `  - "Display Name"` line
// under the `workflows:` key of workflow-failure-issue.yml's trigger.
function monitorWatchList() {
  const section = monitorWorkflow.split('workflows:', 2)[1]?.split('types:', 1)[0] ?? '';
  const names = [];
  for (const line of section.split('\n')) {
    const match = line.match(/^\s*-\s*["']([^"']+)["']/);
    if (match) names.push(match[1]);
  }
  return names;
}

// WATCHED_SCHED rows: workflow-file:display-name:period:grace lines in the
// patrol script's heredoc table. The first row rides the assignment line
// (`WATCHED_SCHED='stale.yml:...`) and the last carries the closing quote
// (`...scorecard.yml:OpenSSF Scorecard:168:36'`), so both quote characters
// are stripped before the per-line match.
function watchedSchedRows() {
  const afterAssign = patrolScript.split('WATCHED_SCHED=', 2)[1] ?? '';
  const table = afterAssign.startsWith("'") ? afterAssign.slice(1).split("'", 1)[0] : afterAssign.split("'", 1)[0];
  const rows = [];
  for (const line of table.split('\n')) {
    const match = line.match(/^([a-z0-9-]+\.yml):([^:]+):(\d+):(\d+)\s*$/);
    if (match) {
      rows.push({ file: match[1], name: match[2], period: match[3], grace: match[4] });
    }
  }
  return rows;
}

// Digits to words, for the runbook's count claims ("the eight scheduled
// workflows"). Counts outside the table fall back to digits, which the
// caller also accepts.
const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
function countForms(n) {
  return [String(n), COUNT_WORDS[n]].filter(Boolean);
}

// A warning-only assertion: while the #1200 grace period is open, a
// mismatch logs a workflow annotation instead of failing the suite. The
// message may be a string or a zero-argument function returning one (the
// lazy form keeps the diagnostic strings unread on the green path), and
// the check is a zero-argument boolean function.
function enforce(message, check) {
  if (check()) return;
  const text = typeof message === 'function' ? message() : message;
  if (WARNING_ONLY) {
    console.log(`::warning file=tests/scheduled-workflow-failure-signal-drift.test.mjs::scheduled-workflow drift gate (warning-only per #1200): ${text}`);
  } else {
    assert.fail(text);
  }
}

// ── List 1: every scheduled workflow is on the monitor's watch list ──

test('every scheduled workflow display name is on the monitor watch list', () => {
  const watched = monitorWatchList();
  enforce(
    () => `a scheduled workflow is missing from workflow-failure-issue.yml's watch list (scheduled: ${scheduledWorkflows().map((w) => w.name).join(', ')}; watched: ${watched.join(', ')}) - instance of the #1200 class, add the display name to the workflow_run trigger`,
    () => scheduledWorkflows().every((w) => watched.includes(w.name)),
  );
});

test('every WATCHED_SCHED row maps to a real scheduled workflow', () => {
  const scheduledFiles = scheduledWorkflows().map((w) => w.file);
  enforce(
    () => `WATCHED_SCHED names a workflow with no top-level schedule: block (rows: ${watchedSchedRows().map((r) => r.file).join(', ')}; scheduled: ${scheduledFiles.join(', ')}) - a push/pull_request-only workflow has no cron period to be late against`,
    () => watchedSchedRows().every((r) => scheduledFiles.includes(r.file)),
  );
});

test('every scheduled workflow has a WATCHED_SCHED row', () => {
  const watchedFiles = watchedSchedRows().map((r) => r.file);
  enforce(
    () => `a scheduled workflow has no WATCHED_SCHED row (scheduled: ${scheduledWorkflows().map((w) => w.file).join(', ')}; watched: ${watchedFiles.join(', ')}) - the never-started class (#1169) is blind to it`,
    () => scheduledWorkflows().every((w) => watchedFiles.includes(w.file)),
  );
});

test('the monitor watch list names only real workflows', () => {
  const realNames = readdirSync(WORKFLOWS_DIR)
    .filter((name) => name.endsWith('.yml'))
    .map((name) => {
      const text = readFileSync(new URL(name, WORKFLOWS_DIR), 'utf8');
      const match = text.match(/^name:\s*(.+)$/m);
      return match ? match[1].trim().replace(/^['"]|['"]$/g, '') : null;
    })
    .filter(Boolean);
  enforce(
    () => `workflow-failure-issue.yml's watch list names a workflow that does not exist: ${monitorWatchList().filter((n) => !realNames.includes(n)).join(', ')} - a renamed or deleted workflow leaves a dead watch arm`,
    () => monitorWatchList().every((n) => realNames.includes(n)),
  );
});

// ── List 3: the runbook enumeration covers the scheduled set ──

test('every scheduled workflow is enumerated in the scheduled-scan runbook', () => {
  // The issue's list 3: the "Detecting a Failure Today" table plus the
  // dedicated sections (stale.yml's own section, the daily cross-repo
  // section, the Scope Note) are the enumeration a responder starts from.
  enforce(
    `the runbook never mentions scheduled workflow(s): ${scheduledWorkflows().filter((w) => !runbook.includes(`\`${w.file}\``)).map((w) => w.file).join(', ')} - a scheduled workflow with no runbook coverage is instance eight of the #1200 class`,
    () => scheduledWorkflows().every((w) => runbook.includes(`\`${w.file}\``)),
  );
});

test('every workflow the Detecting a Failure Today table names is real and scheduled', () => {
  const table = runbook.split('## Detecting a Failure Today', 2)[1]?.split('\n## ', 1)[0] ?? '';
  const named = [...table.matchAll(/\|\s*`([a-z0-9-]+\.yml)`\s*\|/g)].map((m) => m[1]);
  const scheduledFiles = scheduledWorkflows().map((w) => w.file);
  enforce(
    `the Detecting a Failure Today table names non-scheduled workflow(s): ${named.filter((f) => !scheduledFiles.includes(f)).join(', ')} - a push/PR-only workflow has no schedule to detect`,
    () => named.every((f) => scheduledFiles.includes(f)),
  );
});

test('the liveness section names the scheduled count it watches', () => {
  const section = runbook.split(
    '## Scheduled workflow liveness (never-started class)',
    2,
  )[1]?.split('\n## ', 1)[0] ?? '';
  const scheduledCount = scheduledWorkflows().length;
  const forms = countForms(scheduledCount);
  enforce(
    `the liveness section must say it watches each of "the ${forms[0]} scheduled workflows" (word or digit form) while the tree has ${scheduledCount} - the count claim and the tree disagree`,
    () => forms.some((form) => section.includes(`the ${form} scheduled workflows`)),
  );
});

// ── Cross-list coherence ──

test('the monitor watch list and WATCHED_SCHED agree on names for scheduled workflows', () => {
  const watched = monitorWatchList();
  const mismatches = watchedSchedRows().filter(
    (r) => watched.includes(r.name) === false && scheduledWorkflows().some((w) => w.file === r.file),
  );
  enforce(
    () => `WATCHED_SCHED display names drift from the monitor watch list: ${mismatches.map((r) => `${r.file} is "${r.name}"`).join(', ')}`,
    () => mismatches.length === 0,
  );
});

// ── The gate itself stays wired: the enforcement flip is one line ──

test('the grace-period switch is a pinned boolean, ready to flip', () => {
  // The owner ruling on #1200: warning-only for one release, then enforce.
  // This pin keeps the switch present and boolean so the enforcement step
  // is a one-line change with no test-body edits, and keeps the grace
  // period honest: WARNING_ONLY cannot be silently set to a truthy
  // non-boolean or removed without this test failing.
  assert.ok(
    /const WARNING_ONLY = (true|false);/.test(
      readFileSync(new URL('./scheduled-workflow-failure-signal-drift.test.mjs', import.meta.url), 'utf8'),
    ),
    'the WARNING_ONLY grace-period switch must stay a pinned boolean literal (owner ruling on #1200: warning-only first, then enforce)',
  );
});
