# clean-window-body section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- clean-window-body (the #1238 folded finding, console-kb spec 8 port) ---
# The burst tracker's close condition is "the burst clears AND a patrol
# window reports a clean pass"; until this mode existed the second half
# had no detector, because every post-list workflow step was gated on
# run_count != '0'. These cases pin the all-clear body the workflow
# posts on the open tracker - and, load-bearing, the heading: it is the
# exact string the audit-tracker-closes mode accepts as the only
# compliant close evidence, so the two modes cannot drift apart.

# The rendered body: heading first, repository, window, timestamp, the
# optional patrol run link, and the human-closes rule. The mode writes
# to stdout only (the workflow step redirects it into $BODY_FILE), so
# unlike the patrol-summary cases below there is no step-summary file
# to point GITHUB_STEP_SUMMARY at.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
output=$(REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-09 08:24 UTC" \
  PATROL_RUN_URL="https://github.com/kubestellar/console-marketplace/actions/runs/48200000001" \
  "$SCRIPT" clean-window-body 2>&1)
code=$?
assert_exit_code "clean-window-body exit" 0 "$code"
assert_contains "clean-window-body heading first" "## Clean window: pull_request_target startup_failure burst" "$(printf '%s' "$output" | head -1)"
assert_contains "clean-window-body repo row" '| **Repository** | `kubestellar/console-marketplace` |' "$output"
assert_contains "clean-window-body clean window reported" '| **Clean window reported** | 2026-12-09 08:24 UTC |' "$output"
assert_contains "clean-window-body patrol run link" '| **Patrol run** | https://github.com/kubestellar/console-marketplace/actions/runs/48200000001 |' "$output"
assert_contains "clean-window-body names the lookback" "in the last 26 hours" "$output"
assert_contains "clean-window-body both halves hold" "Both halves now hold" "$output"
assert_contains "clean-window-body human-closes rule" "the patrol deliberately does not close it itself" "$output"
assert_contains "clean-window-body runbook link" "#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows" "$output"
assert_contains "clean-window-body attribution" "*This comment was automatically created by the startup-failure patrol workflow.*" "$output"

# The default lookback is overridable.
output=$(REPOSITORY="kubestellar/console-marketplace" LOOKBACK_HOURS=48 \
  "$SCRIPT" clean-window-body 2>&1)
code=$?
assert_exit_code "clean-window-body lookback override exit" 0 "$code"
assert_contains "clean-window-body lookback override" "in the last 48 hours" "$output"

# Without PATROL_RUN_URL the body carries no patrol-run row.
output=$(REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" clean-window-body 2>&1)
code=$?
assert_exit_code "clean-window-body no-run-url exit" 0 "$code"
assert_not_contains "clean-window-body no-run-url row" "| **Patrol run** |" "$output"

# Missing REPOSITORY exits 1 with the required-env-var message.
output=$("$SCRIPT" clean-window-body 2>&1)
code=$?
assert_exit_code "clean-window-body missing env exit" 1 "$code"
assert_contains "clean-window-body missing env message" "missing required env var REPOSITORY" "$output"
