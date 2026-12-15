# stuck-queued-count mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The stuck-run observer (issue #1308, the run-that-never-starts
# class, the port of kubestellar/homebrew-tap PR #973 and
# kubestellar-mcp PR #1552): counts this repository's workflow
# runs that are STILL `queued` older than STUCK_THRESHOLD_HOURS.
# No existing detector can see this class - the monitor and
# watcher fire on completed events, list-runs reads runs that
# CONCLUDED startup_failure, and check-liveness reads each watched
# workflow's newest run's created_at, which a zombie queued run
# UPDATES - so a run that never starts has no conclusion, no jobs
# and no events anywhere a detector reads. The threshold window
# is stated once, server-side, in the `created=*..<before>`
# parameter (the same single-source-of-truth shape list-runs
# uses), so a young run legitimately waiting in queue is excluded
# by the API, not by a client-side filter that could drift from
# the query.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
# A non-numeric STUCK_THRESHOLD_HOURS would make `date -u -d`
# fail, the API would answer the empty window with
# total_count: 0, and the mode would report a clean queue it
# never checked - the exact false all-clear the exit-1 contract
# exists to prevent (the malformed-POLICY_CUTOFF refusal, applied
# here the same way).
stuck_threshold_hours="${STUCK_THRESHOLD_HOURS:-6}"
case "$stuck_threshold_hours" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: STUCK_THRESHOLD_HOURS must be a positive integer (got '${stuck_threshold_hours}')" >&2
    exit 1
    ;;
esac
gh_bin="${GH:-gh}"
stuck_before="$(date -u -d "${stuck_threshold_hours} hours ago" '+%Y-%m-%dT%H:%M:%SZ')"
# A failed query is fatal: a dead query must never read as a
# clean queue. gh's stderr goes to a scratch file, NOT into the
# captured count, because gh can exit 0 while warning on stderr
# and merging the streams would make the captured value
# multi-line. The scratch file also keeps the failure diagnostic
# exact: it shows gh's own error text.
gh_stderr="$(mktemp)"
trap 'rm -f "$gh_stderr"' EXIT
if ! stuck_runs="$("$gh_bin" api \
  "repos/${REPOSITORY}/actions/runs?status=queued&created=*..${stuck_before}&per_page=1" \
  --jq '.total_count' 2>"$gh_stderr")"; then
  echo "startup_failure_patrol.sh: stuck-queued-count: gh api failed for repo=${REPOSITORY} status=queued window=*..${stuck_before}: $(cat "$gh_stderr")" >&2
  exit 1
fi
# gh warned but succeeded: keep the warning visible in the job log
# while the stdout contract stays one clean line.
if [ -s "$gh_stderr" ]; then
  cat "$gh_stderr" >&2
fi
# An unparsable response must not print as a count: total_count is
# a JSON number, so anything non-numeric is a corrupt or
# stub-drifted response and fails loudly rather than reading as a
# clean queue.
case "$stuck_runs" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: stuck-queued-count: unparsable total_count for repo=${REPOSITORY} status=queued (got '${stuck_runs}')" >&2
    exit 1
    ;;
esac
printf 'run_count=%s\n' "$stuck_runs"
