# event-caller-clean-window-body section of the startup-failure patrol
# regression suite, split shape per issue #1382 (the #1379 Option A
# follow-up): SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh - it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers (make_stub_gh
# and friends) and its work_dir cleanup trap; it must never be executed
# standalone. The assertions follow the clean-window-body section's
# shape (the burst tracker's all-clear body) applied to the
# event-caller tracker's all-clear (issue #1446, the #1238
# recovery-gap class on the fourth window).
# --- event-caller-clean-window-body (issue #1446's script half) ---
# The event-caller tracker's close condition is "the detected window
# clears AND a patrol window reports a clean pass over the class";
# until this mode existed the second half had no body to render,
# because the alarm step fires only on a detected window. These cases
# pin the all-clear body the by-hand invocation (and, once the
# workflow half lands, the `Comment clean event-caller window` step)
# posts on the open tracker - and, load-bearing, the heading: it is
# class-specific and must NEVER be the burst CLEAN_WINDOW_HEADING,
# because the burst heading names the pull_request_target burst and a
# maintainer closing this tracker on burst evidence would close it on
# a comment about a different class.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.

# The rendered body: heading first, repository, window, timestamp, the
# optional patrol run link, and the human-closes rule. The mode writes
# to stdout only (the caller redirects it into a body file), so there
# is no step-summary file to point GITHUB_STEP_SUMMARY at.
output=$(REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-18 07:30 UTC" \
  PATROL_RUN_URL="https://github.com/kubestellar/console-marketplace/actions/runs/50009161310" \
  "$SCRIPT" event-caller-clean-window-body 2>&1)
code=$?
assert_exit_code "event-caller-clean-window-body exit" 0 "$code"
assert_contains "event-caller-clean-window-body heading first" "## Clean window: event-triggered workflow failing at startup" "$(printf '%s' "$output" | head -1)"
assert_not_contains "event-caller-clean-window-body never the burst heading" "pull_request_target startup_failure burst" "$output"
assert_contains "event-caller-clean-window-body repo row" '| **Repository** | `kubestellar/console-marketplace` |' "$output"
assert_contains "event-caller-clean-window-body clean window reported" '| **Clean window reported** | 2026-12-18 07:30 UTC |' "$output"
assert_contains "event-caller-clean-window-body patrol run link" '| **Patrol run** | https://github.com/kubestellar/console-marketplace/actions/runs/50009161310 |' "$output"
assert_contains "event-caller-clean-window-body names the window" "in the last 26 hours" "$output"
assert_contains "event-caller-clean-window-body names the watched class" "add-help-wanted, ai-fix, assignment-helper, copilot-dco, feedback, greetings, label-helper" "$output"
assert_contains "event-caller-clean-window-body both halves hold" "Both halves now hold" "$output"
assert_contains "event-caller-clean-window-body human-closes rule" "the patrol deliberately does not close it itself" "$output"
assert_contains "event-caller-clean-window-body runbook link" "#an-event-triggered-workflow-failing-at-startup-event-caller-class" "$output"
assert_contains "event-caller-clean-window-body attribution" "*This comment was automatically created by the startup-failure patrol workflow.*" "$output"

# The window is the event-caller arm's own constant, overridable
# independently of the burst LOOKBACK_HOURS.
output=$(REPOSITORY="kubestellar/console-marketplace" \
  EVENT_CALLER_WINDOW_HOURS=48 \
  "$SCRIPT" event-caller-clean-window-body 2>&1)
code=$?
assert_exit_code "event-caller-clean-window-body window override exit" 0 "$code"
assert_contains "event-caller-clean-window-body window override" "in the last 48 hours" "$output"

# LOOKBACK_HOURS (the burst window) must NOT steer this body: the
# all-clear attests the window the event-caller arm measured.
output=$(REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=72 \
  "$SCRIPT" event-caller-clean-window-body 2>&1)
code=$?
assert_exit_code "event-caller-clean-window-body burst-lookback ignored exit" 0 "$code"
assert_contains "event-caller-clean-window-body burst-lookback ignored" "in the last 26 hours" "$output"
assert_not_contains "event-caller-clean-window-body burst-lookback not 72" "in the last 72 hours" "$output"

# Without PATROL_RUN_URL the body carries no patrol-run row.
output=$(REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" event-caller-clean-window-body 2>&1)
code=$?
assert_exit_code "event-caller-clean-window-body no-run-url exit" 0 "$code"
assert_not_contains "event-caller-clean-window-body no-run-url row" '| **Patrol run** |' "$output"

# Missing REPOSITORY exits 1 with the required-env-var message.
output=$("$SCRIPT" event-caller-clean-window-body 2>&1)
code=$?
assert_exit_code "event-caller-clean-window-body missing env exit" 1 "$code"
assert_contains "event-caller-clean-window-body missing env message" "missing required env var REPOSITORY" "$output"
