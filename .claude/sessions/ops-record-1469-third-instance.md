# operations session: console-marketplace #1469 (the wired step's first live catch, recorded)

Date: 2026-12-19 (~10:50-12:10Z). Repo rotation: kubestellar/console-kb
was this session's primary pick (#4349); this is the same incident
class's sibling instance in console-marketplace, found while closing
the console-kb half - the two repos share the org-wide tide/prow merge
path that produced both. Fresh clone /tmp/cmkt-4349/repo on main
3f8d214, branch ops/record-1469-third-instance.

## The instance (verified independently, not just from the dedupe row)

Patrol run 50464419182 (08:18:02Z Dec 19) reddened on its
merged-without-validation arm: run_count=7, issue #1469 filed
08:18:26Z. Fork PR #1448 (Kanzlemar/console-marketplace, branch
fix/issue-1444, pods-overview dashboard) merged 2026-12-18T08:28:18Z
by tide at c0e44304 (head df23731d): lgtm+approved 08:26:35Z, merge
103 seconds later, before any pull_request workflow could start. All
7 runs (Marketplace Quality Gate, Python Unit Tests, Validate JSON,
JSON Fuzzing, Console Render Smoke Test, CodeQL, Copilot DCO) created
08:19:38Z, flipped to failure with zero jobs at 08:28:19Z, run_attempt
1. The Dec-18 patrol ran clean because its window opened 06:19Z. This
is the wired step's FIRST detected window since it landed Dec 15
(#1380 half 2) - both earlier instances (#1305 Dec 11, #1367 Dec 14)
were hand-counted.

## The difference from console-kb's #4324: the content was BROKEN

The landed dashboard.json carried id/width/height card keys with no
layout, and its registry entry sat under a top-level `dashboards` key
nothing reads. The push-event Python Unit Tests run at the merge
commit (50257082211) failed 14 tests. Fixed forward the same day:
issue #1449, PR #1450, commit f3c68b2 (dashboard rewritten to
kc-dashboard-v1, registered under items), main green from the 13:46Z
Dec-18 run on.

## Triage re-verified at both ends (this session)

- merge-commit tree: the 7 shape/reachability pytest failures
  reproduce (test_asset_shape_invariants, further_shape, registry
  reachability).
- current main: full python suite 1156 passed + 1 xfail; node suite
  458 pass; validate_marketplace.py 0 errors, 104 passed.

## Delivery

- runbooks/scheduled-scan-alert-gap/detector-classes.md: third
  instance paragraph (first live catch, run_count=7 status=detected,
  merge commit c0e44304, fix commit f3c68b2, triage verified both
  ends).
- runbooks/SLO.md: SLO 22 status note + the row-22 instance list carry
  the first-catch reading (the same-day target met by the wired
  detector for the first time).
- tests/merged-fork-unvalidated-wiring-drift.test.mjs: two red-first
  pins (third-instance record with its anchored verdicts; SLO 22
  first-catch reading). Red against pre-change docs (2 failed),
  green after.
- Full suites: node 460/460, python 1156 passed + 1 xfail, patrol
  regression suite 708/708 (the suite needs ~8 minutes in this
  sandbox; the first two attempts hit my own 5-minute timeout, not a
  test failure).

## Not done (deliberately)

- #1470 (the same-run failure-monitor twin) stays for its owner-rule
  close per dedupe #1426's row; the 7 runs age out after the Dec-20
  patrol.
- The upstream prevention (tide excluding never-started-workflow PRs)
  is the same org prow-config owner decision console-kb records.
