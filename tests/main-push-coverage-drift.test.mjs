// Guards the main-push runbook's scope against the workflow tree it
// describes (the #1200 class, its push-to-main leg). The scheduled-workflow
// drift gate (tests/scheduled-workflow-failure-signal-drift.test.mjs)
// derives the `schedule:`-bearing set and holds three lists to it; the
// `push: branches: [main]` set had no equivalent, and the gap was real:
// `shellcheck.yml` landed with a main-push trigger on 2026-12-13 (commit
// fcb7acc) while three runbook surfaces kept describing the workflow as
// PR-gated - `runbooks/monitor-ci-summary-gap.md` even stated it "cannot
// appear on a `workflow_run` watch list at all" - so a responder looking
// up "why did no alert fire for the red main push" was told the class
// cannot exist. This suite derives the push-to-main set from the tree and
// holds the runbook's scope surfaces to it in both directions:
//
//   1. every workflow whose `on:` carries `push: branches: [main]` must be
//      named in `runbooks/main-push-ci-failure-gap.md` (the Applies-to
//      header or the Scope Note's leg list) - the omission arm;
//   2. the runbook must state, for each such workflow, whether the failure
//      monitor watches its name - a workflow can be in scope and unwatched
//      (shellcheck, until the watch-list half lands), but the runbook must
//      not silently claim coverage a name-absent watch list does not give;
//   3. the monitor's watch list must name only real workflows (the same
//      dead-arm guard the scheduled gate carries), so a rename that orphans
//      a main-push leg's watch arm reddens here too;
//   4. the "cannot appear on a workflow_run watch list at all" wording
//      must not come back for a workflow that carries a main-push or
//      dispatch leg: a `workflow_run` arm can name any workflow that
//      records completed runs, and the sentence denies exactly that.
//
// The derivation is the scheduled gate's shape applied to the push leg:
// the set is read from each workflow file's own `on:` block, never pasted.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const WORKFLOWS_DIR = new URL('../.github/workflows/', import.meta.url);
const runbook = readFileSync(new URL('../runbooks/main-push-ci-failure-gap.md', import.meta.url), 'utf8');
const monitorRunbook = readFileSync(new URL('../runbooks/monitor-ci-summary-gap.md', import.meta.url), 'utf8');
const lintRunbook = readFileSync(new URL('../runbooks/lint-workflows-ci-summary-gap.md', import.meta.url), 'utf8');
const sloDoc = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const monitorWorkflow = readFileSync(new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url), 'utf8');

// ── Derivation: the push-to-main set from the workflow tree ──

/**
 * A workflow is in the push-to-main set when its top-level `on:` block
 * carries a `push:` key whose `branches:` list names `main`. The two-space
 * anchor keeps job-level or step-level matches out; the branches list is
 * read inside the push block only, so a `pull_request: branches: [main]`
 * (a PR-targeting leg) does not count.
 */
function pushToMainWorkflows() {
  const files = readdirSync(WORKFLOWS_DIR).filter((name) => name.endsWith('.yml'));
  const set = [];
  for (const file of files) {
    const text = readFileSync(new URL(file, WORKFLOWS_DIR), 'utf8');
    // Slice the top-level `on:` block: from `on:` to the next top-level key.
    const onMatch = text.match(/^on:\n((?:[ \t]+.*\n?)*)/m);
    if (!onMatch) continue;
    const onBlock = onMatch[1];
    const pushBlock = onBlock.match(/^  push:\n((?:    .*\n?)*)/m);
    if (!pushBlock) continue;
    if (/branches:.*\bmain\b/.test(pushBlock[1])) {
      set.push({ file, text });
    }
  }
  return set;
}

/** The quoted names under a workflow_run `workflows:` list. */
function monitorWatchList() {
  const section = monitorWorkflow.split('workflows:', 2)[1]?.split('types:', 1)[0] ?? '';
  const names = [];
  for (const line of section.split('\n')) {
    const match = line.match(/^\s*-\s*["']([^"']+)["']/);
    if (match) names.push(match[1]);
  }
  return names;
}

/** A workflow file's display name, when it carries one. */
function displayName(text) {
  const m = text.match(/^name:\s*(.+)$/m);
  return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : null;
}

const pushMain = pushToMainWorkflows();
const watched = monitorWatchList();

// The guard on the guard: a derivation that reads zero workflows (a
// trigger-shape change, a moved directory) would make every arm below
// vacuously green. The tree carried six push-to-main workflows when this
// suite landed (codeql, console-render-smoke, python-unit-tests,
// scorecard, shellcheck, ts-unit-tests); the count may change but not
// silently empty.
test('the push-to-main derivation found the workflows the tree carries', () => {
  assert.ok(
    pushMain.length >= 6,
    `the push-to-main derivation found only ${pushMain.length} workflows (expected at least the six the tree carried when this suite landed); if the trigger shape changed, update pushToMainWorkflows in this suite in the same change`,
  );
});

// ── The omission arm: every push-to-main workflow is in the runbook ──

test('every push-to-main workflow is named in the main-push runbook', () => {
  // The match accepts both the bare file name and the .github/workflows/
  // path form: the Applies-to header carries the full path, the Scope
  // Note's leg list the bare name.
  const missing = pushMain
    .filter((w) => !runbook.includes(`\`${w.file}\``) && !runbook.includes(`\`.github/workflows/${w.file}\``))
    .map((w) => w.file);
  assert.deepEqual(
    missing,
    [],
    `the main-push runbook never mentions push-to-main workflow(s): ${missing.join(', ')} - a workflow with a main-push trigger and no runbook coverage is instance of the #1200 class, push leg; name it in the Applies-to header or the Scope Note in the same PR that lands or finds it`,
  );
});

// ── The truth arm: the runbook states watched vs unwatched per name ──

test('the runbook names Shellcheck only in a sentence that states its watch state', () => {
  // The load-bearing example this suite landed over: shellcheck.yml's
  // main-push leg is unwatched while sibling surfaces claim PR-gatedness.
  // The pin is scoped to the Scope Note's shellcheck sentence so a future
  // watch-list landing flips this arm in the same change: while the name
  // stays off the monitor's list, the runbook must say "unwatched"; the
  // day a workflows-capable lane adds the name, the sentence and this pin
  // flip together (delete the arm or state watched).
  const shellcheckWatched = watched.includes('Shellcheck');
  const sentence = runbook
    .split('\n')
    .filter((line) => line.includes('`shellcheck.yml`'))
    .join('\n');
  assert.ok(
    sentence.length > 0,
    'the main-push runbook must name shellcheck.yml: its push-to-main leg is in the derived set',
  );
  if (!shellcheckWatched) {
    assert.match(
      sentence,
      /unwatched/i,
      'shellcheck.yml is not on the monitor watch list but the runbook\'s shellcheck sentence does not say "unwatched": a reader must not mistake the leg for covered (tracker #1426, the folded finding)',
    );
  }
});

// ── The dead-arm guard, push-leg edition ──

test('the monitor watch list names only real workflows', () => {
  const realNames = readdirSync(WORKFLOWS_DIR)
    .filter((name) => name.endsWith('.yml'))
    .map((name) => displayName(readFileSync(new URL(name, WORKFLOWS_DIR), 'utf8')))
    .filter(Boolean);
  const dead = watched.filter((n) => !realNames.includes(n));
  assert.deepEqual(
    dead,
    [],
    `workflow-failure-issue.yml's watch list names a workflow that does not exist: ${dead.join(', ')} - a renamed or deleted workflow leaves a dead watch arm, and a push-to-main leg it covered goes unalerted silently`,
  );
});

// ── The regression arm: the false claim must not come back ──

test('no surface claims a main-push workflow cannot appear on a watch list', () => {
  // The sentence this suite landed to retire (runbooks/monitor-ci-summary-gap.md
  // before 2026-12-20): "actionlint.yml / shellcheck.yml - are
  // `pull_request`-gated and so cannot appear on a `workflow_run` watch
  // list at all". False for any workflow with a completed-run-producing
  // leg; a `workflow_run` arm can name any workflow that records
  // completed runs. The doesNotMatch keeps the wording class out of every
  // surface this suite reads.
  const claim = /cannot appear on a `workflow_run` watch list at all/;
  for (const [doc, label] of [
    [monitorRunbook, 'runbooks/monitor-ci-summary-gap.md'],
    [lintRunbook, 'runbooks/lint-workflows-ci-summary-gap.md'],
    [runbook, 'runbooks/main-push-ci-failure-gap.md'],
  ]) {
    assert.doesNotMatch(
      doc,
      claim,
      `${label} claims a workflow "cannot appear on a workflow_run watch list at all": a workflow_run arm can name any workflow that records completed runs, and shellcheck.yml records them on its push-to-main and dispatch legs - state the real reason (the name is not on the list) instead (tracker #1426)`,
    );
  }
});

test('the SLO status notes state the trigger-split truth, not the never-sit claim', () => {
  // The fourth surface of the #1477 finding: runbooks/SLO.md's record-family
  // status note (the SLO 29 territory, landed with #1439) stated the lint
  // workflows "are `pull_request`-gated and so can never sit on a
  // `workflow_run` watch list" - true for actionlint.yml, false for
  // shellcheck.yml, which has carried push-to-main and dispatch legs since
  // it landed. #1477 retired the claim class from the three runbooks this
  // suite already reads but never read SLO.md, so the fourth surface
  // survived the fix that quoted it. Two arms:
  //   - the wording arm: the absolute cannot-watch claim must not come back
  //     in ANY form ("can never sit", "cannot appear") on any surface this
  //     suite reads, SLO.md included;
  //   - the truth arm: the SLO note must carry the split (actionlint
  //     pull_request-only vs shellcheck's push-to-main leg) so a reader of
  //     the status notes is not re-taught the belief.
  for (const [doc, label] of [
    [sloDoc, 'runbooks/SLO.md'],
    [monitorRunbook, 'runbooks/monitor-ci-summary-gap.md'],
    [lintRunbook, 'runbooks/lint-workflows-ci-summary-gap.md'],
    [runbook, 'runbooks/main-push-ci-failure-gap.md'],
  ]) {
    assert.doesNotMatch(
      doc,
      /can never sit on a `workflow_run` watch list/,
      `${label} still claims a lint workflow "can never sit on a workflow_run watch list": that is true only of actionlint.yml (pull_request-only); shellcheck.yml records completed runs on its push-to-main and dispatch legs, so the claim denies a real watchable surface (tracker #1426, the #1477 fourth surface)`,
    );
  }
  // The truth arm, SLO-specific: the correction must name the split. While
  // Shellcheck stays off the monitor's watch list the note's parenthetical
  // must keep the "because no one added it, not because the trigger shape
  // forbids it" division; the day a workflows-capable lane adds the name,
  // the note's belief framing goes stale with the runbook's unwatched
  // wording - flip them together in that change (the shellcheck-sentence
  // arm above forces the runbook half).
  if (!watched.includes('Shellcheck')) {
    assert.match(
      sloDoc,
      /true for `actionlint\.yml`, whose\s+only trigger is `pull_request`, but false for `shellcheck\.yml`/,
      'the SLO status note must keep the actionlint-vs-shellcheck trigger split: the note is the record of what the #1439 finding believed and #1477 corrected, and without the split a reader re-learns the disproven belief',
    );
  }
});

test('the lint runbook no longer calls both lint workflows PR-gated without qualification', () => {
  // The sibling false claim: "the last PR-gated checks in this repository"
  // described a workflow that carries a main-push trigger. The retirement
  // shape: the sentence now reads "the last repo-local checks" with a
  // parenthetical naming the trigger split; this pin holds the corrected
  // form and fails if the unqualified PR-gated claim returns.
  assert.doesNotMatch(
    lintRunbook,
    /are the last PR-gated checks in this repository/,
    'the lint runbook still calls the two lint workflows "the last PR-gated checks" without qualification: shellcheck.yml carries push: branches: [main], so the claim denies an unwatched failure surface (tracker #1426); keep the qualified form that names the trigger split',
  );
  assert.match(
    lintRunbook,
    /push: branches: \[main\]/,
    'the lint runbook must keep naming shellcheck.yml\'s push-to-main trigger (the trigger split parenthetical): without it the two workflows read as trigger-identical again',
  );
});
