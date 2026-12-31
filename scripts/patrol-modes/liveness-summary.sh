# liveness-summary mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The structured outcome record for the liveness job (issue
# #1281), keyed on LIVENESS_STATUS not the late count alone: the
# count cannot distinguish a clean window from a dead query, and
# keying on the count is exactly how a failed query reads as
# clean. The record is emitted first (so a failure is still
# grep-able), then the exit status carries it to the job
# conclusion for an if: always() step - the same contract
# patrol-summary holds for the patrol job. "late" exits 0: a late
# workflow is the mode's detected state (the alarm branch belongs
# to the workflow's issue/comment steps), not a liveness-job
# failure, the same way a burst marks the incident in
# patrol-summary rather than redding the patrol.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
require LIVENESS_STATUS
require LATE_COUNT
status="${LIVENESS_STATUS}"
case "$status" in
  pass|late) level='info' ;;
  query_error) level='error' ;;
  *) level='error'; status='query_error' ;;
esac
# The action leg's vocabulary guard (the fold on #1375, the kb
# #4238 class port): the liveness job's steps write
# none/comment/issue, and a bound value outside that set is a
# typo'd workflow binding - query_error, level error, exit 1
# after the record is emitted. Unset stays unknown.
action="$(validate_action_leg LIVENESS_ACTION "$LIVENESS_ACTION_VOCABULARY")"
if [ "$action" = "query_error" ]; then
  level='error'
fi
# One batched escape for the whole record (issue #1588): the three
# escaped legs paid a python3 fork each; the order is the printf's
# field order, level/status excepted as before.
mapfile -t esc < <(json_escape_batch "$LATE_COUNT" "$action" "$REPOSITORY")
printf 'SCHEDULED_LIVENESS_SUMMARY: {"level":"%s","status":"%s","late_count":"%s","action":"%s","repository":"%s"}\n' \
  "$level" "$status" "${esc[0]}" \
  "${esc[1]}" "${esc[2]}"
summary_table="## Scheduled Workflow Liveness

| Metric | Value |
|--------|-------|
| Status | ${status} |
| Late workflows | ${LATE_COUNT} |
| Action | ${action} |"
write_step_summary "$summary_table"
# The status/action pair coherence (the fold on #1375), keyed on
# the liveness job's own step gating: the clean branch writes
# LIVENESS_ACTION=none, only a late window reaches the two filing
# branches (comment on the existing tracker, issue for a new one),
# and the dead query cannot have filed. An unknown action keeps
# every status (the one-sided rule; by-hand runs never refused).
# The refusals run before the bare status exits so each names its
# pair, the same emit-first contract patrol-summary's carry.
if [ "$status" = "pass" ] && [ "$action" != "unknown" ] && [ "$action" != "none" ]; then
  echo "startup_failure_patrol.sh: liveness-summary: a pass LIVENESS_STATUS requires LIVENESS_ACTION none or unknown (got '${action}')" >&2
  exit 1
fi
if [ "$status" = "late" ] && [ "$action" = "none" ]; then
  echo "startup_failure_patrol.sh: liveness-summary: a late LIVENESS_STATUS requires a filing LIVENESS_ACTION, not none (got '${action}')" >&2
  exit 1
fi
if [ "$status" = "query_error" ] && [ "$action" != "unknown" ] && [ "$action" != "query_error" ]; then
  echo "startup_failure_patrol.sh: liveness-summary: a query_error LIVENESS_STATUS requires LIVENESS_ACTION unknown or query_error, never a measured action (got '${action}')" >&2
  exit 1
fi
if [ "$status" != "pass" ] && [ "$status" != "late" ]; then
  exit 1
fi
if [ "$action" = "query_error" ]; then
  exit 1
fi
