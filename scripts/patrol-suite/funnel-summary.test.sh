# funnel-summary section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- funnel-summary (issue #1287's script half, the funnel job's outcome record) ---
# The structured outcome record every funnel-job run leaves behind:
# the one-line FUNNEL_SUMMARY JSON record on stdout plus the
# $GITHUB_STEP_SUMMARY table when that variable is set. FUNNEL_STATUS
# keys the record; a query_error exits 1 AFTER the record is emitted,
# so a dead query can never read as a clean window. The contract
# mirrors patrol-summary's (the patrol job's own record) and
# liveness-summary's (the liveness job's) with stale playing burst's
# and late's role: the detected state, not a job failure.

# The pass record: level info, the stale count echoed, and the table
# written to $GITHUB_STEP_SUMMARY (not stdout).
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
fs_summary_file="$work_dir/funnel-summary.md"
rm -f "$fs_summary_file"
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" FUNNEL_ACTION="none" GITHUB_STEP_SUMMARY="$fs_summary_file" \
  "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary pass exit" 0 "$code"
assert_contains "funnel-summary pass record" 'FUNNEL_SUMMARY: {"level":"info","status":"pass","stale_count":"0","action":"none","repository":"kubestellar/console-marketplace"}' "$output"
assert_not_contains "funnel-summary pass table not on stdout" "## Marketplace Contribute Funnel" "$output"
assert_contains "funnel-summary table written to step summary" "## Marketplace Contribute Funnel" "$(cat "$fs_summary_file")"
assert_contains "funnel-summary table status row" "| Status | pass |" "$(cat "$fs_summary_file")"
assert_contains "funnel-summary table stale row" "| Stale trackers | 0 |" "$(cat "$fs_summary_file")"
assert_contains "funnel-summary table action row" "| Action | none |" "$(cat "$fs_summary_file")"

# The stale record: level info, status stale, exit 0 (a stale
# help-wanted tracker is the mode's detected state - the alarm branch
# belongs to the workflow's issue/comment steps, the same distinction
# patrol-summary draws for burst and liveness-summary for late - not a
# funnel-job failure). The count is the live five-line owner-ruled
# state's shape (runbook's Current state note, 2026-12-08 ruling).
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="stale" \
  STALE_COUNT="5" FUNNEL_ACTION="comment" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary stale exit" 0 "$code"
assert_contains "funnel-summary stale record" '"status":"stale"' "$output"
assert_contains "funnel-summary stale count" '"stale_count":"5"' "$output"
assert_contains "funnel-summary stale action" '"action":"comment"' "$output"

# Without GITHUB_STEP_SUMMARY the table falls back to stdout (the
# step_summary_io.py write_step_summary rule; the Actions runner sets
# the variable for every step, so the test unsets it explicitly).
output=$(env -u GITHUB_STEP_SUMMARY REPOSITORY="kubestellar/console-marketplace" \
  FUNNEL_STATUS="stale" STALE_COUNT="1" FUNNEL_ACTION="issue" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary no-step-summary exit" 0 "$code"
assert_contains "funnel-summary table on stdout without env" "## Marketplace Contribute Funnel" "$output"

# The query_error record: emitted first, then exit 1, with the literal
# unknown stale count so the record can never be read as a clean zero.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="query_error" \
  STALE_COUNT="unknown" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary query_error exit" 1 "$code"
assert_contains "funnel-summary query_error record" '"level":"error","status":"query_error"' "$output"
assert_contains "funnel-summary query_error unknown count" '"stale_count":"unknown"' "$output"

# An unexpected status value is treated as query_error, never as pass.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="weird" \
  STALE_COUNT="3" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary bad status exit" 1 "$code"
assert_contains "funnel-summary bad status reads as query_error" '"status":"query_error"' "$output"

# FUNNEL_ACTION defaults to unknown.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary default action exit" 0 "$code"
assert_contains "funnel-summary default action" '"action":"unknown"' "$output"

# --- the funnel action leg's vocabulary and coherence arms (the
# fold on #1375, the kb #4238 class port) ---
# A typo'd binding maps to query_error, emitted then exit 1.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" FUNNEL_ACTION="iseue" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary typo action exit" 1 "$code"
assert_contains "funnel-summary typo action maps to query_error" '"action":"query_error"' "$output"
assert_contains "funnel-summary typo action refusal names the pair" \
  "a pass FUNNEL_STATUS requires FUNNEL_ACTION none or unknown (got 'query_error')" "$output"

# A pass window accepts BOTH none and unknown: none is the
# clean-branch write whose workflow half is spec'd on #1375 (not yet
# landed - this lane's token cannot push workflow files), and
# unknown is the LIVE clean-window reading until it lands (the check
# step's stale=false branch writes no action). Both are honest
# readings for a measured-clean window; neither is a refusal.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" FUNNEL_ACTION="none" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary pass+none accepted exit" 0 "$code"
assert_contains "funnel-summary pass+none accepted" '"action":"none"' "$output"

# A pass window refuses the filing actions (only a stale window
# reaches the comment/issue steps).
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" FUNNEL_ACTION="comment" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary pass+filing refused exit" 1 "$code"
assert_contains "funnel-summary pass+comment refused" \
  "a pass FUNNEL_STATUS requires FUNNEL_ACTION none or unknown (got 'comment')" "$output"

# A stale window refuses none: the arm that measured a stale window
# always files (comment or issue - no third branch).
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="stale" \
  STALE_COUNT="5" FUNNEL_ACTION="none" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary stale+none refused exit" 1 "$code"
assert_contains "funnel-summary stale+none refused" \
  "a stale FUNNEL_STATUS requires a filing FUNNEL_ACTION, not none (got 'none')" "$output"

# A query_error status refuses a measured action: the dead check
# query cannot have filed.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="query_error" \
  STALE_COUNT="unknown" FUNNEL_ACTION="issue" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary query_error+measured refused exit" 1 "$code"
assert_contains "funnel-summary query_error+measured refused" \
  "a query_error FUNNEL_STATUS requires FUNNEL_ACTION unknown or query_error, never a measured action (got 'issue')" "$output"

# The accepted pairs stay accepted: pass+none, pass+unknown (the two
# clean readings), the stale filings, and unknown on any status.
for pair in "pass none" "pass unknown" "stale comment" "stale issue" "stale unknown"; do
  set -- $pair
  output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="$1" \
    STALE_COUNT="0" FUNNEL_ACTION="$2" "$SCRIPT" funnel-summary 2>&1)
  code=$?
  assert_exit_code "funnel-summary accepted pair $1+$2 exit" 0 "$code"
done

# Missing required env vars exit 1 with the required-env-var message.
output=$(REPOSITORY="kubestellar/console-marketplace" STALE_COUNT="0" \
  "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary missing status exit" 1 "$code"
assert_contains "funnel-summary missing status message" "missing required env var FUNNEL_STATUS" "$output"
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary missing count exit" 1 "$code"
assert_contains "funnel-summary missing count message" "missing required env var STALE_COUNT" "$output"

# The unknown-mode list names the funnel mode too (a caller typoing
# the mode name must be told it exists).
output=$("$SCRIPT" bogus-mode 2>&1)
code=$?
assert_exit_code "unknown mode exit (funnel-summary present)" 1 "$code"
assert_contains "unknown mode names funnel-summary" "funnel-summary" "$output"
