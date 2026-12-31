# merged-fork-unvalidated-count mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The merged-without-validation observer (the fold on #1109, the
# port of kubestellar/docs#7929 and kubestellar/console-kb#4199):
# counts this repository's `pull_request` runs concluded `failure`
# whose jobs endpoint reports zero jobs - the record a fork PR
# leaves when tide merges it while its workflows were never
# approved to start. No other mode or workflow in this repository
# can observe the class (list-runs queries `startup_failure`,
# stuck-queued-count queries runs still `queued`, check-liveness
# reads the newest run's age, and the monitor/watcher fire on
# `workflow_run` completed events - a run that never starts never
# completes), the same argument that forced the patrol shape for
# the burst class.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
# A non-numeric UNVALIDATED_WINDOW_HOURS would make `date -u -d`
# fail, the API would answer the empty window with total_count: 0,
# and the mode would report a clean window it never checked - the
# exact false all-clear the exit-1 contract exists to prevent (the
# malformed-STUCK_THRESHOLD_HOURS refusal, applied here the same
# way).
unvalidated_window_hours="${UNVALIDATED_WINDOW_HOURS:-26}"
case "$unvalidated_window_hours" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: UNVALIDATED_WINDOW_HOURS must be a positive integer (got '${unvalidated_window_hours}')" >&2
    exit 1
    ;;
esac
# The fetch slack (issue #1592, the console-kb #4536/#4537 fix
# shape): the class's `failure` conclusion only arrives at MERGE
# time (the flip) while the server-side `created=` filter keys on
# PUSH time, and GitHub's runs endpoint ignores a server-side
# `updated=` filter (verified live in the kb investigation), so a
# fork PR waiting more than the window between push and merge is
# invisible to every patrol without a wider fetch: the patrols
# that covered its creation ran before the flip (the runs were
# not yet `failure`), and the patrols after the flip have already
# scrolled its push out of the `created=` bound. The observed
# worst gap is 71.1h (this repository's PR #1527); 96h sits above
# it plus slack. Deliberately independent of
# UNVALIDATED_WINDOW_HOURS: the fetch bound widens with observed
# merge latency while the window itself stays the patrol cadence.
# The REAL window is restored client-side on each row's
# `updated_at` (the flip instant, merge time to the second for the
# zero-job class) right after the fetch below, so the mode's
# semantics stay "merged within the window".
unvalidated_fetch_window_hours="${UNVALIDATED_FETCH_WINDOW_HOURS:-96}"
case "$unvalidated_fetch_window_hours" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: UNVALIDATED_FETCH_WINDOW_HOURS must be a positive integer (got '${unvalidated_fetch_window_hours}')" >&2
    exit 1
    ;;
esac
# The fetch bound: the real window pushed back by the fetch slack,
# floored at the window itself (a window-hours override larger
# than the slack needs no push-back at all, so the fetch never
# sits inside the real window).
if [ "$unvalidated_fetch_window_hours" -gt "$unvalidated_window_hours" ]; then
  unvalidated_fetch_hours="$unvalidated_fetch_window_hours"
else
  unvalidated_fetch_hours="$unvalidated_window_hours"
fi
# The real window's lower bound in epoch seconds (the client-side
# re-key's cutoff) and its upper bound (the mode's clock, pinned
# by NOW when set so a test can pin the window exactly - the same
# NOW anchoring the other window modes carry, so the fetch bound
# and the client-side cutoff always read ONE clock).
unvalidated_now_epoch="$(date -u -d "${NOW:-now}" '+%s')"
unvalidated_cutoff_epoch=$((unvalidated_now_epoch - unvalidated_window_hours * 3600))
unvalidated_fetch_since_epoch=$((unvalidated_now_epoch - unvalidated_fetch_hours * 3600))
gh_bin="${GH:-gh}"
unvalidated_since="$(date -u -d "@${unvalidated_fetch_since_epoch}" '+%Y-%m-%dT%H:%M:%SZ')"
# Stage 1: the candidates page - `pull_request` runs concluded
# `failure` created inside the FETCH window (the real window pushed
# back by the fetch slack, issue #1592), projected to
# `id<TAB>head_branch<TAB>head_repo<TAB>head_sha<TAB>updated_at`
# TSV lines (the head columns are issue #1361's classifier inputs:
# the class is defined on the runs at the PR's head, so each
# candidate row must carry the sha it ran at and the head
# repository the fork recovery needs; `updated_at` is the flip
# instant the client-side window re-key below reads). The fetch is
# bounded server-side (`created=<since>..*`) so a young failure
# cannot enter it client-side. A failed query is fatal: a dead
# query must never read as a clean window. gh's stderr goes to a
# scratch file, NOT into the captured rows, because gh can exit 0
# while warning on stderr and merging the streams would make the
# captured value multi-line.
gh_stderr="$(mktemp)"
trap 'rm -f "$gh_stderr"' EXIT
candidate_rows=""
page=1
while [ "$page" -le 10 ]; do
  page_ids=""
  if ! page_ids="$("$gh_bin" api \
    "repos/${REPOSITORY}/actions/runs?status=failure&event=pull_request&created=${unvalidated_since}..*&per_page=100&page=${page}" \
    --jq '.workflow_runs[] | [(.id | tostring), (.head_branch // ""), (.head_repository.full_name // ""), (.head_sha // ""), (.updated_at // "")] | @tsv' 2>"$gh_stderr")"; then
    echo "startup_failure_patrol.sh: merged-fork-unvalidated-count: gh api failed for repo=${REPOSITORY} status=failure event=pull_request fetch_window=${unvalidated_since}..* (page ${page}): $(cat "$gh_stderr")" >&2
    exit 1
  fi
  # gh warned but succeeded: keep the warning visible in the job log
  # while the id list stays clean.
  if [ -s "$gh_stderr" ]; then
    cat "$gh_stderr" >&2
  fi
  page_count="$(printf '%s\n' "$page_ids" | grep -c . || true)"
  if [ -z "$page_ids" ]; then
    page_count=0
  fi
  candidate_rows="${candidate_rows}${page_ids}"$'\n'
  # A short page is the listing's end; a full page at the cap is a
  # truncated walk and must fail loudly, never count as a partial
  # detection (a partial count reads as a smaller detection or,
  # worse, as clean).
  if [ "$page_count" -lt 100 ]; then
    break
  fi
  if [ "$page" -ge 10 ]; then
    echo "startup_failure_patrol.sh: merged-fork-unvalidated-count: candidate page cap (10) exhausted for repo=${REPOSITORY} fetch_window=${unvalidated_since}..*; refusing to report a partial count" >&2
    exit 1
  fi
  page=$((page + 1))
done
# Stage 1.5 (issue #1592): restore the REAL window client-side on
# each row's `updated_at` (the flip-to-`failure` instant, which for
# the zero-job class is the merge time to the second). The
# server-side `created=` bound is the FETCH bound, wider than the
# real window only because the endpoint has no `updated=` filter,
# so this client-side filter is what restores the mode's own
# semantics - "merged within the window", not "pushed within the
# window". A row whose `updated_at` is missing or unparsable is
# KEPT, not dropped: a row the wider fetch surfaced with no
# parseable flip time cannot be shown to be in or out of the
# window, and a dropped row would read as a clean window (the same
# polarity the class's unresolved-PR-resolution path carries: an
# unknown never excludes).
filtered_candidate_rows=""
while IFS= read -r cand_row; do
  [ -z "$cand_row" ] && continue
  cand_updated_at="${cand_row##*$'\t'}"
  if [ -z "$cand_updated_at" ] || [ "$cand_updated_at" = "$cand_row" ]; then
    # No updated_at column at all (a malformed row): keep it, the
    # unknown-never-excludes polarity.
    filtered_candidate_rows="${filtered_candidate_rows}${cand_row}"$'\n'
    continue
  fi
  if ! cand_updated_epoch="$(date -u -d "$cand_updated_at" '+%s' 2>/dev/null)"; then
    # Unparsable flip time: keep it (an unknown never excludes).
    filtered_candidate_rows="${filtered_candidate_rows}${cand_row}"$'\n'
    continue
  fi
  if [ "$cand_updated_epoch" -lt "$unvalidated_cutoff_epoch" ] || [ "$cand_updated_epoch" -gt "$unvalidated_now_epoch" ]; then
    # The flip sits outside the real window (before the cutoff or
    # after the mode's clock): the wider fetch must not widen the
    # count.
    continue
  fi
  filtered_candidate_rows="${filtered_candidate_rows}${cand_row}"$'\n'
done <<EOF8
$candidate_rows
EOF8
candidate_rows="$filtered_candidate_rows"
# Stage 2: classify each candidate by its jobs count - the zero-job
# signature. One jobs query per candidate (per_page=1,
# total_count projection): the candidate page is bounded by the
# window's failure count, and a healthy window's candidates are
# few (an ordinary failing PR produces runs WITH jobs, which the
# classifier discards; the zero-job shape this mode hunts only
# appears at a fork merge). A dead or unparsable jobs query on ANY
# candidate is fatal: one corrupt row must never silently
# undercount the class.
#
# Stage 3 (issue #1361, the docs #7953 / console-kb #4213 head
# comparison): each ZERO-JOB run resolves its PR before counting,
# because the class is defined on the runs at the PR's final
# head. Two resolution queries, both read through the same
# scratch-stderr shape the earlier stages use:
#   1. `repos/<repo>/commits/<sha>/pulls` - the PR(s) whose head
#      is exactly the run's head. Answers for same-repo heads;
#      returns an EMPTY array for fork-PR head commits (the
#      documented blind spot the docs sibling verified live on
#      docs#7954 - and fork PRs are the entire class this mode
#      targets), so an empty answer falls through to stage 2,
#      never "no PR exists".
#   2. `repos/<repo>/pulls?head=<owner>:<branch>&state=all` - the
#      one PR whose head ref is exactly that pair, merged or not.
#      This is how a fork PR resolves.
# Both projections emit `number<TAB>head.sha<TAB>merged_at` rows
# (merged_at, not the boolean merged, is the merged/closed
# discriminator: non-empty on a PR that merged, the empty string
# on one that closed unmerged). A DEAD query on either stage is
# NOT fatal here - the polarity contract counts the run
# (unresolved): a dead PR resolution must never read as an
# exclusion, the same one-sided rule every other stage of this
# mode inverts (there a dead query is fatal because it could hide
# the whole window; here it could only hide one exclusion, and
# the class's detection polarity is to count).
unvalidated_count=0
# shellcheck disable=SC2034  # run_updated_at is consumed positionally:
# the stage-1.5 window re-key already read each row's flip instant
# (issue #1592), so the stage-2/3 walk no longer uses the column -
# but the read must still name it or the TSV's fifth field would
# shift into run_head_sha's slot.
while IFS=$'\t' read -r run_id run_head_branch run_head_repo run_head_sha run_updated_at; do
  [ -z "$run_id" ] && continue
  jobs_count=""
  if ! jobs_count="$("$gh_bin" api \
    "repos/${REPOSITORY}/actions/runs/${run_id}/jobs?per_page=1" \
    --jq '.total_count' 2>"$gh_stderr")"; then
    echo "startup_failure_patrol.sh: merged-fork-unvalidated-count: gh api failed for repo=${REPOSITORY} run=${run_id} jobs count: $(cat "$gh_stderr")" >&2
    exit 1
  fi
  if [ -s "$gh_stderr" ]; then
    cat "$gh_stderr" >&2
  fi
  case "$jobs_count" in
    ''|*[!0-9]*)
      echo "startup_failure_patrol.sh: merged-fork-unvalidated-count: unparsable total_count for repo=${REPOSITORY} run=${run_id} jobs (got '${jobs_count}')" >&2
      exit 1
      ;;
  esac
  if [ "$jobs_count" -ne 0 ]; then
    continue
  fi
  # Zero jobs: resolve the PR and classify by head (issue #1361).
  # A run with an empty head sha (a malformed candidate row - the
  # projection guarantees the column) has no basis to exclude the
  # run, so it counts.
  if [ -z "$run_head_sha" ]; then
    unvalidated_count=$((unvalidated_count + 1))
    continue
  fi
  pull_rows=""
  resolution_failed=0
  if ! pull_rows="$("$gh_bin" api \
    "repos/${REPOSITORY}/commits/${run_head_sha}/pulls?per_page=10" \
    --jq 'map([( .number | tostring), (.head.sha // ""), (.merged_at // "")] | @tsv) | .[]' 2>"$gh_stderr")"; then
    resolution_failed=1
    # A dead commits-association query is not fatal here (the
    # recovery below retries), but its stderr must reach the log
    # before the retry's own 2>"$gh_stderr" truncates the scratch
    # file - otherwise a transiently dead first query leaves zero
    # trace, unlike every fatal stage of this mode. The verdict is
    # unchanged either way: the recovered rows decide, and the
    # polarity contract still counts an unresolved run.
    if [ -s "$gh_stderr" ]; then
      cat "$gh_stderr" >&2
    fi
  elif [ -s "$gh_stderr" ]; then
    cat "$gh_stderr" >&2
  fi
  if [ "$resolution_failed" -eq 1 ] || [ -z "$pull_rows" ]; then
    # The fork recovery (stage 2 of the resolution): the
    # commits-association endpoint answers empty for fork-PR head
    # commits, and a dead first query retries here before the
    # polarity rule counts the run.
    head_owner="$(printf '%s' "$run_head_repo" | cut -d/ -f1)"
    if [ -z "$head_owner" ]; then
      head_owner="$(printf '%s' "$REPOSITORY" | cut -d/ -f1)"
    fi
    # The head value is percent-encoded for a QUERY PARAMETER, not
    # just a path segment: `&`, `=`, `;`, `#`, `+` and `%` are all
    # legal in git ref names, and an unencoded one would split or
    # steer the query (GitHub applies last-wins to repeated keys,
    # so a branch named `foo&head=<other>:<ref>` would resolve the
    # OTHER owner/ref's PR and let a fork-PR author choose which PR
    # classifies this run - a false negative on the exact class
    # this mode counts). The %26-encoded form answers empty and
    # falls through to the unresolved verdict, the polarity the
    # contract already keeps. Both segments come from the Actions
    # API's head_repository/head_branch columns, i.e. from the PR
    # author, so neither may be trusted as pre-encoded.
    encoded_head="$(printf '%s:%s' "$head_owner" "$run_head_branch" | sed 's/%/%25/g; s/:/%3A/g; s/\//%2F/g; s/&/%26/g; s/=/%3D/g; s/;/%3B/g; s/#/%23/g; s/+/%2B/g')"
    if ! pull_rows="$("$gh_bin" api \
      "repos/${REPOSITORY}/pulls?head=${encoded_head}&state=all&per_page=10" \
      --jq 'map([( .number | tostring), (.head.sha // ""), (.merged_at // "")] | @tsv) | .[]' 2>"$gh_stderr")"; then
      pull_rows=""
      # The recovery's stderr reaches the log on its own failure
      # arm too (the shared scratch file is not reused after this
      # point, but the dead-query trace belongs in the log whatever
      # the verdict).
      if [ -s "$gh_stderr" ]; then
        cat "$gh_stderr" >&2
      fi
    elif [ -s "$gh_stderr" ]; then
      cat "$gh_stderr" >&2
    fi
  fi
  verdict=""
  if [ -z "$pull_rows" ]; then
    # Neither resolution query answered a usable row: the polarity
    # contract counts the run (a dead lookup never reads as an
    # exclusion).
    verdict="unresolved"
  else
    # Each TSV row must reach the classifier as ONE argument
    # (a row's tabs would otherwise word-split into three args,
    # the first of which - the bare PR number - reads as an
    # empty merged_at and mis-classifies as closed_unmerged), so
    # the rows are collected into an array line-by-line and
    # expanded quoted.
    pull_row_args=()
    while IFS= read -r pull_row; do
      [ -z "$pull_row" ] && continue
      pull_row_args+=("$pull_row")
    done <<EOF7
$pull_rows
EOF7
    verdict="$(classify_unvalidated_candidate "$run_head_sha" "${pull_row_args[@]}")"
  fi
  case "$verdict" in
    superseded_head|closed_unmerged)
      # The approved-mid-flight shape or a PR that never landed:
      # not this class (issue #1361's classifier).
      ;;
    *)
      unvalidated_count=$((unvalidated_count + 1))
      ;;
  esac
done <<EOF6
$candidate_rows
EOF6
# A non-zero count is the DETECTED state and still exits 0: the
# alarm branch (filing the unvalidated-merge issue, exiting 1 to
# red the caller) belongs to the caller - the same polarity
# stuck-queued-count carries for its window.
printf 'run_count=%s\n' "$unvalidated_count"
if [ "$unvalidated_count" -gt 0 ]; then
  printf 'status=detected\n'
else
  printf 'status=clean\n'
fi
