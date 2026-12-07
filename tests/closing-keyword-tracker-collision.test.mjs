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
// docs still name as the OPEN wiring tracker for the still-unwired
// REGISTRY_DRIFT_SUMMARY record. On a PR branch the same scan runs
// against the PR's own commits, so a colliding commit message fails
// the "Validator Unit Tests" job BEFORE the merge closes the tracker,
// not after.
//
// The protected set is extracted from the same five doc sites the
// doc-drift test pins (runbooks/auto-qa-pipeline-failure.md,
// runbooks/SLO.md, README.md, and the two script docstrings), so the
// two suites cannot disagree about what counts as a live tracker. The
// wiring landed 2026-12-07 and the citations flipped to the wired
// state, so the protected set is now empty and this suite guards the
// retired state: it still scans for closing keywords (the default-
// branch history scan below stays armed for any future protected
// set), and a doc site re-introducing a present-tense tracker
// citation fails the presence test so the suite is re-armed for it.

const DEFAULT_BRANCH = 'main';

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

// The doc sites that name the open wiring tracker, mirroring
// tests/registry-drift-summary-doc-drift.test.mjs's site list.
const TRACKER_DOC_SITES = [
  'runbooks/auto-qa-pipeline-failure.md',
  'runbooks/SLO.md',
  'README.md',
  'scripts/auto_qa_report.py',
  'scripts/render_smoke_summary.py',
];

function protectedTrackerNumbers() {
  const numbers = new Set();
  for (const path of TRACKER_DOC_SITES) {
    let text;
    try {
      text = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    } catch {
      continue;
    }
    const flat = text.split('\n').join(' ');
    const re =
      /(?:#|issues\/)(\d+)\)?'?\s?'?s? folded telemetry variant (?:tracks the wiring|now\b|after)/gi;
    for (const match of flat.matchAll(re)) numbers.add(match[1]);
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

test('the wiring landed: no doc site names an open wiring tracker', () => {
  // The wiring landed 2026-12-07 (issue #1112's one-step replacement), so
  // the not-wired parentheticals were dropped and the protected set is
  // empty by design. This suite now guards the retired state: if a doc
  // site re-introduces a present-tense wiring-tracker citation, that is
  // either rot (the doc-drift suite owns it) or a new tracker for a new
  // unwired record (re-derive the protected set for it here).
  assert.equal(
    protectedTrackerNumbers().size,
    0,
    'a doc site names a present-tense wiring tracker again; either the citation rotted (see tests/registry-drift-summary-doc-drift.test.mjs) or a new unwired-record tracker needs this suite re-armed for it',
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
  // scan above sees it with no since-floor). The protected set is empty
  // now that the wiring landed, so this pins the scanner against a
  // synthetic set; a future unwired-record tracker re-arms it by
  // re-deriving the protected numbers from its own doc sites.
  const hits = closingKeywordHits('docs: rotate the citation\nit resolves #1158 open\n', new Set(['1158']));
  assert.ok(
    hits.length === 1 && hits[0] === 'resolves #1158',
    `the scanner must catch the PR #1160 collision shape; got: ${hits.join(', ')}`,
  );
});
