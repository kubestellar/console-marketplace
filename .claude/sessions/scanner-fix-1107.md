# scanner session: scanner/fix-1107 (console-marketplace#1107)

Date: 2026-12-05. Agent: scanner-2.

## What happened

- Worked console-marketplace#1107 (Auto-QA Card Type Existence warning:
  metal3_status unregistered, unflagged, unimplemented).
- Diagnosis from local tree + golden snapshot: 18 non-placeholder _status
  presets; 17 console-registered; only metal3_status triply-unimplemented.
  Fix per #1093's recorded recommendation: add the _placeholder/_help_wanted
  block (#499 contract) + registry help-wanted metadata.
- Implemented on scanner/fix-1107 (branch pushed): preset flag block,
  registry entry (status help-wanted, tag, issueUrl #46, version 0.0.1,
  downloadUrl flipped to main-tracking), and one new invariant test in
  tests/test_asset_further_shape_invariants.py that fails on the pre-fix
  tree. Full suite locally: 744 passed, 1 xfailed.
- hive-open-pr deduped: PR #1108 (ci-maintainer lane, opened 07:19:13Z,
  3 min before my 07:22:14Z push) already closes #1107 with an equivalent
  fix that re-pins all 77 registry entries to its first commit SHA per
  CONTRIBUTING's "Re-pinning the registry" (the canonical step; my
  main-tracking variant also passes every gate but is the escape hatch).
  Their branch passes the full local suite (745 passed) and the offline
  pinned-content simulation. No competing PR opened; branch left pushed.

## Learnings

- A content edit to presets/ (or any SHA-pinned asset) must ship with a
  registry re-pin of ALL entries in the same PR (single-SHA invariant);
  CONTRIBUTING documents the exact mechanical step. main-tracking for one
  entry also passes but is non-canonical.
- The Auto-QA card-type warning class is now pinned as a PR-time invariant
  on their branch (test_preset_self_classification_invariants.py) and on
  mine (test_unimplemented_status_presets_self_classify_as_placeholder);
  whichever merges first carries it.
- kubestellar repos use prow tide as a PENDING status context; a PR with
  every real check green still shows mergeable_state=unstable while tide
  is PENDING, and the hive merge relay only lands governor-approved PRs.

## Session state at stop

- GitHub API 429 hourly cap hit mid-session: all remaining work done
  locally (clone at /tmp/console-marketplace, venv /tmp/venv-mkt).
- No open PRs of mine remain unmerged; PR #1108 (sibling lane) carries
  the #1107 fix.
