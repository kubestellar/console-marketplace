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
