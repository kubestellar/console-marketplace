// The PR-description vector aimed at the AUTO-FILED workflow-failure
// issues themselves (issue #1415, the 2026-12-16 #1396 instance): a fix
// PR whose description carries Closes #N on a monitor-filed
// `Workflow failure:` issue closes it at merge time, two seconds after
// the fix lands, while the workflow's post-fix state is still unobserved
// on main - bypassing the close-on-recovery job that exists precisely to
// convert "the fix merged" into "the workflow was observed green" before
// the signal disappears.
//
// The tracker-contract registry in
// tests/closing-keyword-tracker-collision.test.mjs cannot cover this
// class: its extraction shape is doc-citation state (a number the docs
// cite under a registered contract phrase), while an auto-filed issue's
// close condition is RUN state (a green run on main), which no doc
// citation expresses. This suite is the run-state-shaped sibling:
//
//   1. a doc pin: both runbooks that document the auto-filed lifecycle
//      (main-push-ci-failure-gap.md's "Closing the Auto-Filed Issue
//      After Recovery" section and scheduled-scan-alert-gap/runbook.md's
//      "Verifying Recovery" section) state the fix-PR citation rule
//      (Refs #N, never a closing keyword), so the convention the #1396
//      lane never saw is written where the next lane will read it;
//   2. a live pin: the most recently MERGED PR whose body carries a
//      closing keyword aimed at an issue titled "Workflow failure: ..."
//      must not exist while that workflow's newest run on main is not
//      green - the exact post-merge state #1396 was caught in.
//
// The live half mirrors the liveness test's network contract (anonymous
// fetch, visible skip on network failure or rate limit, never fail a PR
// on the network) and only ever inspects MERGED PRs (a closing keyword
// in an OPEN PR body is the writing-rule violation the runbook covers;
// it closes nothing until merge).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const mainPushRunbook = readFileSync(
  new URL('../runbooks/main-push-ci-failure-gap.md', import.meta.url),
  'utf8',
);
const scanAlertRunbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/runbook.md', import.meta.url),
  'utf8',
);

const REPO = 'kubestellar/console-marketplace';
const API = `https://api.github.com/repos/${REPO}`;
// History floor: PRs merged BEFORE this timestamp are the class's
// pre-rule history (the #1396 and #1410 instances the rule postdates)
// and are not re-flagged — the same reason the closing-keyword suite
// scans from floor commit 74933580 ("re-flagging immutable history
// forever would keep this test permanently red"). Every PR merged
// after the floor is bound by the rule from the moment it lands.
const MERGED_SINCE_FLOOR = '2026-12-17T00:00:00Z';
// The auto-filed title prefix workflow-failure-issue.yml files under.
const AUTOFILED_TITLE_PREFIX = 'Workflow failure:';
// Closing keywords GitHub honors in a PR body (same set as the
// closing-keyword suite; GitHub's documented list).
const CLOSING_KEYWORD_RE =
  /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)\s*:?\s+(?:https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/)?#(\d+)/gi;

test('main-push runbook states the fix-PR citation rule for auto-filed issues (issue #1415)', () => {
  const section = mainPushRunbook.split('## Closing the Auto-Filed Issue After Recovery', 2)[1]?.split('\n## ', 1)[0] ?? '';
  assert.ok(
    section.length > 0,
    'the "Closing the Auto-Filed Issue After Recovery" section is gone; re-home the fix-PR citation rule with it',
  );
  assert.ok(
    /cites its issue with `Refs #N`, never/i.test(section),
    'the section no longer states the Refs-only citation rule for fix PRs; the #1396 class returns',
  );
  assert.ok(
    /close-on-recovery` job above is\n? the only close path/i.test(section.replace(/\n/g, ' ').replace(/ {2,}/g, ' ')) ||
      /close-on-recovery[^.]*is the only close path/i.test(section),
    'the section no longer names close-on-recovery as the only close path for auto-filed issues',
  );
  assert.ok(
    section.includes('#1396'),
    'the section no longer cites the #1396 instance as the measured evidence for the rule',
  );
});

test('scheduled-scan runbook states the fix-PR citation rule in Verifying Recovery (issue #1415)', () => {
  const section = scanAlertRunbook.split('## Verifying Recovery', 2)[1]?.split('\n## ', 1)[0] ?? '';
  assert.ok(
    section.length > 0,
    'the "Verifying Recovery" section is gone; re-home the fix-PR citation rule with it',
  );
  assert.ok(
    /must NOT cite the auto-filed issue with a\s*closing keyword/i.test(section.replace(/\n/g, ' ').replace(/ {2,}/g, ' ')),
    'the Verifying Recovery section no longer warns against closing keywords on fix PRs; the #1396 class returns',
  );
  assert.ok(
    /Cite the issue as `Refs #N`/.test(section),
    'the Verifying Recovery section no longer states the Refs-only citation shape',
  );
});

test('closing keywords aimed at an auto-filed issue whose workflow is not green fail this suite (issue #1415)', { timeout: 30000 }, async () => {
  // The live half: scan recently MERGED PR bodies (the vector's own
  // detection surface) for a closing keyword aimed at an issue titled
  // "Workflow failure: ...", then check that issue's workflow state.
  // The check converts the #1396 post-state (issue closed by keyword,
  // workflow red/unobserved) into an automated red on the next push.
  let prs;
  try {
    const response = await fetch(`${API}/pulls?state=closed&sort=updated&direction=desc&per_page=30`, {
      headers: { 'User-Agent': 'console-marketplace-fix-pr-citation-guard', Accept: 'application/vnd.github+json' },
    });
    if (response.status === 403 || response.status === 429) {
      console.log(`fix-pr citation: SKIPPED (API rate-limited, HTTP ${response.status})`);
      return;
    }
    assert.ok(response.ok, `GitHub API returned HTTP ${response.status} listing PRs; fix the URL or the API contract`);
    prs = await response.json();
  } catch (error) {
    console.log(`fix-pr citation: SKIPPED (network unreachable: ${error.message})`);
    return;
  }

  for (const pr of prs) {
    if (!pr.merged_at) continue; // closed-unmerged PRs close nothing
    if (pr.merged_at < MERGED_SINCE_FLOOR) continue; // pre-rule history
    const hits = [...pr.body.matchAll(CLOSING_KEYWORD_RE)];
    if (hits.length === 0) continue;
    // Resolve each cited number; only auto-filed titles are in scope.
    for (const hit of hits) {
      const number = hit[1];
      let issue;
      try {
        const response = await fetch(`${API}/issues/${number}`, {
          headers: { 'User-Agent': 'console-marketplace-fix-pr-citation-guard', Accept: 'application/vnd.github+json' },
        });
        if (response.status === 403 || response.status === 429) {
          console.log(`fix-pr citation: SKIPPED for issue #${number} (API rate-limited, HTTP ${response.status})`);
          return;
        }
        if (!response.ok) continue; // deleted/inaccessible: not in scope
        issue = await response.json();
      } catch (error) {
        console.log(`fix-pr citation: SKIPPED for issue #${number} (network unreachable: ${error.message})`);
        return;
      }
      if (!issue.title.startsWith(AUTOFILED_TITLE_PREFIX)) continue;
      // The cited issue is auto-filed: the workflow name is the rest of
      // the title. Its newest run on main must be green for the keyword
      // close to have been legitimate; anything else is the #1396 class.
      const workflowName = issue.title.slice(AUTOFILED_TITLE_PREFIX.length).trim();
      let runs;
      try {
        const response = await fetch(
          `${API}/actions/workflows?per_page=100`,
          { headers: { 'User-Agent': 'console-marketplace-fix-pr-citation-guard', Accept: 'application/vnd.github+json' } },
        );
        if (response.status === 403 || response.status === 429) {
          console.log(`fix-pr citation: SKIPPED (API rate-limited, HTTP ${response.status})`);
          return;
        }
        if (!response.ok) continue;
        const workflows = await response.json();
        const match = workflows.workflows.find((w) => w.name === workflowName || w.path.endsWith(`${workflowName}.yml`));
        if (!match) continue; // workflow renamed/removed: not checkable
        const runResponse = await fetch(
          `${API}/actions/workflows/${match.id}/runs?branch=main&per_page=10`,
          { headers: { 'User-Agent': 'console-marketplace-fix-pr-citation-guard', Accept: 'application/vnd.github+json' } },
        );
        if (runResponse.status === 403 || runResponse.status === 429) {
          console.log(`fix-pr citation: SKIPPED (API rate-limited, HTTP ${runResponse.status})`);
          return;
        }
        if (!runResponse.ok) continue;
        runs = await runResponse.json();
      } catch (error) {
        console.log(`fix-pr citation: SKIPPED for ${workflowName} (network unreachable: ${error.message})`);
        return;
      }
      // The runs that existed at close time: only runs that STARTED
      // before the merge count, because a run started after the merge
      // (like Python Unit Tests' 20:42:21Z green run, one minute after
      // PR #1411 merged at 20:41:17Z) is post-fix evidence the keyword
      // close never waited for. This is the run-state check the
      // tracker-contract registry cannot express.
      const mergedAt = new Date(pr.merged_at);
      const runsAtClose = runs.workflow_runs.filter(
        (r) => new Date(r.run_started_at ?? r.created_at) < mergedAt,
      );
      const newestAtClose = runsAtClose[0]; // API returns newest-first
      const greenAtClose = newestAtClose && newestAtClose.conclusion === 'success';
      assert.ok(
        greenAtClose,
        `PR #${pr.number} (merged ${pr.merged_at}) carried "${hit[0]}" on auto-filed issue #${number} (${issue.title}), but ${workflowName}'s newest run on main that existed at close time was ${newestAtClose ? `${newestAtClose.conclusion} (${newestAtClose.run_started_at ?? newestAtClose.created_at})` : 'none (zero pre-merge runs)'}: the closing keyword bypassed close-on-recovery and closed the issue before any green run verified the fix (issue #1415; runbooks/main-push-ci-failure-gap.md, "Closing the Auto-Filed Issue After Recovery"). Reopen the issue (gh issue reopen ${number} --repo ${REPO}) and let the recovery-close job close it on the green run.`,
      );
    }
  }
});
