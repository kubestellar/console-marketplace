import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the rollback cross-reference between runbooks/registry-incident-response.md
// and the merge shapes this repository actually produces (issue #1573).
//
// The runbook's rollback premise was written when every merge to main was a
// single-parent squash (tide.merge_method: squash in .prow.yaml). Since then the
// repository also receives two-parent "Merge pull request #N" commits from prow and
// single-parent squashes from hive-lane/dependabot merges through the GitHub API,
// and `git revert --no-edit SHA` is fatal on every two-parent merge commit:
// "error: commit ... is a merge but no -m option was given". A responder following
// the runbook mid-incident hit that fatal error with no rollback branch created.
//
// These tests fail when:
//   - the runbook re-states the universal squash-merge premise ("each merge to
//     main is a single commit") as fact;
//   - the revert command loses its `-m 1` form for two-parent merge commits;
//   - the runbook stops naming how to tell the two shapes apart (the parent-list
//     check), so a responder cannot classify the offending commit before reverting;
//   - the .prow.yaml tide.merge_method citation stops matching the live config.

const runbook = readFileSync(new URL('../runbooks/registry-incident-response.md', import.meta.url), 'utf8');
const prowConfig = readFileSync(new URL('../.prow.yaml', import.meta.url), 'utf8');

// Extract the runbook's "## Rolling Back" section (where the revert commands live).
const rollback = runbook.split('## Rolling Back', 2)[1].split('\n## ', 1)[0];
// Extract the runbook's "## Immediate Triage" section (where the shape check lives).
const triage = runbook.split('## Immediate Triage', 2)[1].split('\n## ', 1)[0];

test('the runbook does not teach the universal squash-merge premise', () => {
  assert.doesNotMatch(
    runbook,
    /each merge to `?main`? is a single commit/,
    'the original defect: two merge shapes are live simultaneously (prow two-parent merges and single-parent squashes); the premise must stay qualified',
  );
  assert.doesNotMatch(
    runbook,
    /This repo squash-merges PRs/,
    'the stale premise sentence; .prow.yaml tide.merge_method governs only prow merges, not hive-lane or dependabot merges',
  );
});

test('the runbook names both merge shapes and how to tell them apart', () => {
  assert.match(
    triage,
    /two-parent/,
    'triage must name the two-parent merge shape (the majority of merges to main)',
  );
  assert.match(
    triage,
    /single-parent squash/,
    'triage must name the single-parent squash shape (hive-lane and dependabot merges)',
  );
  assert.match(
    triage,
    /%P|git log --format/,
    'triage must give the parent-list command that distinguishes the shapes (two SHAs = merge commit)',
  );
});

test('the revert command covers both merge shapes', () => {
  assert.match(
    rollback,
    /git revert --no-edit -m 1 <offending-commit-sha>/,
    'the two-parent merge commit form: revert main\'s first-parent side with -m 1; a plain revert is fatal on every merge commit',
  );
  assert.match(
    rollback,
    /git revert --no-edit <offending-commit-sha>/,
    'the single-parent squash form: plain revert',
  );
});

test('the runbook warns that a plain revert is fatal on merge commits', () => {
  assert.match(
    rollback,
    /-m 1.*fatal|fatal.*-m 1|is a merge but no -m option/,
    'a responder who reaches for the plain form on a merge commit must learn why it fails from the runbook itself',
  );
});

test('the .prow.yaml citation still matches the live config', () => {
  assert.match(
    prowConfig,
    /merge_method:/,
    '.prow.yaml no longer sets tide.merge_method; update the runbook\'s citation in the same change',
  );
  assert.match(
    prowConfig,
    /kubestellar\/console-marketplace: squash/,
    'tide.merge_method for this repository changed; the runbook\'s qualification of what prow governs must be re-checked',
  );
});
