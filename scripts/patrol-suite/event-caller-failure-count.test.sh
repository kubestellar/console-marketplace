# event-caller-failure-count section of the startup-failure patrol
# regression suite, added with the mode itself (the fold on #1426,
# the console-kb #4311 / console #26039 / kubestellar-mcp #1712
# sibling class: the eight event-triggered reusable-caller workflows
# no startup-failure detector this repository runs can see - the five
# pure event callers plus greetings and ai-fix, whose issues-event
# runs the burst projection's event-scoped select drops even though
# their pull_request_target runs it keeps).
# SOURCED by the harness in scripts/test_startup_failure_patrol.sh:
# it shares the harness's accumulator (record_pass/record_fail), its
# stub helpers (make_stub_gh and friends) and its work_dir cleanup
# trap; it must never be executed standalone. The stub gh records
# argv to gh.argv so the query shape is assertable; the multi-line
# parameter it prints is the --jq projection's own output (the
# window_total and page_runs markers plus the page's watched-name
# count), the raw shape the mode parses.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.

# --- ec1. the query shape: repo-wide runs endpoint,
# status=startup_failure, server-side BOTH-ENDS-BOUNDED window,
# per_page=100, the name filter riding the --jq projection as a
# JSON array (never a per-file workflow_id fan-out) ---
stub_ec="$work_dir/stub_ec"
make_stub_gh "$stub_ec" "# window_total 5
# page_runs 5
2" 0
output=$(GH="$stub_ec/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller non-zero count is not a failure" 0 "$code"
assert_contains "event-caller prints the run_count line" "run_count=2" "$output"
assert_contains "event-caller prints the detected status line" "status=detected" "$output"
ec_argv="$(cat "$stub_ec/gh.argv")"
assert_contains "event-caller argv targets the repository-wide runs endpoint" "repos/kubestellar/console-marketplace/actions/runs?status=startup_failure" "$ec_argv"
assert_contains "event-caller argv window is closed at both ends (lower bound)" "created=" "$ec_argv"
assert_contains "event-caller argv page size" "per_page=100" "$ec_argv"
assert_contains "event-caller argv name filter rides the projection" "--jq" "$ec_argv"
assert_contains "event-caller projection carries the watch names as a JSON array" \
  '["Add Help Wanted Label","AI Fix with Copilot","Assignment Helper","Copilot PR Automation","Copilot DCO","Feedback Wanted","Greetings","Label Helper"]' "$ec_argv"
assert_not_contains "event-caller argv never the open-ended window" "..*" "$ec_argv"
assert_not_contains "event-caller argv no per-file workflow_id fan-out" "workflow_id" "$ec_argv"
ec_line_count="$(printf '%s\n' "$output" | grep -c . || true)"
if [ "$ec_line_count" -eq 2 ]; then
  record_pass "event-caller two-line stdout contract"
else
  record_fail "event-caller two-line stdout contract" "expected exactly two output lines (run_count + status), got $ec_line_count:
--- output ---
$output
--------------"
fi

# --- ec2. a zero count is a clean window: exit 0, run_count=0,
# status=clean ---
stub_ec_clean="$work_dir/stub_ec_clean"
make_stub_gh "$stub_ec_clean" "# window_total 0
# page_runs 0
0" 0
output=$(GH="$stub_ec_clean/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller zero-count exit" 0 "$code"
assert_contains "event-caller zero-count line" "run_count=0" "$output"
assert_contains "event-caller zero-count status" "status=clean" "$output"

# --- ec3. a failed query is fatal, prints NO count line, and the
# diagnostic names the repo, the status filter and the window ---
stub_ec_dead="$work_dir/stub_ec_dead"
make_stub_gh "$stub_ec_dead" "gh: authentication failed" 1
output=$(GH="$stub_ec_dead/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller failed-query exit" 1 "$code"
assert_contains "event-caller failed-query diagnostic names the repo" "repo=kubestellar/console-marketplace" "$output"
assert_contains "event-caller failed-query diagnostic names the status filter" "status=startup_failure" "$output"
assert_contains "event-caller failed-query diagnostic names the window" "window=" "$output"
assert_not_contains "event-caller failed-query prints no count line" "$output" "run_count="

# --- ec4. an unparsable page (no page_runs marker) must not
# silently truncate the window: fail loudly ---
stub_ec_badmarker="$work_dir/stub_ec_badmarker"
make_stub_gh "$stub_ec_badmarker" "garbage" 0
output=$(GH="$stub_ec_badmarker/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller unparsable-marker exit" 1 "$code"
assert_contains "event-caller unparsable-marker diagnostic" "unparsable page_runs marker" "$output"
assert_not_contains "event-caller unparsable-marker prints no count line" "$output" "run_count="

# --- ec5. an unparsable watched-name count is fatal, never a
# count ---
stub_ec_badcount="$work_dir/stub_ec_badcount"
make_stub_gh "$stub_ec_badcount" "# window_total 1
# page_runs 1
not-a-number" 0
output=$(GH="$stub_ec_badcount/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller unparsable-count exit" 1 "$code"
assert_contains "event-caller unparsable-count diagnostic" "unparsable watched-name count" "$output"
assert_not_contains "event-caller unparsable-count prints no count line" "$output" "run_count="

# --- ec6. a non-numeric window fails loudly (the malformed-
# UNVALIDATED_WINDOW_HOURS refusal shape): a broken window
# computation must not read as a clean window ---
output=$(GH="$stub_ec/gh" REPOSITORY="kubestellar/console-marketplace" \
  EVENT_CALLER_WINDOW_HOURS="six" "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller non-numeric-window exit" 1 "$code"
assert_contains "event-caller non-numeric-window message" "EVENT_CALLER_WINDOW_HOURS must be a positive integer" "$output"
assert_not_contains "event-caller non-numeric-window prints no count line" "$output" "run_count="

# --- ec7. a non-numeric page cap fails loudly the same way ---
output=$(GH="$stub_ec/gh" REPOSITORY="kubestellar/console-marketplace" \
  EVENT_CALLER_MAX_PAGES="ten" "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller non-numeric-pages exit" 1 "$code"
assert_contains "event-caller non-numeric-pages message" "EVENT_CALLER_MAX_PAGES must be a positive integer" "$output"

# --- ec8. missing REPOSITORY is the required-env-var refusal ---
output=$(GH="$stub_ec/gh" "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller missing-env exit" 1 "$code"
assert_contains "event-caller missing-env message" "missing required env var REPOSITORY" "$output"

# --- ec9. the window override reaches the query (the default is
# 26h); a window of 48h must move the created= lower bound earlier
# than the default run's ---
stub_ec_win="$work_dir/stub_ec_win"
make_stub_gh "$stub_ec_win" "# window_total 0
# page_runs 0
0" 0
output=$(GH="$stub_ec_win/gh" REPOSITORY="kubestellar/console-marketplace" \
  EVENT_CALLER_WINDOW_HOURS=48 "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller window-override exit" 0 "$code"
assert_contains "event-caller window override reaches the query" "created=" "$(cat "$stub_ec_win/gh.argv")"
ec_win_default="$(sed -n 's/.*created=\([^ ]*\)&.*/\1/p' "$stub_ec/gh.argv")"
ec_win_overridden="$(sed -n 's/.*created=\([^ ]*\)&.*/\1/p' "$stub_ec_win/gh.argv")"
if [ -n "$ec_win_default" ] && [ -n "$ec_win_overridden" ] && [ "$ec_win_default" != "$ec_win_overridden" ]; then
  record_pass "event-caller window override changes the window"
else
  record_fail "event-caller window override changes the window" \
    "EVENT_CALLER_WINDOW_HOURS=48 must move the created= window (default 26h); read default='$ec_win_default' overridden='$ec_win_overridden'"
fi

# --- ec10. pagination: a full first page followed by a partial
# second page sums both pages' watched-name counts, and page=2 is
# requested ---
stub_ec_pages="$work_dir/stub_ec_pages"
mkdir -p "$stub_ec_pages"
cat > "$stub_ec_pages/gh" <<STUB
#!/usr/bin/env bash
n="\$(ls "$stub_ec_pages" 2>/dev/null | grep -c '^gh\.argv\.' || true)"
n=\$((n + 1))
printf '%s\n' "\$*" > "$stub_ec_pages/gh.argv.\$n"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
if [ "\$n" -eq 1 ]; then
  printf '# window_total 105\n'
  printf '# page_runs 100\n'
  printf '3\n'
else
  printf '# window_total 105\n'
  printf '# page_runs 5\n'
  printf '2\n'
fi
exit 0
STUB
chmod +x "$stub_ec_pages/gh"
output=$(GH="$stub_ec_pages/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller pagination exit" 0 "$code"
assert_contains "event-caller pagination sums both pages" "$output" "run_count=5"
assert_contains "event-caller pagination detected" "$output" "status=detected"
assert_contains "event-caller pagination requests page 2" "page=2" "$(cat "$stub_ec_pages/gh.argv.2")"

# --- ec11. a window the page cap cannot cover (MAX pages full with
# total_count above the fetched total) is exit 1 with a diagnostic
# naming both numbers, never a truncated clean (#1248/#1515) ---
stub_ec_capped="$work_dir/stub_ec_capped"
mkdir -p "$stub_ec_capped"
cat > "$stub_ec_capped/gh" <<STUB
#!/usr/bin/env bash
printf '%s\n' "\$*" > "$stub_ec_capped/gh.argv"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
printf '# window_total 1200\n'
printf '# page_runs 100\n'
printf '10\n'
exit 0
STUB
chmod +x "$stub_ec_capped/gh"
output=$(GH="$stub_ec_capped/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller capped-window exit" 1 "$code"
assert_contains "event-caller capped-window names the API total" "1200" "$output"
assert_contains "event-caller capped-window names the fetched total" "1000" "$output"
assert_not_contains "event-caller capped-window prints no count line" "$output" "run_count="

# --- ec12. a capped window with NO total_count in the response is
# exit 1 unverified, not assumed complete ---
stub_ec_unverified="$work_dir/stub_ec_unverified"
mkdir -p "$stub_ec_unverified"
cat > "$stub_ec_unverified/gh" <<STUB
#!/usr/bin/env bash
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
printf '# page_runs 100\n'
printf '10\n'
exit 0
STUB
chmod +x "$stub_ec_unverified/gh"
output=$(GH="$stub_ec_unverified/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" event-caller-failure-count 2>&1)
code=$?
assert_exit_code "event-caller unverified-capped exit" 1 "$code"
assert_contains "event-caller unverified-capped diagnostic" "no total_count to verify" "$output"
assert_not_contains "event-caller unverified-capped prints no count line" "$output" "run_count="

# --- ec13. no other mode's stdout gains a status= line (the
# workflow captures mode stdout in command substitutions; a stray
# line would corrupt the caller's numeric guard) ---
stub_ec_noleak="$work_dir/stub_ec_noleak"
make_stub_gh "$stub_ec_noleak" "2" 0
output=$(GH="$stub_ec_noleak/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "event-caller no-leak stuck-queued exit" 0 "$code"
assert_not_contains "event-caller no-leak stuck-queued" "$output" "status=detected"
