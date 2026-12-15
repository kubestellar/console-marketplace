# patrol-body mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
printf '## pull_request_target startup_failure burst\n\n'
printf 'The scheduled Actions-API patrol found `pull_request_target` workflow runs that concluded `startup_failure` in the last %s hours.\n\n' "$lookback_hours"
printf '| Detail | Value |\n'
printf '|--------|-------|\n'
printf '| **Repository** | `%s` |\n' "$REPOSITORY"
printf '| **Detected** | %s |\n' "$now"
if [ -n "${PATROL_RUN_URL:-}" ]; then
  printf '| **Patrol run** | %s |\n' "$PATROL_RUN_URL"
fi
printf '\n'
run_count=0
branch_summary=""
while IFS="$(printf '\t')" read -r run_id wf_name created_at branch; do
  [ -n "$run_id" ] || continue
  if [ "$run_count" -eq 0 ]; then
    printf '| Run | Workflow | Created | Branch |\n'
    printf '|-----|----------|---------|--------|\n'
  fi
  # wf_name and branch are escaped: both can carry markdown
  # metacharacters, and branch is attacker-chosen via a PR source
  # branch. run_id and created_at come from the API and are inert.
  printf '| [%s](https://github.com/%s/actions/runs/%s) | %s | %s | `%s` |\n' \
    "$run_id" "$REPOSITORY" "$run_id" "$(md_escape_field "$wf_name")" \
    "$created_at" "$(md_escape_field "$branch")"
  run_count=$((run_count + 1))
  if ! printf '%s\n' "$branch_summary" | grep -qxF "$branch"; then
    branch_summary="${branch_summary}${branch}
"
  fi
done
branch_count="$(printf '%s' "$branch_summary" | grep -c .)"
printf '\n**%s run(s) across %s branch(es).**\n\n' \
  "$run_count" "$branch_count"
printf 'Follow the [incident-class section of the Scheduled Scan Alert Gap runbook](https://github.com/%s/blob/main/runbooks/scheduled-scan-alert-gap/incident-class.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows): verify the burst signature, corroborate against sibling repositories before assuming a repo-local cause, and do not change any `.github/workflows/` file in response to a sibling-correlated burst.\n\n' "$REPOSITORY"
printf -- '---\n'
printf '*This issue was automatically created by the startup-failure patrol workflow.*\n'
