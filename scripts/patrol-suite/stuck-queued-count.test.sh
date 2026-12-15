# stuck-queued-count section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- stuck-queued-count (issue #1308, the run-that-never-starts class) ---
# The tap/mcp sibling shape (PR #973 / #1552): the mode counts runs
# still `queued` older than the threshold over a server-side closed
# window, reading the API's own total_count so no page cap can
# undercount it. The stub gh records argv to gh.argv so the query
# shape is assertable; the TSV parameter it prints is the raw count
# the mode must parse (a number, or garbage for the unparsable cases).
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
stub_stuck="$work_dir/stub_stuck"
make_stub_gh "$stub_stuck" "28" 0
output=$(GH="$stub_stuck/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1)
code=$?
# s3: the live instance's shape - a non-zero count is the detected
# state, not a failure.
assert_exit_code "stuck-queued non-zero count is not a failure" 0 "$code"
assert_contains "stuck-queued non-zero count line" "run_count=28" "$output"

argv="$(cat "$stub_stuck/gh.argv")"
# s1: the endpoint must keep the status filter, the closed window and
# the server-computed total_count shape (per_page=1 is the ceiling
# bypass: the API counts what the client never fetches).
assert_contains "stuck-queued argv api endpoint" "repos/kubestellar/console-marketplace/actions/runs?status=queued&created=*.." "$argv"
assert_contains "stuck-queued argv page size" "per_page=1" "$argv"
assert_contains "stuck-queued argv reads total_count" '.total_count' "$argv"

# s2: stdout alone is exactly the count line (single-line contract);
# the combined-capture check below pins that gh's stderr cannot enter
# the count (the multi-line-total trap).
stub_stuck_lines="$work_dir/stub_stuck_lines"
make_stub_gh "$stub_stuck_lines" "7" 0
raw_stdout=$(GH="$stub_stuck_lines/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>/dev/null)
stuck_line_count="$(printf '%s' "$raw_stdout" | grep -c . || true)"
if [ "$stuck_line_count" -eq 1 ]; then
  record_pass "stuck-queued single-line contract"
else
  record_fail "stuck-queued single-line contract" "expected exactly one stdout line, got $stuck_line_count: $raw_stdout"
fi

# s4: a zero count is a clean queue: exit 0.
stub_stuck_clean="$work_dir/stub_stuck_clean"
make_stub_gh "$stub_stuck_clean" "0" 0
output=$(GH="$stub_stuck_clean/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued zero-count exit" 0 "$code"
assert_contains "stuck-queued zero-count line" "run_count=0" "$output"

# s5: a failed query is fatal, prints NO count line, and the
# diagnostic names the repo, the status filter and the window.
stub_stuck_dead="$work_dir/stub_stuck_dead"
make_stub_gh "$stub_stuck_dead" "gh: authentication failed" 1
output=$(GH="$stub_stuck_dead/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued failed-query exit" 1 "$code"
assert_contains "stuck-queued failed-query diagnostic names the repo" "repo=kubestellar/console-marketplace" "$output"
assert_contains "stuck-queued failed-query diagnostic names the status filter" "status=queued" "$output"
assert_contains "stuck-queued failed-query diagnostic names the window" "window=*.." "$output"
assert_not_contains "stuck-queued failed-query prints no count line" "run_count=" "$output"

# s6: an unparsable total_count (the null a broken --jq returns, or a
# stub-drifted string) is fatal, never a count.
stub_stuck_badjson="$work_dir/stub_stuck_badjson"
make_stub_gh "$stub_stuck_badjson" "null" 0
output=$(GH="$stub_stuck_badjson/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued unparsable-total exit" 1 "$code"
assert_contains "stuck-queued unparsable-total diagnostic" "unparsable total_count" "$output"
assert_not_contains "stuck-queued unparsable-total prints no count line" "run_count=" "$output"

# s7: a non-numeric STUCK_THRESHOLD_HOURS refuses loudly instead of
# letting `date -u -d` fail into an empty-window false all-clear.
output=$(GH="$stub_stuck/gh" REPOSITORY="kubestellar/console-marketplace" \
  STUCK_THRESHOLD_HOURS="six" "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued non-numeric-threshold exit" 1 "$code"
assert_contains "stuck-queued non-numeric-threshold message" "STUCK_THRESHOLD_HOURS must be a positive integer" "$output"
assert_not_contains "stuck-queued non-numeric-threshold prints no count line" "run_count=" "$output"

# s8: missing REPOSITORY is the required-env-var refusal.
output=$(GH="$stub_stuck/gh" "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued missing-env exit" 1 "$code"
assert_contains "stuck-queued missing-env message" "missing required env var REPOSITORY" "$output"

# s9: the threshold override reaches the query - the window moves
# earlier than the 6h default (the same discrimination the LOOKBACK
# cases apply to list-runs).
stub_stuck_win="$work_dir/stub_stuck_win"
make_stub_gh "$stub_stuck_win" "0" 0
output=$(GH="$stub_stuck_win/gh" REPOSITORY="kubestellar/console-marketplace" \
  STUCK_THRESHOLD_HOURS=48 "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued threshold-override exit" 0 "$code"
assert_contains "stuck-queued threshold override reaches the query" \
  "created=*.." "$(cat "$stub_stuck_win/gh.argv")"
win_default="$(sed -n 's/.*created=\*\.\.\([^ ]*\).*/\1/p' "$stub_stuck/gh.argv")"
win_overridden="$(sed -n 's/.*created=\*\.\.\([^ ]*\).*/\1/p' "$stub_stuck_win/gh.argv")"
if [ -n "$win_default" ] && [ -n "$win_overridden" ] && [ "$win_overridden" != "$win_default" ]; then
  record_pass "stuck-queued threshold override changes the window"
else
  record_fail "stuck-queued threshold override changes the window" \
    "expected distinct windows, got default='$win_default' overridden='$win_overridden'"
fi

# s10: a gh that succeeds while warning on stderr keeps stdout exactly
# the count line and passes the warning through to stderr (the s2
# trap, discriminated: the stub prints a warning line to stderr and
# the count to stdout).
stub_stuck_warn="$work_dir/stub_stuck_warn"
mkdir -p "$stub_stuck_warn"
cat > "$stub_stuck_warn/gh" <<STUB
#!/usr/bin/env bash
printf '%s\n' "\$*" > "$stub_stuck_warn/gh.argv"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
echo "gh: warning: rate limit advice" >&2
printf '3'
exit 0
STUB
chmod +x "$stub_stuck_warn/gh"
stuck_stdout=$(GH="$stub_stuck_warn/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>/dev/null)
stuck_stderr=$(GH="$stub_stuck_warn/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1 >/dev/null)
if [ "$stuck_stdout" = "run_count=3" ]; then
  record_pass "stuck-queued warn-on-stderr keeps stdout exactly the count line"
else
  record_fail "stuck-queued warn-on-stderr keeps stdout exactly the count line" "stdout was '$stuck_stdout'"
fi
assert_contains "stuck-queued warn-on-stderr passes the warning through" \
  "rate limit advice" "$stuck_stderr"
