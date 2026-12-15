# clean-window-body mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The resolution half of the burst tracker's close condition (the
# console-kb spec 8 port): every burst step above is gated on
# run_count != '0', so on a clean window the open tracker would
# otherwise wait forever for the all-clear its own close condition
# names. The heading must stay byte-identical to
# CLEAN_WINDOW_HEADING: it is the only evidence the close audit
# below accepts. The mode deliberately does not close the issue -
# ending an incident stays a human act, so a maintainer closes the
# tracker with this comment as the evidence.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
printf '%s\n' "$CLEAN_WINDOW_HEADING"
printf '\n'
printf 'The scheduled Actions-API patrol found **zero** `pull_request_target` workflow runs that concluded `startup_failure` in the last %s hours.\n\n' "$lookback_hours"
printf '| Detail | Value |\n'
printf '|--------|-------|\n'
printf '| **Repository** | `%s` |\n' "$REPOSITORY"
printf '| **Clean window reported** | %s |\n' "$now"
if [ -n "${PATROL_RUN_URL:-}" ]; then
  printf '| **Patrol run** | %s |\n' "$PATROL_RUN_URL"
fi
printf '\n'
printf 'This is the close condition this issue was waiting on: the tracker stays open until the burst clears **and** a patrol window reports a clean pass, and this run'"'"'s %s-hour lookback found no in-class run. Both halves now hold.\n\n' "$lookback_hours"
printf 'A maintainer can close this issue with this comment as the evidence (the patrol deliberately does not close it itself, so ending an incident stays a human act). If the burst recurs, the patrol files or comments on this issue again within its next %s-hour window.\n\n' "$lookback_hours"
printf 'Follow the [incident-class section of the Scheduled Scan Alert Gap runbook](https://github.com/%s/blob/main/runbooks/scheduled-scan-alert-gap/incident-class.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows) for the full close discipline.\n\n' "$REPOSITORY"
printf -- '---\n'
printf '*This comment was automatically created by the startup-failure patrol workflow.*\n'
