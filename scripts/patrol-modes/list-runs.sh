# list-runs mode - one arm of the startup-failure patrol, split from the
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
#     A cap-exhausted walk is itself FATAL, not silent (issue
#     #1248, the homebrew-tap #905 / kubestellar-mcp #1515
#     contract): the API's own total_count for the same window
#     query is compared against the fetched total, and a window
#     the cap cannot cover fails the mode (exit 1) with both
#     numbers rather than reporting a truncated burst as the whole
#     window - the dropped runs are the oldest ones, which
#     establish burst duration. A response carrying no total_count
#     cannot be verified either way, so the walk is reported
#     unverified rather than assumed complete; no silent path
#     remains.
# No quotes around the command substitution, and 2>&1 inside it so a
# failed query's error text is captured in page_json. A failure is
# fatal here: the patrol must not report a false all-clear.
PER_PAGE=100
MAX_PAGES=10
# The burst cutoff (the console #25668 canonical fix, ported): a
# run created before the repository Actions policy that allows
# `pull_request_target` existed cannot evidence a current failure
# and must not count toward a burst. The 2026-12-10 re-filing was
# exactly this shape: this repository's slot filed fresh tracker
# #1276 with 20 runs created 06:41-11:29Z Dec 9, before policy
# 28093 existed at 15:38Z, and the owner closed it as detector
# replay with the "ignore runs older than the policy's activation"
# ruling (the same ruling, applied org-wide to policies
# 28092-28097 within seven seconds). Pre-fix history was being
# counted as current failure. Resolution order (see
# policy_cutoff_epoch_ms above): the policy API's earliest active
# enabling created_at; then POLICY_CUTOFF; then the recorded
# activation instant. Resolved BEFORE the walk so the policy reads
# do not interleave with the run pages. Every burst step
# downstream is gated on run_count != '0', so filtering the runs
# in the loop below makes "at least one post-policy
# startup_failure before filing" hold by construction - a window
# of only pre-policy runs reads as a clean window.
# The malformed-POLICY_CUTOFF exit inside the helper cannot cross
# the command substitution, so the helper prints the literal
# "invalid" marker for that case and the caller fails the mode.
cutoff_epoch="$(policy_cutoff_epoch_ms "$gh_bin" "$REPOSITORY")"
if [ "$cutoff_epoch" = "invalid" ]; then
  exit 1
fi
since_iso="$(date -u -d "${lookback_hours} hours ago" '+%Y-%m-%dT%H:%M:%SZ')"
runs_json=""
page=1
window_total=""
fetched_total=0
while [ "$page" -le "$MAX_PAGES" ]; do
  page_json=""
  # The page emits its own bookkeeping before the run lines:
  # `# page_runs <n>` (this page's RAW run count, all
  # startup_failure runs the API returned BEFORE the
  # pull_request_target filter, so the stop condition compares
  # like with like - during the 2026-12-04/05/06 burst,
  # mixed-event pages (startup_failure runs triggered by
  # schedule/push alongside the pull_request_target ones) are the
  # expected case, and filtering first and comparing against
  # per_page reads any such full page as partial and stops
  # pagination early, silently re-truncating the window) and,
  # when the API response carries it, `# window_total <n>` (the
  # server-computed total_count for the SAME window query, read
  # by the cap check after the walk; the tap #905 marker shape).
  # Both are stripped from the page before the runs are appended.
  if ! page_json="$("$gh_bin" api \
    "repos/${REPOSITORY}/actions/runs?status=startup_failure&created=${since_iso}..*&per_page=${PER_PAGE}&page=${page}" \
    --jq '(if .total_count then "# window_total " + (.total_count | tostring) else empty end),
          (.workflow_runs
          | (. | length | "# page_runs " + tostring),
            (map(select(.event == "pull_request_target"))
            | map([(.id | tostring), .name, .created_at, .head_branch // ""] | @tsv)
            | .[]))' 2>&1)"; then
    echo "startup_failure_patrol.sh: list-runs: gh api failed for repo=${REPOSITORY} page=${page}: ${page_json}" >&2
    exit 1
  fi
  # Marker lines are pagination bookkeeping, not runs: read them,
  # then strip them from the page before appending.
  page_runs="$(printf '%s\n' "$page_json" | sed -n 's/^# page_runs //p')"
  page_window_total="$(printf '%s\n' "$page_json" | sed -n 's/^# window_total //p')"
  if [ -n "$page_window_total" ]; then
    # Once captured, never unset: a later page that omits the
    # total (a stub, or an API variant) must not lose the first
    # page's value - the comparison below reads one stable number
    # (the tap #905 idempotence rule).
    window_total="$page_window_total"
  fi
  # Raw runs collected so far, summed per page (page_runs is the
  # current page's raw count): this is the number the cap check
  # compares against the API's total_count, so it must count
  # every fetched page exactly once.
  fetched_total=$(( fetched_total + ${page_runs:-0} ))
  runs_json="${runs_json}$(printf '%s\n' "$page_json" | grep -v '^# \(page_runs\|window_total\) ')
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
# The cap must not truncate silently (issue #1248, the
# homebrew-tap #905 / kubestellar-mcp #1515 contract): when the
# walk consumed MAX_PAGES full pages without a partial one, the
# window may hold more runs than were fetched. The API's
# total_count (the same server-computed field the walk carries as
# the `# window_total` marker) is the exact in-window total, so
# when it exceeds the fetched total the mode fails loudly with
# both numbers instead of reporting a truncated window as
# complete - the burst body's counts, the workflow's run_count
# and the issue's run table would all otherwise carry a ceiling
# as if it were the window. A stub or API variant that omits
# total_count cannot be checked this way; the walk is then
# reported unverified rather than assumed complete, so no silent
# path remains either way.
if [ "$page" -gt "$MAX_PAGES" ]; then
  # A non-numeric total_count marker (corrupt response, stub
  # drift) must not crash the comparison: treat it as absent so
  # the unverified-capped branch below reports it rather than a
  # bash arithmetic error mid-diagnostic.
  case "$window_total" in
    ''|*[!0-9]*) window_total="" ;;
  esac
  if [ -n "$window_total" ] && [ "$window_total" -gt "$fetched_total" ]; then
    echo "startup_failure_patrol.sh: list-runs: page cap truncated the window for repo=${REPOSITORY}: the API reports ${window_total} startup_failure runs since ${since_iso} but the ${MAX_PAGES}-page walk fetched only ${fetched_total}; raise MAX_PAGES (currently ${MAX_PAGES} pages x ${PER_PAGE} runs) so the patrol reports the whole window - the burst class's oldest runs, which establish burst duration, are the ones a cap drops first (#1248, the homebrew-tap #905 / kubestellar-mcp #1515 contract ported)" >&2
    exit 1
  fi
  if [ -z "$window_total" ]; then
    echo "startup_failure_patrol.sh: list-runs: page cap reached for repo=${REPOSITORY} and the API response carried no total_count to verify the window against: fetched ${fetched_total} runs in ${MAX_PAGES} full pages; raise MAX_PAGES (currently ${MAX_PAGES} pages x ${PER_PAGE} runs) or verify the window total by hand - a capped walk must not report a truncated window as complete (#1248, the homebrew-tap #905 / kubestellar-mcp #1515 contract ported)" >&2
    exit 1
  fi
fi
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
  if [ "$created_epoch" -ge "$since_epoch" ] && \
     [ "$created_epoch" -ge "$cutoff_epoch" ]; then
    printf '%s\t%s\t%s\t%s\n' "$run_id" "$wf_name" "$created_at" "$branch"
  fi
done <<EOF2
$runs_json
EOF2
