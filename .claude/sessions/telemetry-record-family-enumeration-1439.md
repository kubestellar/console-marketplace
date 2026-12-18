# telemetry session: console-marketplace #1439 - record-family enumerations (branch telemetry/monitor-record-gap-index-1428, renamed work)

Date: 2026-12-18 (~00:30-01:10Z). Repo rotation: console-marketplace
(telemetry's least recently covered repo: last telemetry merges #1420
Dec 17 02:54Z / #1430 branch Dec 17 14:51Z while console #25985 Dec
17 00:07Z, kb #4307 Dec 17 06:35Z, mcp #1705 Dec 17 11:34Z, docs #8053
Dec 17, tap #1098 Dec 17 10:32Z). Clone: /tmp/console-marketplace-tel
(lane-private; /tmp/console-marketplace is owned by hive-operations).

## The finding (issue #1439, filed 00:39Z)

Two record-family enumerations drifted behind the tree:

1. The auto-qa runbook's "every other workflow in this repo already
   has" completeness claim named 8 of the 17 record families the tree
   emits - omitting every record that landed after the enumeration's
   last clause (REGISTRY_DRIFT_SUMMARY, 2026-12-07): LINT_SUMMARY
   (Dec 15, SLO 24), SCAN_SUMMARY (Dec 16, SLO 25), MONITOR_SUMMARY
   (Dec 17, SLO 29) and all five patrol-workflow records
   (STARTUP_FAILURE_PATROL_SUMMARY, BURST_TRACKER_CLOSE_AUDIT_SUMMARY,
   SCHEDULED_LIVENESS_SUMMARY, FUNNEL_SUMMARY, BADGE_RATCHET_SUMMARY).
   The #1419 class (it omitted CARD_TEST_COVERAGE_SUMMARY then)
   re-opened family-wide: the per-record suites pin only their own
   member's presence, nothing derived the enumeration from the tree,
   and three records landed unwritten in the two days after #1425's
   index landed.
2. The monitor runbook's watched-set sentence named LINT_SUMMARY -
   whose actionlint.yml/shellcheck.yml are pull_request-gated and so
   can never sit on a workflow_run watch list - while omitting the
   watched FUZZ_SUMMARY (JSON Fuzzing, first on the list) and
   REGISTRY_DRIFT_SUMMARY (Console Registry Drift Check).

Filing mechanics: the first create auto-consolidated onto #1426 (a
dedupe-triage advisory; the component guess matched only the record
table's ts-unit-tests.yml row). Re-filed with --no-consolidate
--override-reason per the #937/#1419 precedent; landed as #1439.
Claim refused (filed-for-help marker, the #1028 lesson); the start
comment with <!-- hive:start --> is the start signal.

## The fix (this branch)

- runbooks/auto-qa-pipeline-failure.md: the enumeration completed to
  all 17 families (grouped as before: script records, then the lint
  pair, scan trio, monitor pair and the patrol's four records plus
  BADGE_RATCHET), each with its SLO index; a closing sentence names
  the new derivation suite and its both-directions contract.
- runbooks/monitor-ci-summary-gap.md: the watched-set sentence now
  names exactly the watch list's records (FUZZ_SUMMARY, SCAN_SUMMARY,
  AUTO_QA_SUMMARY + the nightly scan's own MARKETPLACE_QUALITY_SUMMARY,
  PYTHON/TS_UNIT_TESTS_SUMMARY, RENDER_SMOKE_SUMMARY,
  REGISTRY_DRIFT_SUMMARY, STARTUP_FAILURE_PATROL_SUMMARY) and a
  parenthetical records the LINT_SUMMARY defect, the derivation, and
  the one watched workflow with no record (the watcher itself, SLO
  11's half - this runbook's own subject).
- runbooks/SLO.md: a status-note bullet recording the finding (the
  #1419/#1425 convention).
- tests/record-family-enumeration-drift.test.mjs (8 arms): derives the
  record inventory from the emitting sites at run time (SUMMARY_PREFIX
  constants, f-string json.dumps emitters, printf/echo emitters under
  scripts/ recursively + conftest.py + the one inline workflow step,
  excluding test files and GITHUB_STEP_SUMMARY) and the monitor's
  watched set from workflow-failure-issue.yml's own watch list
  (display name -> file -> executed-lines record invocation mapping,
  SCRIPT_TO_RECORD cross-checked against the inventory). Both
  directions per enumeration: omission AND dead name; watch-list
  omissions AND unwatchable names (the LINT_SUMMARY direction).

## Red-first verified (five mutations)

- Pristine tree: 2 failures (the two omission arms) - exactly the
  filed defects.
- Drop LINT_SUMMARY from the enumeration: omission arm red.
- Add BOGUS_SUMMARY: dead-name arm red.
- Re-add LINT_SUMMARY to the monitor sentence: NOT-on-watch-list arm
  red (the issue's second-half defect direction).
- Drop FUZZ_SUMMARY from the monitor sentence: watch-list omission
  arm red.
- Break the derivation (skip monitor_summary.py): 3 failures - the
  guard-on-guard arms (inventory floor >= 17, watch-list floor >= 11,
  SCRIPT_TO_RECORD inventory cross-check) trip, not silently vacuous.
- Restored pristine: 8/8 green.

## Regex gotchas (for future sessions)

- The docs hard-wrap mid-phrase: every doc-slicing regex needs
  \s+ where the wrap can fall ("in this\s+repo", "record\s+\(",
  "the monitor\s+pair itself") - the monitor summary suite's
  reflow-safe convention, applied to the slicers here.
- The auto-qa enumeration spells names with the trailing colon inside
  the backticks (`FUZZ_SUMMARY:`), the monitor sentence without - the
  name matcher is /`([A-Z0-9_]+_SUMMARY):?`/ to accept both.

## Gates (all green on the branch)

node 413/413 (405 pre + 8 new); pytest 1086 passed + 1 xfailed;
shell: patrol suite 686/686, branch-protection 5/5,
check-card-test-coverage 37/37; check_workflow_paths OK;
check_workflow_inline_drift OK; jscpd ratchet 10/10 at baseline;
validate_marketplace --mode static 103 checks 0 errors. Venv at
/tmp/hcmp-tel/venv (host python lacks pytest, PEP 668).

## Next-session pointers

- Watch PR CI: the new suite runs in the python-unit-tests node step
  (tests/**/*.test.mjs glob) - no workflow edit needed.
- The nightly-path MARKETPLACE_QUALITY_SUMMARY stderr hole (#1425's
  parked half) is still open for a workflows-permission lane; verified
  still live on run 49990474998 (zero record matches, AUTO_QA_SUMMARY
  present).
- The watcher's own MONITOR_SUMMARY wiring (SLO 29's workflow half)
  is still parked; runbook Applying-the-Fix is the spec.
