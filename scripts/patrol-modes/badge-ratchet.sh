# badge-ratchet mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The retired-workflow badge ratchet (issue #1334, the owner
# ruling "approve as a ratchet: record the baseline now, fail only
# on increases, warning-only for one release then enforce"). The
# retired `Unit Tests` workflow's badge is pinned to its NEWEST
# run's conclusion, so it is red exactly while the newest run
# failed; the red-run census the mode counts is the durable form
# of that state (#766's closing step never ran, and the badge has
# been red since 2026-05-30). The ruling's ratchet shape: the
# baseline is recorded in the committed constant, a count at or
# below it is the recorded state, and only an INCREASE - a new
# failing run of a retired workflow, the one event that could
# leave the badge red after a maintainer clears it - fails (the
# grace period warned; it closed 2026-12-22 with the enforcement
# flip, the #1200 shape).
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
badge_baseline="${BADGE_RATCHET_BASELINE:-$BADGE_RATCHET_BASELINE_DEFAULT}"
badge_warning_only="${BADGE_RATCHET_WARNING_ONLY:-$BADGE_RATCHET_WARNING_ONLY_DEFAULT}"
# A non-numeric baseline is the malformed-STUCK_THRESHOLD_HOURS
# refusal shape: a broken comparison must not read as an
# at-baseline pass.
case "$badge_baseline" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: badge-ratchet: BADGE_RATCHET_BASELINE must be a non-negative integer (got '${badge_baseline}')" >&2
    exit 1
    ;;
esac
gh_bin="${GH:-gh}"
# A failed query is fatal: a dead query must never read as an
# at-baseline pass (the same exit-1 contract every query mode
# carries). gh's stderr goes to a scratch file, NOT into the
# captured count, because gh can exit 0 while warning on stderr.
# per_page=1 reads the API's server-computed total_count, so a
# census larger than any client page still counts exactly (the
# #846 page-ceiling class, closed by construction - the same
# shape stuck-queued-count uses).
gh_stderr="$(mktemp)"
trap 'rm -f "$gh_stderr"' EXIT
if ! red_runs="$("$gh_bin" api \
  "repos/${REPOSITORY}/actions/workflows/${BADGE_RATCHET_WORKFLOW_FILE}/runs?status=failure&per_page=1" \
  --jq '.total_count' 2>"$gh_stderr")"; then
  echo "startup_failure_patrol.sh: badge-ratchet: gh api failed for repo=${REPOSITORY} workflow=${BADGE_RATCHET_WORKFLOW_FILE} status=failure: $(cat "$gh_stderr")" >&2
  exit 1
fi
# gh warned but succeeded: keep the warning visible in the job log
# while the stdout contract stays one clean line.
if [ -s "$gh_stderr" ]; then
  cat "$gh_stderr" >&2
fi
# An unparsable response must not print as a count: total_count is
# a JSON number, so anything non-numeric is a corrupt or
# stub-drifted response and fails loudly rather than reading as an
# at-baseline pass.
case "$red_runs" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: badge-ratchet: unparsable total_count for repo=${REPOSITORY} workflow=${BADGE_RATCHET_WORKFLOW_FILE} status=failure (got '${red_runs}')" >&2
    exit 1
    ;;
esac
printf 'red_runs=%s\n' "$red_runs"
# One batched escape for the record's legs, computed before the branch
# (issue #1588): the three branches paid 2-3 python3 forks each; the
# order is workflow/repository/warning_only, matching every branch's
# field order (level/red_runs/baseline never pass through
# json_escape, and the first two branches pin warning_only's literal).
mapfile -t esc < <(json_escape_batch "$BADGE_RATCHET_WORKFLOW_FILE" "$REPOSITORY" "$badge_warning_only")
# The ratchet decision, split from the I/O so it is assertable on
# its own: at-or-below is the recorded state (the debt the
# baseline carries), an increase is a new failing run of a
# retired workflow - the event the ruling's gate exists to catch.
if [ "$red_runs" -gt "$badge_baseline" ]; then
  if [ "$badge_warning_only" = "true" ]; then
    printf 'BADGE_RATCHET_SUMMARY: {"level":"warning","red_runs":"%s","baseline":"%s","workflow":"%s","repository":"%s","warning_only":"true"}\n' \
      "$red_runs" "$badge_baseline" "${esc[0]}" "${esc[1]}"
    echo "::warning::badge-ratchet: the retired Unit Tests workflow's red-run count increased: ${red_runs} > baseline ${badge_baseline} (a new failing run of a retired workflow; issue #1334's ratchet, warning-only for one release per the ruling). A maintainer dispatch (gh workflow run ${BADGE_RATCHET_WORKFLOW_FILE} --repo ${REPOSITORY}) records a passing run and clears the badge, then lower BADGE_RATCHET_BASELINE in the same change."
  else
    printf 'BADGE_RATCHET_SUMMARY: {"level":"error","red_runs":"%s","baseline":"%s","workflow":"%s","repository":"%s","warning_only":"false"}\n' \
      "$red_runs" "$badge_baseline" "${esc[0]}" "${esc[1]}"
    echo "startup_failure_patrol.sh: badge-ratchet: the retired Unit Tests workflow's red-run count increased: ${red_runs} > baseline ${badge_baseline} (a new failing run of a retired workflow; issue #1334's ratchet). A maintainer dispatch (gh workflow run ${BADGE_RATCHET_WORKFLOW_FILE} --repo ${REPOSITORY}) records a passing run and clears the badge, then lower BADGE_RATCHET_BASELINE in the same change." >&2
    exit 1
  fi
else
  printf 'BADGE_RATCHET_SUMMARY: {"level":"info","red_runs":"%s","baseline":"%s","workflow":"%s","repository":"%s","warning_only":"%s"}\n' \
    "$red_runs" "$badge_baseline" "${esc[0]}" "${esc[1]}" "${esc[2]}"
fi
