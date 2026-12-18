# dispatch-error-contract section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- error contract: unknown mode and no mode ---
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
output=$("$SCRIPT" bogus-mode 2>&1)
code=$?
assert_exit_code "unknown mode exit" 1 "$code"
assert_contains "unknown mode message" "unknown mode 'bogus-mode'" "$output"
assert_contains "unknown mode names check-liveness" "check-liveness" "$output"
assert_contains "unknown mode names stuck-queued-count" "stuck-queued-count" "$output"
assert_contains "unknown mode names badge-ratchet" "badge-ratchet" "$output"
assert_contains "unknown mode names merged-fork-unvalidated-count" "merged-fork-unvalidated-count" "$output"
assert_contains "unknown mode names event-caller-failure-count" "event-caller-failure-count" "$output"
assert_contains "unknown mode names event-caller-clean-window-body" "event-caller-clean-window-body" "$output"

output=$("$SCRIPT" 2>&1)
code=$?
assert_exit_code "no mode exit" 1 "$code"
assert_contains "no mode message" "unknown mode ''" "$output"
assert_contains "unknown mode names check-issue-urls" "check-issue-urls" "$output"
