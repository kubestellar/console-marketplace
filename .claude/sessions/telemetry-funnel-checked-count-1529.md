# telemetry/funnel-checked-count-1529 session

- Issue #1529 (the funnel record's scope-blind clean window) re-filed the
  stranded telemetry fold from dedupe checklist #1507, then delivered the
  script half: the `checked_count=<n>` output line in `check-issue-urls`,
  the `FUNNEL_CHECKED_COUNT` read + record leg + table row in
  `funnel-summary`, the dispatcher contract-block entry (#1489 lockstep
  site), the runbook outcome-record key-table row + record-line example +
  pending workflow-half paragraph with the exact two-line replacement, 13
  new shell regression assertions across the two patrol-suite sections
  (mixed/clean/empty-selection count lines, no-count-line dead-check arms,
  absent-binding unknown vs measured-zero arms), and the new
  `tests/funnel-checked-count-drift.test.mjs` (6 tests, red-first verified:
  6/6 fail on pristine main).
- The workflow half (check-step export into `$GITHUB_ENV` + summary-step
  binding in `startup-failure-patrol.yml`) needs a workflows-permission
  lane; the runbook paragraph and the drift suite's side-3 arm hold the
  pending state in both directions and flip together when it lands.
- The `funnel-guard-wiring-drift` pending-wording detector was scoped to
  the #1287 landed-reference block, because the whole-subsection detector
  would treat any sibling leg's pending paragraph (this change's) as a
  #1287 doc lie; the scoping is documented in the test body.
- Baselines verified before the change: patrol shell suite 714/714 green
  (second run; the first concurrent run showed 2 flaky funnel-summary
  grep failures that vanish when only one suite runs at a time), node
  suite 543/543, pytest 1206 passed + 1 xfailed, static validation 104
  passed / 0 errors. After: 727/727, 543+6 new = 549, same pytest and
  static results.

## Delivery record (2026-12-26)

- Issue #1529 re-filed the stranded fold; the first create without
  `--ready-branch` stamped `hive:filed-for-help`, which refused both the
  claim and the PR claim against it. Recovery: closed #1529 (not_planned),
  reopened via the issues API (state_reason: reopened), swapped the body
  marker to `<!-- hive:ready-branch telemetry/funnel-checked-count-1529 -->`
  (the shape `/data/agents/telemetry/.hive/tmp/issue-body.md` documents),
  claimed (ok), and opened PR #1531 through hive-open-pr.
- PR #1531: all checks green (CodeQL, Shellcheck, Validate JSON, static +
  cross-repo quality gates, Validator Unit Tests carrying the 727 shell
  assertions and 1209 pytest tests, JSON Fuzzing); tide PENDING (merge
  queue). Live-log confirmation: `ok check-issue-urls mixed prints
  checked_count`, `ok funnel-summary absent checked_count is unknown`.
- Issue state after delivery: `stage/040-covered-by-pr`,
  `hive/claimed-by-telemetry`, cross-referenced by #1531.
- The `Refs #1529` PR citation is deliberate: the workflow half remains
  open on the issue for a workflows-permission lane, so a `Fixes` keyword
  would close it on merge the way #1519 closed #1516 (the premature-close
  class `tests/workflow-failure-fix-pr-citation.test.mjs` guards).
