# cross-mode-pins section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# The cross-mode pin: the heading clean-window-body renders is the
# heading audit-tracker-closes accepts. Since the #1382 per-mode split
# the constant lives in scripts/patrol-modes/patrol_lib.sh (the shared
# library every mode sources), the render in
# scripts/patrol-modes/clean-window-body.sh and the audit match in
# scripts/patrol-modes/audit-tracker-closes.sh; a drift between them
# makes every compliant close read as a violation (pinned here because
# the two modes are separate arms of the same contract, the console-kb
# CLEAN_WINDOW_HEADING lesson). The pins grep the FILES rather than
# passing a whole script through assert_contains: the helper's
# printf | grep -q pipeline breaks on a haystack this large (grep -q
# exits on first match and printf takes the SIGPIPE under pipefail),
# which would read as a missing needle.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
PATROL_LIB="$REPO_ROOT/scripts/patrol-modes/patrol_lib.sh"
CLEAN_WINDOW_BODY="$REPO_ROOT/scripts/patrol-modes/clean-window-body.sh"
AUDIT_TRACKER_CLOSES="$REPO_ROOT/scripts/patrol-modes/audit-tracker-closes.sh"
pin_one_heading_constant() {
  grep -qF 'CLEAN_WINDOW_HEADING="## Clean window: pull_request_target startup_failure burst"' "$PATROL_LIB"
}
if pin_one_heading_constant; then
  record_pass "cross-mode pin: one heading constant"
else
  record_fail "cross-mode pin: one heading constant" "the heading must live in the CLEAN_WINDOW_HEADING constant (grep of $PATROL_LIB)"
fi
pin_body_renders_constant() {
  grep -qF 'printf '"'"'%s\n'"'"' "$CLEAN_WINDOW_HEADING"' "$CLEAN_WINDOW_BODY"
}
if pin_body_renders_constant; then
  record_pass "cross-mode pin: body renders the constant"
else
  record_fail "cross-mode pin: body renders the constant" "clean-window-body must render the constant (grep of $CLEAN_WINDOW_BODY)"
fi
pin_audit_matches_constant() {
  grep -qF -- '--arg heading "$CLEAN_WINDOW_HEADING"' "$AUDIT_TRACKER_CLOSES"
}
if pin_audit_matches_constant; then
  record_pass "cross-mode pin: audit matches the constant"
else
  record_fail "cross-mode pin: audit matches the constant" "the audit must classify against the same constant (grep of $AUDIT_TRACKER_CLOSES)"
fi
