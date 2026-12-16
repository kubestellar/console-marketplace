# liveness-summary section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- liveness-summary (issue #1281, the liveness job's outcome record) ---
# The structured outcome record every liveness-job run leaves behind:
# the one-line SCHEDULED_LIVENESS_SUMMARY JSON record on stdout plus
# the $GITHUB_STEP_SUMMARY table when that variable is set. LIVENESS_STATUS
# keys the record; a query_error exits 1 AFTER the record is emitted, so
# a dead query can never read as a clean window. The contract mirrors
# patrol-summary's (the patrol job's own record) with late playing
# burst's role: the detected state, not a job failure.

# The pass record: level info, the late count echoed, and the table
# written to $GITHUB_STEP_SUMMARY (not stdout).
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
ls_summary_file="$work_dir/liveness-summary.md"
rm -f "$ls_summary_file"
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  LATE_COUNT="0" LIVENESS_ACTION="none" GITHUB_STEP_SUMMARY="$ls_summary_file" \
  "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary pass exit" 0 "$code"
assert_contains "liveness-summary pass record" 'SCHEDULED_LIVENESS_SUMMARY: {"level":"info","status":"pass","late_count":"0","action":"none","repository":"kubestellar/console-marketplace"}' "$output"
assert_not_contains "liveness-summary pass table not on stdout" "## Scheduled Workflow Liveness" "$output"
assert_contains "liveness-summary table written to step summary" "## Scheduled Workflow Liveness" "$(cat "$ls_summary_file")"
assert_contains "liveness-summary table status row" "| Status | pass |" "$(cat "$ls_summary_file")"
assert_contains "liveness-summary table late row" "| Late workflows | 0 |" "$(cat "$ls_summary_file")"
assert_contains "liveness-summary table action row" "| Action | none |" "$(cat "$ls_summary_file")"

# The late record: level info, status late, exit 0 (a late workflow is
# the mode's detected state - the alarm branch belongs to the workflow's
# issue/comment steps - not a liveness-job failure).
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="late" \
  LATE_COUNT="2" LIVENESS_ACTION="comment" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary late exit" 0 "$code"
assert_contains "liveness-summary late record" '"status":"late"' "$output"
assert_contains "liveness-summary late count" '"late_count":"2"' "$output"
assert_contains "liveness-summary late action" '"action":"comment"' "$output"

# Without GITHUB_STEP_SUMMARY the table falls back to stdout (the
# step_summary_io.py write_step_summary rule; the Actions runner sets
# the variable for every step, so the test unsets it explicitly).
output=$(env -u GITHUB_STEP_SUMMARY REPOSITORY="kubestellar/console-marketplace" \
  LIVENESS_STATUS="late" LATE_COUNT="3" LIVENESS_ACTION="issue" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary no-step-summary exit" 0 "$code"
assert_contains "liveness-summary table on stdout without env" "## Scheduled Workflow Liveness" "$output"

# The query_error record: emitted first, then exit 1, with the literal
# unknown late count so the record can never be read as a clean zero.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="query_error" \
  LATE_COUNT="unknown" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary query_error exit" 1 "$code"
assert_contains "liveness-summary query_error record" '"level":"error","status":"query_error"' "$output"
assert_contains "liveness-summary query_error unknown count" '"late_count":"unknown"' "$output"

# An unexpected status value is treated as query_error, never as pass.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="weird" \
  LATE_COUNT="3" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary bad status exit" 1 "$code"
assert_contains "liveness-summary bad status reads as query_error" '"status":"query_error"' "$output"

# LIVENESS_ACTION defaults to unknown.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  LATE_COUNT="0" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary default action exit" 0 "$code"
assert_contains "liveness-summary default action" '"action":"unknown"' "$output"

# --- the liveness action leg's vocabulary and coherence arms (the
# fold on #1375, the kb #4238 class port) ---
# A typo'd binding maps to query_error, emitted then exit 1.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  LATE_COUNT="0" LIVENESS_ACTION="iseue" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary typo action exit" 1 "$code"
assert_contains "liveness-summary typo action maps to query_error" '"action":"query_error"' "$output"
assert_contains "liveness-summary typo action refusal names the pair" \
  "a pass LIVENESS_STATUS requires LIVENESS_ACTION none or unknown (got 'query_error')" "$output"

# A pass window refuses the filing actions (the liveness job's clean
# branch writes LIVENESS_ACTION=none; only a late window reaches the
# comment/issue steps).
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  LATE_COUNT="0" LIVENESS_ACTION="issue" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary pass+filing refused exit" 1 "$code"
assert_contains "liveness-summary pass+issue refused" \
  "a pass LIVENESS_STATUS requires LIVENESS_ACTION none or unknown (got 'issue')" "$output"

# A late window refuses none: the arm that measured a late workflow
# always files (comment or issue - no third branch).
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="late" \
  LATE_COUNT="2" LIVENESS_ACTION="none" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary late+none refused exit" 1 "$code"
assert_contains "liveness-summary late+none refused" \
  "a late LIVENESS_STATUS requires a filing LIVENESS_ACTION, not none (got 'none')" "$output"

# A query_error status refuses a measured action: the dead check
# query cannot have filed.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="query_error" \
  LATE_COUNT="unknown" LIVENESS_ACTION="comment" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary query_error+measured refused exit" 1 "$code"
assert_contains "liveness-summary query_error+measured refused" \
  "a query_error LIVENESS_STATUS requires LIVENESS_ACTION unknown or query_error, never a measured action (got 'comment')" "$output"

# The accepted pairs stay accepted: pass+none (the clean branch's
# write), the late filings, and unknown on any status.
for pair in "pass none" "pass unknown" "late comment" "late issue" "late unknown"; do
  set -- $pair
  output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="$1" \
    LATE_COUNT="0" LIVENESS_ACTION="$2" "$SCRIPT" liveness-summary 2>&1)
  code=$?
  assert_exit_code "liveness-summary accepted pair $1+$2 exit" 0 "$code"
done

# Missing required env vars exit 1 with the required-env-var message.
output=$(REPOSITORY="kubestellar/console-marketplace" LATE_COUNT="0" \
  "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary missing status exit" 1 "$code"
assert_contains "liveness-summary missing status message" "missing required env var LIVENESS_STATUS" "$output"
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary missing count exit" 1 "$code"
assert_contains "liveness-summary missing count message" "missing required env var LATE_COUNT" "$output"

# The unknown-mode list names the new mode (a caller typoing the mode
# name must be told it exists).
output=$("$SCRIPT" bogus-mode 2>&1)
code=$?
assert_exit_code "unknown mode exit (liveness-summary present)" 1 "$code"
assert_contains "unknown mode names liveness-summary" "liveness-summary" "$output"

# --- liveness-summary: the record line stays well-formed JSON under a
# hostile repository string (the JSON half of the #1178 render-escape
# class) ---
# json_escape exists so the one-line record the runbook teaches a
# maintainer to grep stays machine-readable whatever lands in REPOSITORY
# (the wrapper writes github.repository, but the mode runs by hand too,
# and the #1260 hostile-branch lesson is that run-controlled fields are
# untrusted input all the same: a quote in the repository breaks the
# JSON string literal, so every grep over the class's records dies on
# the one broken line). The markdown half of the class (md_escape_field)
# carries hostile-input cases at every render boundary (patrol-body's
# branch/workflow cells, check-issue-urls' registry id); this is the
# JSON half's, and it fails if json_escape is dropped from the record's
# printf: the payload after the SCHEDULED_LIVENESS_SUMMARY: prefix must
# parse with python3 json.loads on the exact hostile input.
ls_hostile_repo='ev"il [b](https://evil.example/x)&<i>'
output=$(REPOSITORY="$ls_hostile_repo" LIVENESS_STATUS="pass" \
  LATE_COUNT="0" LIVENESS_ACTION="none" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary hostile-repository exit" 0 "$code"
ls_record_line="$(printf '%s\n' "$output" | grep '^SCHEDULED_LIVENESS_SUMMARY: ')"
assert_contains "liveness-summary hostile record still emitted" 'SCHEDULED_LIVENESS_SUMMARY: ' "$ls_record_line"
# The escaped payload parses as JSON (a raw quote would end the string
# literal early and fail the parse); a json.loads failure is a FAIL, not
# a subshell crash: the pipefail harness would otherwise read the
# python3 non-zero exit as an uncounted error.
ls_payload="${ls_record_line#SCHEDULED_LIVENESS_SUMMARY: }"
if printf '%s' "$ls_payload" | python3 -c 'import json,sys; json.loads(sys.stdin.read())' 2>/dev/null; then
  record_pass "liveness-summary hostile record parses as JSON"
else
  record_fail "liveness-summary hostile record parses as JSON" "the record payload does not parse as JSON under a hostile repository string (json_escape regressed): $ls_payload"
fi
# The hostile characters survive as readable data: the quote arrives
# backslash-escaped so the record line still names the repository.
assert_contains "liveness-summary hostile repository backslash-escaped" '"repository":"ev\"il' "$output"
# And no unescaped quote sits inside the payload's repository value (the
# byte-level shape a dropped escape produces).
assert_not_contains "liveness-summary hostile no raw quote inside record" '"repository":"ev"il' "$output"
