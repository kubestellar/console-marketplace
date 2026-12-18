# event-caller-clean-window-body mode - one arm of the startup-failure
# patrol, split from the monolith's `case "$mode"` dispatch shape by the
# #1382 per-mode split (a new mode lands as its own file here, one dispatch
# arm in scripts/startup_failure_patrol.sh, one name in the unknown-mode
# error string and one suite section - the lockstep sites the
# mode-registry derivation gate holds). The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The resolution half of the event-caller tracker's close condition (issue
# #1446, the #1238 recovery-gap class on the fourth window): the
# event-caller alarm step fires only on a detected window, so on a clean
# window the open tracker would otherwise wait forever for the all-clear
# its own close condition names - the exact gap the burst arm's
# clean-window-body mode closed for the burst tracker (the #1238 folded
# finding, console-kb spec 8's port). The runbook's event-caller triage
# step 3 names "the same all-clear contract the burst trackers carry";
# this mode is the body that contract renders for THIS class. The heading
# is class-specific, never the burst CLEAN_WINDOW_HEADING: the burst
# heading's text names the pull_request_target burst, and a maintainer
# closing an event-caller tracker on burst evidence would be closing it
# on a comment about a different class.
# The mode deliberately does not close the issue - ending an incident
# stays a human act, so a maintainer closes the tracker with this
# comment as the evidence, the same rule the burst all-clear carries.
# Until the workflow half lands (the `Comment clean event-caller
# window` step issue #1446 specifies for a workflows-permission lane or
# a human), the by-hand invocation below is the between-runs path the
# runbook's triage step 3 documents.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY, the
# EVENT_CALLER_WINDOW_HOURS constant and the helper functions come from
# scripts/patrol-modes/patrol_lib.sh, sourced by the dispatcher before
# this file; a mode body cannot be linted standalone.
require REPOSITORY
# The window the all-clear attests: the event-caller arm's own window
# constant (default 26, the same one-daily-slot-plus-slack shape
# list-runs uses), NOT the burst lookback_hours the burst clean-window
# body reads - the two arms measure different windows over the same
# run, and an all-clear that names the wrong window attests the wrong
# measurement.
event_caller_clean_window_hours="${EVENT_CALLER_WINDOW_HOURS:-26}"
printf '%s\n' "## Clean window: event-triggered workflow failing at startup"
printf '\n'
printf 'The scheduled Actions-API patrol found **zero** `startup_failure` runs of the watched event-triggered reusable-caller workflows (add-help-wanted, ai-fix, assignment-helper, copilot-dco, feedback, greetings, label-helper) in the last %s hours.\n\n' "$event_caller_clean_window_hours"
printf '| Detail | Value |\n'
printf '|--------|-------|\n'
printf '| **Repository** | `%s` |\n' "$REPOSITORY"
printf '| **Clean window reported** | %s |\n' "$now"
if [ -n "${PATROL_RUN_URL:-}" ]; then
  printf '| **Patrol run** | %s |\n' "$PATROL_RUN_URL"
fi
printf '\n'
printf 'This is the close condition this issue was waiting on: the tracker stays open until the detected window clears **and** a patrol window reports a clean pass over the event-caller class, and this run'"'"'s %s-hour lookback found no watched-caller `startup_failure` run. Both halves now hold.\n\n' "$event_caller_clean_window_hours"
printf 'A maintainer can close this issue with this comment as the evidence (the patrol deliberately does not close it itself, so ending an incident stays a human act). If the class recurs, the patrol comments on this issue again within its next %s-hour window.\n\n' "$event_caller_clean_window_hours"
printf 'Follow the [event-caller section of the Scheduled Scan Alert Gap runbook](https://github.com/%s/blob/main/runbooks/scheduled-scan-alert-gap/detector-classes.md#an-event-triggered-workflow-failing-at-startup-event-caller-class) for the full triage steps.\n\n' "$REPOSITORY"
printf -- '---\n'
printf '*This comment was automatically created by the startup-failure patrol workflow.*\n'
