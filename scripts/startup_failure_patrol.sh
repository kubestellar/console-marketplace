#!/usr/bin/env bash
# startup_failure_patrol.sh - the scheduled Actions-API patrol the
# scheduled-scan-alert-gap runbook's response step 4 proposes for the
# correlated `pull_request_target` `startup_failure` burst class
# (runbooks/scheduled-scan-alert-gap.md, "Incident class: correlated
# startup_failure bursts across all pull_request_target workflows").
#
# Why this exists: a `workflow_run`-triggered arm can never observe a
# source run that concluded `startup_failure` - GitHub does not start
# the downstream run for such a source (the constraint proven in
# kubestellar/console-kb#3980) - so
# .github/workflows/workflow-failure-issue.yml cannot be extended to
# cover the burst class. The only viable detector is a scheduled
# workflow querying the Actions API over a lookback window, which is
# what the startup-failure-patrol workflow (issue #1110 step 2, to be
# landed by a workflows-permission lane) runs; this script is its
# tested half (the query, the lookback filter and the body rendering
# live here, not inline in the workflow, matching how
# test_apply-branch-protection.sh serves apply-branch-protection.sh).
# The class recurred here at a 100% rate on both 2026-12-04 (49/49,
# tracked by #1087) and 2026-12-05 (23/23, tracked by #1110), crossing
# the runbook's explicit escalation threshold.
#
# Shape follows the landed, security-reviewed reference implementation
# in kubestellar/homebrew-tap (PR #835, hardened by sec-check
# homebrew-tap#836 in PR #838 and paginated by homebrew-tap#846 in PR
# #845), including its markdown-escaping rule (see md_escape_field
# below) and its window/paging design (see the list-runs case).
#
# Modes:
#   startup_failure_patrol.sh list-runs
#     Queries the Actions API for runs concluded `startup_failure` in
#     this repository, filters to the documented burst class (event
#     `pull_request_target`) and to the last LOOKBACK_HOURS hours
#     (default 26, slightly more than a day so a daily patrol never
#     misses a burst that straddles two patrol runs), and prints one TSV
#     line per run: `<run-id>\t<workflow-name>\t<created-at>\t<branch>`.
#     Prints nothing (exit 0) when the window is clean. The window is
#     bounded server-side (`created=<since>..*`) and pages past the
#     100-run API page cap until a partial page (MAX_PAGES=10 sanity
#     cap), so a burst larger than one page is reported in full - the
#     truncation defect homebrew-tap#846 documented on this same patrol
#     shape when its burst put 107 in-window runs in one repository;
#     the fix is issue #1153 here.
#   startup_failure_patrol.sh patrol-body
#     Renders the markdown body for the burst issue from the TSV on
#     stdin (the output of list-runs): the lookback window, the run
#     count, the run table, and the runbook link. Used for both the
#     new-issue and the comment-on-existing paths, like
#     workflow-failure-issue.yml's own body-building steps.
#
# Required env vars:
#   REPOSITORY        - e.g. "kubestellar/console-marketplace" (both modes)
# Optional:
#   LOOKBACK_HOURS    - lookback window for list-runs / window line in
#                       the body (default 26)
#   GH                - override the gh binary (used by tests)
#   NOW               - override the timestamp line (used by tests)
#   PATROL_RUN_URL    - link to the patrol run itself, appended to the
#                       body when set (used by the workflow)
#
# list-runs exit status: 0 on a successful query whether or not any runs
# were found (an empty window is a clean window, not a failure), 1 on a
# failed query so a dead patrol never reports a false all-clear.
# patrol-body exit status: 0 on success, 1 on missing env var.
#
# Stdout-only structured output: no exporter, metrics backend, or
# off-box data flow is added.

# shellcheck disable=SC2016  # literal backtick/markdown strings in single quotes, not variable expansion
set -uo pipefail

mode="${1:-}"
now="${NOW:-$(date -u '+%Y-%m-%d %H:%M UTC')}"
lookback_hours="${LOOKBACK_HOURS:-26}"

require() {
  local var_name="$1"
  if [ -z "${!var_name:-}" ]; then
    echo "startup_failure_patrol.sh: missing required env var $var_name" >&2
    exit 1
  fi
}

# md_escape_field <string> - render <string> as inert markdown table-cell
# content (the rule homebrew-tap#836 established after the same patrol
# there was found to interpolate unescaped fields). The patrol body
# interpolates Actions-API fields into a GitHub issue; the run's
# head_branch comes from a pull request's source branch, which an
# outside PR author chooses freely (Git ref-name rules still allow
# backticks, pipes, brackets, <, > and &), and the workflow name is
# repo-maintained but untrusted input all the same. Unescaped,
# a branch name like `ev`il|[b](https://evil.example/x)` breaks out of
# the inline-code span, splits the table row and plants a live link in
# an auto-filed issue an on-call maintainer reads mid-incident.
#
# Escapes: & < > ` [ ] as HTML entities (they render as literal
# characters on GitHub, so the reader still sees the original branch
# name), and | as \| so a cell cannot break the table layout. sed is
# used rather than bash ${var//pat/repl}: a literal & in a pattern
# replacement is special under bash 5.2's patsub_replacement (it reuses
# the matched text), and the entity replacements all contain &.
md_escape_field() {
  printf '%s' "$1" | sed \
    -e 's/&/\&amp;/g' \
    -e 's/</\&lt;/g' \
    -e 's/>/\&gt;/g' \
    -e 's/`/\&#96;/g' \
    -e 's/\[/\&#91;/g' \
    -e 's/\]/\&#93;/g' \
    -e 's/|/\\|/g'
}

case "$mode" in
  list-runs)
    require REPOSITORY
    gh_bin="${GH:-gh}"
    # Window and paging design (issue #1153, the homebrew-tap #846 shape
    # this script's header cites as its reference implementation):
    #   - the lookback window is ALSO passed server-side as the Actions
    #     runs API's `created=<since>..*` parameter, so a page is bounded
    #     to the window by the API rather than by the newest-first
    #     ordering that a single page happens to have;
    #   - pages are fetched until one returns fewer than PER_PAGE raw
    #     runs (that partial page is the last; the raw count is the
    #     page's total startup_failure runs BEFORE the pull_request_
    #     target filter, see the marker comment below), with a sanity
    #     cap of MAX_PAGES so a pathological result set cannot loop a
    #     scheduled job forever. homebrew-tap's same burst class put 107
    #     in-window runs in one repository: a single per_page=100 page
    #     silently truncated the window by exactly the runs that
    #     mattered (the oldest ones, which establish burst duration).
    # No quotes around the command substitution, and 2>&1 inside it so a
    # failed query's error text is captured in page_json. A failure is
    # fatal here: the patrol must not report a false all-clear.
    PER_PAGE=100
    MAX_PAGES=10
    since_iso="$(date -u -d "${lookback_hours} hours ago" '+%Y-%m-%dT%H:%M:%SZ')"
    runs_json=""
    page=1
    while [ "$page" -le "$MAX_PAGES" ]; do
      page_json=""
      # The page-raw run count is emitted on the first TSV line as
      # `# page_runs <n>` so the stop condition compares like with like:
      # the page's total startup_failure runs, not the subset that
      # survives the pull_request_target filter. During the
      # 2026-12-04/05/06 burst, mixed-event pages (startup_failure runs
      # triggered by schedule/push alongside the pull_request_target
      # ones) are the expected case: filtering first and comparing
      # against per_page reads any such full page as partial and stops
      # pagination early, silently re-truncating the window.
      if ! page_json="$("$gh_bin" api \
        "repos/${REPOSITORY}/actions/runs?status=startup_failure&created=${since_iso}..*&per_page=${PER_PAGE}&page=${page}" \
        --jq '.workflow_runs
              | (. | length | "# page_runs " + tostring),
                (map(select(.event == "pull_request_target"))
                | map([(.id | tostring), .name, .created_at, .head_branch // ""] | @tsv)
                | .[])' 2>&1)"; then
        echo "startup_failure_patrol.sh: list-runs: gh api failed for repo=${REPOSITORY} page=${page}: ${page_json}" >&2
        exit 1
      fi
      # Strip the marker line from the page before appending: it is
      # pagination bookkeeping, not a run.
      page_runs="$(printf '%s\n' "$page_json" | sed -n 's/^# page_runs //p')"
      runs_json="${runs_json}$(printf '%s\n' "$page_json" | grep -v '^# page_runs ')
"
      # A page that came back short is the last page: the API has no
      # more matching runs. The raw page count (all startup_failure
      # runs the API returned, before the event filter) is compared
      # against PER_PAGE so a mixed-event full page still pages on.
      if [ "${page_runs:-0}" -lt "$PER_PAGE" ]; then
        break
      fi
      page=$((page + 1))
    done
    # Filter to the lookback window in a second pass rather than relying
    # on the server-side `created=` filter alone: LOOKBACK_HOURS must
    # stay overridable by tests without their fixtures caring about it,
    # the window math is easier to audit as one datediff loop than as a
    # jq expression, and the client-side filter is defense-in-depth
    # against any clock skew between the runner and the API's created
    # timestamps.
    since_epoch="$(date -u -d "${lookback_hours} hours ago" +%s)"
    while IFS="$(printf '\t')" read -r run_id wf_name created_at branch; do
      [ -n "$run_id" ] || continue
      created_epoch="$(date -u -d "$created_at" +%s 2>/dev/null)" || continue
      if [ "$created_epoch" -ge "$since_epoch" ]; then
        printf '%s\t%s\t%s\t%s\n' "$run_id" "$wf_name" "$created_at" "$branch"
      fi
    done <<EOF2
$runs_json
EOF2
    ;;
  patrol-body)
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
    printf 'Follow the [incident-class section of the Scheduled Scan Alert Gap runbook](https://github.com/%s/blob/main/runbooks/scheduled-scan-alert-gap.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows): verify the burst signature, corroborate against sibling repositories before assuming a repo-local cause, and do not change any `.github/workflows/` file in response to a sibling-correlated burst.\n\n' "$REPOSITORY"
    printf -- '---\n'
    printf '*This issue was automatically created by the startup-failure patrol workflow.*\n'
    ;;
  *)
    echo "startup_failure_patrol.sh: unknown mode '$mode' (expected list-runs|patrol-body)" >&2
    exit 1
    ;;
esac

