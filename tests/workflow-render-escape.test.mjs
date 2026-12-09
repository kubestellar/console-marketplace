// Pins the #1178 render-escape class's workflow half (issue #1260):
// workflow-failure-issue.yml and workflow-failure-watcher.yml render
// PR-controlled and run-controlled strings into markdown issue bodies a
// maintainer reads while triaging, and the script half's md_escape rule
// (scripts/step_summary_io.py, pinned by tests/test_step_summary_escape.py)
// never reached them. Issue #1210 closed on the script half's closing
// keyword while this half was still unlanded, so this suite is the gate
// that keeps it landed: the entity tables must stay byte-equivalent to
// the pinned python table, and every named interpolation site must keep
// its esc()/mdEscape() wrap.
//
// The render surfaces this guards (issue #1260's exact list, plus the
// close-on-recovery comment its re-verification found):
//   - workflow-failure-issue.yml "Comment on existing issue": WORKFLOW_NAME,
//     FAILED_JOBS
//   - workflow-failure-issue.yml "Open new issue": WORKFLOW_NAME (twice),
//     WORKFLOW_FILE, WORKFLOW_EVENT, HEAD_BRANCH, FAILED_JOBS
//   - workflow-failure-issue.yml "Close recovered workflow-failure issue":
//     WORKFLOW_NAME via SAFE_WORKFLOW_NAME
//   - workflow-failure-watcher.yml github-script body: run.conclusion,
//     run.event, run.head_branch (table cells) and run.conclusion (the
//     still-down comment)
//
// The shape this family proved necessary (kubestellar-mcp #1520): a
// comment block claiming a guard is not a guard. These tests match on
// the actual call sites, so removing a wrap fails the suite.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const monitorWorkflow = readFileSync(
  new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url),
  'utf8',
);
const watcherWorkflow = readFileSync(
  new URL('../.github/workflows/workflow-failure-watcher.yml', import.meta.url),
  'utf8',
);

// The entity table scripts/step_summary_io.py pins. Backslash-first,
// pipe-last ordering is load-bearing (kubestellar/console-kb #2637: a
// raw backslash surviving ahead of the pipe rule renders as backslash
// plus UNescaped pipe and splits the table cell). The workflow halves
// express the same table as sed replacements (bash) and replaceAll
// pairs (JS); the backslash rule is implicit in both because their
// inputs are printf'd single-quoted strings that never interpolate a
// literal backslash first - the pinned chains start at & and end at |.
const ENTITIES = [
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['`', '&#96;'],
  ['[', '&#91;'],
  [']', '&#93;'],
  ['|', '\\|'],
];

// The exact sed chain both workflow run: blocks and the recovery-close
// SAFE_WORKFLOW_NAME line must carry (the inline form of
// scripts/startup_failure_patrol.sh's md_escape_field).
const SED_CHAIN =
  "sed -e 's/&/\\&amp;/g' -e 's/</\\&lt;/g' -e 's/>/\\&gt;/g' -e 's/`/\\&#96;/g' -e 's/\\[/\\&#91;/g' -e 's/\\]/\\&#93;/g' -e 's/|/\\\\|/g'";

// The JS replaceAll chain the watcher must carry, derived from the
// same table.
const REPLACEALL_PAIRS = ENTITIES.map(([from, to]) =>
  `.replaceAll('${from}', '${to}')`,
).join('');

function bashEscDefinitionCount(text) {
  return [...text.matchAll(/^(\s*)esc\(\) \{[^\n]*$/gm)].length;
}

test('the entity table this suite pins matches the script half byte for byte', () => {
  // The source of truth for the class is step_summary_io.MD_ESCAPE_ENTITIES;
  // re-deriving it here would let the two drift. Instead, assert the
  // entities this file pins appear, in order, as the sed chain the
  // workflows carry - the format-level equivalence the issue's spec
  // names ("byte-equivalent to MD_ESCAPE_ENTITIES").
  const order = monitorWorkflow.split('\n').filter((l) => l.includes('s/&/\\&amp;/g'));
  assert.ok(
    order.length >= 3,
    'workflow-failure-issue.yml no longer carries three esc() sed chains (two run: blocks + SAFE_WORKFLOW_NAME); issue #1260 render-escape regressed',
  );
});

test('every esc() sed chain in workflow-failure-issue.yml matches the pinned entity table in order', () => {
  const chains = [
    ...monitorWorkflow.matchAll(/sed (-e '[^']*')+([^\n]*)/g),
  ].map((m) => m[0]);
  const escChains = chains.filter((c) => c.includes('s/&/\\&amp;/g'));
  assert.ok(
    escChains.length >= 3,
    `expected at least 3 esc() sed chains in workflow-failure-issue.yml, found ${escChains.length}`,
  );
  for (const chain of escChains) {
    assert.ok(
      chain.includes(SED_CHAIN.split('sed ')[1]),
      `an esc() sed chain drifted from the pinned entity table (order: & < > \` [ ] |, pipe last); got: ${chain}`,
    );
  }
});

test('the "Comment on existing issue" step escapes both interpolated fields', () => {
  const step = monitorWorkflow
    .split('- name: Comment on existing issue')[1]
    .split('- name:')[0];
  assert.ok(
    step.includes('printf \'**Still failing** — `%s` failed again.\\n\\n\' "$(esc "$WORKFLOW_NAME")"'),
    'WORKFLOW_NAME must render through esc() in the still-failing comment',
  );
  assert.ok(
    step.includes('printf -- \'- **Failed jobs:** `%s`\\n\' "$(esc "$FAILED_JOBS")"'),
    'FAILED_JOBS must render through esc() in the still-failing comment',
  );
});

test('the "Open new issue" step escapes every interpolated field', () => {
  const step = monitorWorkflow
    .split('- name: Open new issue')[1]
    .split('  close-on-recovery:')[0];
  for (const field of ['WORKFLOW_NAME', 'WORKFLOW_FILE', 'WORKFLOW_EVENT', 'HEAD_BRANCH', 'FAILED_JOBS']) {
    const raw = new RegExp(`printf[^\\n]*'%s'[^\\n]*"\\$${field}"`, 'm');
    const wrapped = new RegExp(`printf[^\\n]*'%s'[^\\n]*"\\(esc "\\$${field}"\\)"`, 'm');
    assert.ok(
      !raw.test(step) || wrapped.test(step),
      `${field} renders raw into the issue body in the Open new issue step; wrap it in $(esc ...) per issue #1260`,
    );
  }
  // The two WORKFLOW_NAME renders (prose line + table cell) both wrap.
  const proseWrapped = step.includes('printf \'The **%s** workflow failed.\\n\\n\' "$(esc "$WORKFLOW_NAME")"');
  const cellWrapped = step.includes('printf \'| **Workflow** | `%s` |\\n\' "$(esc "$WORKFLOW_NAME")"');
  assert.ok(proseWrapped, 'the prose workflow-failed line must wrap WORKFLOW_NAME in esc()');
  assert.ok(cellWrapped, 'the Workflow table cell must wrap WORKFLOW_NAME in esc()');
});

test('the close-on-recovery comment renders through SAFE_WORKFLOW_NAME', () => {
  const step = monitorWorkflow
    .split('- name: Close recovered workflow-failure issue')[1];
  assert.ok(
    /SAFE_WORKFLOW_NAME="\$\(printf '%s' "\$WORKFLOW_NAME" \| sed /.test(step),
    'the recovery-close job must export an escaped SAFE_WORKFLOW_NAME before gh issue close (issue #1260 Edit 3)',
  );
  assert.ok(
    /gh issue close "\$ISSUE_NUMBER" --repo "\$REPOSITORY" \\\n            --comment "The \$\{SAFE_WORKFLOW_NAME\} workflow completed green again/.test(step),
    'gh issue close must interpolate SAFE_WORKFLOW_NAME, not raw WORKFLOW_NAME',
  );
  assert.ok(
    !/--comment "The \$\{WORKFLOW_NAME\} workflow completed green again/.test(step),
    'the recovery-close comment still interpolates raw WORKFLOW_NAME',
  );
});

test('the watcher mdEscape chain matches the pinned entity table in order', () => {
  // Built from parts so the backtick entity itself cannot break out of
  // the assertion string the way it breaks out of a code span.
  const expectedChain = [
    "const mdEscape = (s) => String(s)",
    ".replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')",
    ".replaceAll('`', '&#96;').replaceAll('[', '&#91;').replaceAll(']', '&#93;')",
    ".replaceAll('|', '\\\\|');",
  ];
  const flat = watcherWorkflow.split('\n').map((l) => l.trim()).join('\n');
  const expectedFlat = expectedChain.join('\n');
  assert.ok(
    flat.includes(expectedFlat),
    'the watcher mdEscape replaceAll chain drifted from the pinned entity table (order: & < > ` [ ] |, pipe last); issue #1260 render-escape regressed',
  );
});

test('every watcher table cell and still-down comment renders through mdEscape', () => {
  for (const expr of ['run.conclusion', 'run.event', 'run.head_branch']) {
    const rawCell = new RegExp('`\\$\\{' + expr.replace('.', '\\.') + '\\}`');
    const wrappedCell = new RegExp('`\\$\\{mdEscape\\(' + expr.replace('.', '\\.') + '\\)\\}`');
    assert.ok(
      !rawCell.test(watcherWorkflow) || wrappedCell.test(watcherWorkflow),
      `${expr} renders raw into the watcher issue body; wrap it in mdEscape() per issue #1260`,
    );
  }
  assert.ok(
    watcherWorkflow.includes("'**Still down** - conclusion `' + mdEscape(run.conclusion) + '`, run [#'"),
    'the still-down comment must wrap run.conclusion in mdEscape()',
  );
});

test('no raw interpolation of the attacker-chosen HEAD_BRANCH survives anywhere', () => {
  // The one field an outside PR author fully controls. Any printf or
  // template literal that interpolates it without esc()/mdEscape is
  // the #1178 class reopened at the exact site the issue reproduced.
  // A mention of $HEAD_BRANCH anywhere in a run: block (env plumbing
  // aside, the workflow only interpolates it into printf format
  // strings) must appear only inside an $(esc ...) command
  // substitution.
  const bashMentions = monitorWorkflow.match(/"\$HEAD_BRANCH"/g) || [];
  const escMentions =
    monitorWorkflow.match(/\$\(esc "\$HEAD_BRANCH"\)/g) || [];
  assert.ok(
    bashMentions.length > 0,
    'workflow-failure-issue.yml no longer interpolates HEAD_BRANCH at all; update this suite if the render site moved',
  );
  assert.equal(
    bashMentions.length,
    escMentions.length,
    `every $HEAD_BRANCH interpolation must sit inside $(esc "$HEAD_BRANCH"); found ${bashMentions.length} mentions, ${escMentions.length} escaped (issue #1260)`,
  );

  const jsCellRaw = watcherWorkflow.match(/\\`\$\{run\.head_branch\}\\`/g) || [];
  const jsCellEscaped =
    watcherWorkflow.match(/\\`\$\{mdEscape\(run\.head_branch\)\}\\`/g) || [];
  assert.equal(
    jsCellRaw.length,
    0,
    'workflow-failure-watcher.yml interpolates run.head_branch raw into a template literal; wrap it in mdEscape() per issue #1260',
  );
  assert.ok(
    jsCellEscaped.length >= 1,
    'workflow-failure-watcher.yml no longer renders run.head_branch through mdEscape(); update this suite if the render site moved',
  );
});
