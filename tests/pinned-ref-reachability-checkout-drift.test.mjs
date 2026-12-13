import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the checkout wiring the pinned-ref-reachability verdict depends
// on (issue #1343): check_pinned_ref_reachability answers "is the
// registry's shared pin an ancestor of the default-branch tip?" from the
// LOCAL clone only, and a fetch-depth: 1 checkout never contains any
// commit below the tip - so on the default shallow checkout the check
// degraded to the visible-skip warning every night even with a perfectly
// healthy pin (the filed instance: pin 2cb2510, landed on main by the
// #1333 squash merge's re-pin, ancestor of the tip, still "skipped"
// because the depth-1 clone lacked the object). Auto-QA then filed the
// skip as a finding, so a nightly issue with no defect behind it.
//
// The three jobs that run the validator against this repository
// (marketplace-auto-qa.yml's nightly-scan, marketplace-quality.yml's
// static-validation and card-quality-gate) must check out full history,
// the same shape card-test-coverage-check.yml already uses for its own
// local-history query. These tests pin that wiring so a workflow edit
// that reverts a checkout to the shallow default fails here instead of
// silently re-arming the nightly false finding.
//
// This follows the convention tests/auto-qa-summary-drift.test.mjs set:
// docs and code cannot drift apart silently.

const autoQa = readFileSync(new URL('../.github/workflows/marketplace-auto-qa.yml', import.meta.url), 'utf8');
const quality = readFileSync(new URL('../.github/workflows/marketplace-quality.yml', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/scheduled-scan-alert-gap/detector-classes.md', import.meta.url), 'utf8');

// Every marketplace checkout in the two workflows, paired with the
// fetch-depth that follows it. A checkout with no `with:` block is the
// shallow default - the regression this suite exists to catch. The
// with:-block match uses horizontal whitespace only ([ \t]+), because
// \s+ also matches newlines and would swallow the following step.
function checkoutDepths(workflow) {
  const depths = [];
  const re = /- name: Checkout marketplace\n\s+#[^\n]*\n(\s+#[^\n]*\n)*\s+uses: actions\/checkout@[0-9a-f]+[^\n]*\n(?:[ \t]+with:\n((?:[ \t]+[^\n]+\n)+))?/g;
  let m;
  while ((m = re.exec(workflow)) !== null) {
    const withBlock = m[2] || '';
    const depth = withBlock.match(/fetch-depth:\s*(\d+)/);
    depths.push(depth ? depth[1] : 'default(1)');
  }
  return depths;
}

test('the nightly scan checks out full history for the reachability verdict', () => {
  const depths = checkoutDepths(autoQa);
  assert.ok(depths.length === 1,
    'marketplace-auto-qa.yml should have exactly one marketplace checkout; found ' + depths.length);
  assert.equal(depths[0], '0',
    'the nightly-scan checkout must use fetch-depth: 0 (check_pinned_ref_reachability needs the pinned commit in local git; issue #1343)');
});

test('both marketplace-quality jobs check out full history', () => {
  const depths = checkoutDepths(quality);
  assert.ok(depths.length === 2,
    'marketplace-quality.yml should have two marketplace checkouts (static-validation, card-quality-gate); found ' + depths.length);
  for (const depth of depths) {
    assert.equal(depth, '0',
      'every marketplace-quality.yml checkout must use fetch-depth: 0 (static mode runs check_pinned_ref_reachability; issue #1343)');
  }
});

test('the runbook records the clone-shape precondition beside the verdict', () => {
  // The detector-classes doc must keep teaching the reader that a skip
  // can be a clone artifact, and that CI's clone is full-history since
  // #1343's fix - so a future skip on CI is a real signal, not the
  // nightly false finding.
  assert.match(runbook, /fetch-depth: 0/,
    'the squash-merge-orphan section must name the CI clone shape (fetch-depth: 0) the verdict depends on');
});
