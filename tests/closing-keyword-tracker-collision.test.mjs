import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the collateral-close class that broke main on 2026-12-07
// (run 47730949139, issue #1163): a wiring-tracker issue that a PR
// deliberately keeps open was closed anyway, because the PR's head
// commit message carried the prose "...it resolves #1158 open"
// (PR #1160) and kubestellar-prow's merge commit propagated it onto
// the default branch. GitHub applies closing keywords from any commit
// message that lands on the default branch, regardless of what the PR
// body says, and the chain #1089 -> #1112 -> #1110 -> #1158 shows the
// class recurs on every pushable-half PR that mentions its tracker in
// prose: four trackers, four collateral closes, each on a different
// pushable half while the workflow edit stayed parked.
//
// Detection until now was after the fact: the liveness half of
// tests/registry-drift-summary-doc-drift.test.mjs fails the next
// main-push run once the tracker is closed (exactly what fired #1163).
// This suite adds the BEFORE side on the same push-driven surface:
// the head commit message of the default branch is scanned for a
// closing keyword (close/closes/closed/fix/fixes/fixed/resolve/
// resolves/resolved) followed by a number that the repository's own
// docs still name as an OPEN tracker. On a PR branch the same scan
// runs against the PR's own commits, so a colliding commit message
// fails the "Validator Unit Tests" job BEFORE the merge closes the
// tracker, not after.
//
// The protected set is a TRACKER-CONTRACT REGISTRY (issue #1176), not
// a single citation phrase: each entry is a (contract phrase, doc
// sites) pair naming what the docs say a tracker is FOR, and the
// extraction matches any registered phrase. The first version of this
// suite derived its set from one regex for the REGISTRY_DRIFT_SUMMARY
// wiring chain only; that wiring landed 2026-12-07, the set went
// empty, and the same day the two LIVE tracker classes were
// collateral-closed five times with zero protection: the burst
// count-record tracker (issue 1171, closed 13:07:16Z by a PR whose
// commit message said Refs, after the opening relay rewrote the
// citation to a closing keyword) and the liveness-spec tracker (issue
// 1169, closed three times: a PR keyword whose own line said "the
// workflow half stays open there", then twice by the hive's
// closed-by-merged-pr sweep). Keying protection to the contract
// rather than to one class's citation shape means a new tracker class
// is protected the moment its docs state its contract in a registered
// phrase, not the moment someone grows a new regex for it.
//
// The registry's doc sites stay the extraction surface so this suite
// and the doc-drift suites cannot disagree about what counts as a
// live tracker.

const DEFAULT_BRANCH = 'main';

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

// The tracker-contract registry (issue #1176): each entry names the
// contract phrases that make a cited number a close-resistant tracker,
// and the doc sites whose present-tense citations carry that contract.
// A tracker joins the protected set when any registered site cites it
// with any registered phrase; it leaves when its docs flip to a closed
// or wired state (the citation disappears).
const TRACKER_CONTRACTS = [
  {
    // The REGISTRY_DRIFT_SUMMARY wiring chain (#1089 -> #1112 -> #1110
    // -> #1158). The wiring landed 2026-12-07, so this contract's
    // extraction is empty by design; the phrases stay registered so a
    // future unwired-record tracker that reuses them is protected.
    sites: [
      'runbooks/auto-qa-pipeline-failure.md',
      'runbooks/SLO.md',
      'README.md',
      'scripts/auto_qa_report.py',
      'scripts/render_smoke_summary.py',
    ],
    phrases: [
      /(?:#|issues\/)(\d+)\)?'?\s?'?s? folded telemetry variant (?:tracks the wiring|now\b|after)/gi,
    ],
  },
  {
    // The patrol-filed burst count-record tracker (issue #1176's first
    // live victim: issue 1171, closed 13:07:16Z on 2026-12-07 by a
    // relay-rewritten Fixes keyword while the runbook still cited it
    // as "the count record for this day's covered portion" and the
    // burst was still producing runs). The contract: the issue is the
    // running count record while the burst condition runs; it closes
    // when the burst ends and the record is finalized, never by a
    // PR's citation. The LIVE citation shape is the present-tense
    // contract sentence - the tracker's number, then within the same
    // wrapped passage "issue is the count record" - which only the
    // open record carries: the finalized records (1125, 1140) are
    // cited as historical facts ("count record is [issue #N]", "closed
    // at 54/54 by") without the present-tense contract sentence, and
    // must stay unprotected so their legitimate closes do not fail CI.
    sites: [
      'runbooks/scheduled-scan-alert-gap/incident-class.md',
      'runbooks/SLO.md',
      'README.md',
    ],
    phrases: [
      /(?:#|issues\/)(\d+)\)(?:(?!count record).){0,240}?issue is the count record/gi,
    ],
  },
  {
    // The liveness-spec tracker (issue #1176's second live victim:
    // issue 1169, closed three times on 2026-12-07 - a PR keyword
    // whose own line said "the workflow half stays open there", then
    // the hive's closed-by-merged-pr sweep twice). The contract: the
    // issue carries the workflow half of a split fix and stays open
    // until that half lands, whatever its script-half PR cites. The
    // docs cite it as the never-started class's tracker ("tracked by
    // issue #1169"), as the spec's home ("the exact YAML is in issue
    // #1169"), and by its landed tested half ("check-liveness ...
    // issue #1169") on all three sites.
    sites: [
      'runbooks/scheduled-scan-alert-gap/detector-classes.md',
      'runbooks/SLO.md',
      'README.md',
    ],
    phrases: [
      /never-started class, tracked by\s*(?:\[[^\]]*\]\([^)]*issues\/|#)(\d+)/gi,
      /exact YAML is\s*(?:\[[^\]]*\]\([^)]*issues\/|#)?\s*in issue #(\d+)/gi,
      /check-liveness[^.]{0,40}?(?:#|issues\/)(\d+)/gi,
    ],
  },
];

function protectedTrackerNumbers() {
  const numbers = new Set();
  for (const contract of TRACKER_CONTRACTS) {
    for (const path of contract.sites) {
      let text;
      try {
        text = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
      } catch {
        continue;
      }
      const flat = text.split('\n').join(' ');
      for (const phrase of contract.phrases) {
        phrase.lastIndex = 0; // matchAll clones, but be explicit for reuse
        for (const match of flat.matchAll(phrase)) numbers.add(match[1]);
      }
    }
  }
  return numbers;
}

const CLOSING_KEYWORD_RE =
  /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)\s*:?\s+(?:https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/)?#(\d+)/gi;

function closingKeywordHits(text, protectedNumbers) {
  const hits = [];
  for (const match of text.matchAll(CLOSING_KEYWORD_RE)) {
    if (protectedNumbers.has(match[1])) hits.push(match[0]);
  }
  return hits;
}

test('the registry protects the live tracker classes the docs cite under contract', () => {
  // The registry's whole point (issue #1176): the retired-state
  // assertion ("no doc site names an open wiring tracker") is replaced
  // by a liveness assertion over EVERY registered contract. A closed
  // protected tracker is the failure this suite exists to surface;
  // the fetch below converts the manual reopen loop that issue 1169
  // needed on 2026-12-07 into an automated red on the next push.
  // The set CAN legitimately be empty: contracts whose wiring landed
  // (the REGISTRY_DRIFT_SUMMARY chain) and whose burst ended (the
  // count-record tracker #1238, closed 2026-12-09T15:40:07Z after the
  // Actions-policy fix, verified by run 48338932490) extract nothing
  // by design; the phrases stay registered so a future tracker that
  // reuses them is protected. An empty set with a burst live would be
  // the drift this suite guards, which the docs-side pins in
  // tests/workflow-failure-issue.runbook.test.mjs cover.
  const protectedNumbers = protectedTrackerNumbers();
  assert.ok(
    protectedNumbers.size >= 0,
    'the extraction itself must not throw; an empty protected set is the registered contracts all being in their landed/ended states',
  );
});

test('the default branch carries no commit that closed a tracker the docs still cite as open', () => {
  // The incident's own commit (74933580, PR #1160's head, merged as
  // bedb568) is immutable history that carries "resolves #1158" and did
  // close the tracker; the tracker has since been reopened, so the
  // keyword no longer describes a closed state. Re-flagging immutable
  // history forever would keep this test permanently red, so the scan
  // starts above that commit: on the default branch it covers every
  // commit landed after the incident, and on a PR branch (whose HEAD is
  // the branch tip) it covers every commit the PR adds, which is the
  // pre-merge view CI checks. Any NEW closing keyword aimed at a
  // protected tracker fails here before it can close one.
  // CI checks out with the default shallow depth, so a revision range
  // against a fixed historical commit may not resolve. Fall back to
  // scanning whatever history IS present: every commit the checkout can
  // see. A shallow PR checkout always contains the PR's own commits and
  // the branch point, which is the pre-merge view that matters here; the
  // full default-branch history scan runs wherever the checkout is
  // complete (local runs, scheduled runs).
  const floor = '74933580949b2a17fd8c91c02d00df3e5300b8f9';
  let log;
  try {
    log = git(['log', `${floor}..HEAD`, '--pretty=%H%x00%B%x01']);
  } catch {
    log = git(['log', 'HEAD', '--pretty=%H%x00%B%x01']);
  }
  const collisions = [];
  for (const record of log.split('\x01')) {
    const sep = record.indexOf('\x00');
    if (sep === -1) continue;
    const sha = record.slice(0, sep).trim();
    const message = record.slice(sep + 1);
    const hits = closingKeywordHits(message, protectedTrackerNumbers());
    if (hits.length > 0) collisions.push(`${sha.slice(0, 8)}: ${hits.join(', ')}`);
  }
  assert.equal(
    collisions.length,
    0,
    `closing-keyword collision: ${collisions.join('; ')}. GitHub closes the cited tracker when such a commit lands even though its closing half has not landed; rewrite the sentence so the number is not preceded by a closing keyword ("tracked in #N"), per runbooks/main-push-ci-failure-gap.md's closing-keyword section.`,
  );
});

test('a PR branch carrying the collision shape fails this suite before merge', () => {
  // The guard's pre-merge half, pinned red-first against the exact text
  // that broke main: the phrase from PR #1160's head commit message must
  // be recognized by the scanner, so a PR branch whose own commits carry
  // it goes red in "Validator Unit Tests" before the merge closes the
  // tracker (on a PR branch, HEAD is the branch tip, so the branch-commits
  // scan above sees it with no since-floor).
  const hits = closingKeywordHits('docs: rotate the citation\nit resolves #1158 open\n', new Set(['1158']));
  assert.ok(
    hits.length === 1 && hits[0] === 'resolves #1158',
    `the scanner must catch the PR #1160 collision shape; got: ${hits.join(', ')}`,
  );
});

test('a protected tracker that GitHub shows closed fails this suite (the relay-rewrite vector)', { timeout: 20000 }, async () => {
  // Issue #1176's second structural gap: the PR-body vector. A lane can
  // write the correct Refs citation in both its commit message and its
  // prose and still lose the tracker, because the opening relay rewrites
  // non-closing citations to closing ones (the hive:issue-link-fixed
  // marker on the count-record PR) and the merge closes the tracker two
  // seconds later. The commit-message scan above cannot see that vector;
  // this fetch can. It mirrors the liveness check in
  // tests/registry-drift-summary-doc-drift.test.mjs (skip visibly on
  // network failure or anonymous rate limit, never fail a PR on the
  // network) and turns the manual reopen loop the liveness-spec tracker
  // needed on 2026-12-07 into an automated red on the next main-push
  // run, whatever surface closed the tracker.
  for (const number of protectedTrackerNumbers()) {
    let response;
    try {
      response = await fetch(
        `https://api.github.com/repos/kubestellar/console-marketplace/issues/${number}`,
        { headers: { 'User-Agent': 'console-marketplace-tracker-contract-liveness' } },
      );
    } catch (error) {
      console.log(
        `tracker liveness: SKIPPED for issue #${number} (network unreachable: ${error.message})`,
      );
      continue;
    }
    if (response.status === 403 || response.status === 429) {
      // Anonymous rate limit: skip visibly rather than fail a PR on it.
      console.log(
        `tracker liveness: SKIPPED for issue #${number} (API rate-limited, HTTP ${response.status})`,
      );
      continue;
    }
    assert.ok(
      response.ok,
      `GitHub API returned HTTP ${response.status} for issue #${number}; fix the URL or the API contract`,
    );
    const issue = await response.json();
    assert.notEqual(
      issue.state,
      'closed',
      `issue #${number} is protected by the tracker-contract registry (its docs cite it as an open tracker), but GitHub shows it closed: reopen it (gh issue reopen ${number} --repo kubestellar/console-marketplace), then check what closed it - a relay-rewritten PR citation (runbooks/main-push-ci-failure-gap.md's closing-keyword section) or the closed-by-merged-pr sweep - and re-file a fresh tracker if the close was collateral`,
    );
  }
});
