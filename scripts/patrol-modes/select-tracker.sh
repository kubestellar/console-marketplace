# select-tracker mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The dedup-selection leg (issue #1245): the search-then-reduce
# block the four alerting workflow sites each pasted inline (this
# workflow's burst + liveness jobs, workflow-failure-issue.yml's
# open-issue + close-on-recovery jobs), extracted once so the
# copies cannot drift again - they already did, between the two
# commits of the same PR (#1244): the patrol variants' warning
# cited the runbook on tracker flaps, the monitor variants' did
# not. The tap's #577/#912 lineage proved this exact shape
# (centralize the dedup into one tested script mode; a later
# one-mode hardening becomes a one-line change instead of a
# four-site hunt).
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
require SEARCH_TITLE
gh_bin="${GH:-gh}"
label="${LABEL:-workflow-failure}"
# The reduce-to-one contract (#1243, the 2026-12-08 #1192/#1238
# flap lesson): the selection is ONE number (the lowest, i.e. the
# oldest open tracker), because a same-titled pair reaching a
# comment/close step breaks its single-issue assumption. A
# multi-match is an observable state, not a dedup error, so the
# jq emits a [number, warning] pair and the warning lands in the
# run log (stderr) naming every match and pointing at the runbook
# section on tracker flaps. 2>&1 inside the command substitution
# captures a failed query's error text; a failure is fatal (exit
# 1) - a dead dedup must never read as no-open-issue.
if ! matches="$("$gh_bin" issue list \
  --repo "$REPOSITORY" \
  --state open \
  --label "$label" \
  --search "in:title \"${SEARCH_TITLE}\"" \
  --json number,title \
  --jq '[.[] | select(.title == env.SEARCH_TITLE) | .number] | if length > 1 then [ (sort | .[0]), ("::warning::title dedup matched " + (length | tostring) + " open issues (" + (sort | map(tostring) | join(", ")) + "); acting on the oldest only - see runbooks/scheduled-scan-alert-gap/README.md on tracker flaps") ] elif length == 1 then [ .[0] ] else [] end' 2>&1)"; then
  echo "startup_failure_patrol.sh: select-tracker: gh issue list failed for repo=${REPOSITORY} title=\"${SEARCH_TITLE}\": ${matches}" >&2
  exit 1
fi
# Split the [number, warning] pair: the warning goes to stderr
# (the run log), only the number to stdout, so the caller's
# single-number assumption cannot be broken by output mixing.
existing="$(printf '%s\n' "$matches" | jq -r 'if type == "array" then (if length == 2 then .[1], (.[0] | tostring) elif length == 1 then (.[0] | tostring) else empty end) else . end' || true)"
if grep -q '^::warning::' <<< "$existing"; then
  printf '%s\n' "$existing" | sed -n 's/^::warning:://p' >&2
  existing="$(printf '%s\n' "$existing" | grep -v '^::warning::')"
fi
if [ -n "$existing" ]; then
  printf '%s\n' "$existing"
fi
