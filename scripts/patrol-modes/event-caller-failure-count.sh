# event-caller-failure-count mode - one arm of the startup-failure patrol,
# split from the monolith's `case "$mode"` dispatch shape by the #1382
# per-mode split (a new mode lands as its own file here, one dispatch arm
# in scripts/startup_failure_patrol.sh, one name in the unknown-mode
# error string and one suite section - the lockstep sites the
# mode-registry derivation gate holds). The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The event-triggered reusable-caller observer (the fold on #1426, the
# console-kb #4311 / kubestellar/console #26039 /
# kubestellar/kubestellar-mcp #1712 sibling class, this repository's
# instance): counts the window's `startup_failure` runs whose workflow
# name is in EVENT_CALLER_WATCH_TABLE (patrol_lib.sh) - the eight
# workflows (add-help-wanted, ai-fix, assignment-helper,
# copilot-automation, copilot-dco,
# feedback, greetings, label-helper) that fire on `issues`,
# `issue_comment`, `pull_request` and/or `workflow_dispatch` events
# and delegate their
# entire job bodies to kubestellar/infra reusables at pinned SHA
# 220beeeb, so no startup-failure detector this repository runs could
# see them fail at startup, four layers deep: the patrol's burst
# projection queries `status=startup_failure` with no `event=`
# server-side filter and selects `.event == "pull_request_target"`
# inside its --jq projection (an event filter - the API serves the
# `issues`, `issue_comment` and `pull_request` runs and the projection
# drops them), the scheduled-workflow
# liveness table keys on `schedule:`-bearing files only (an
# event-triggered workflow has no cadence to be late against), the
# stuck-queued detector counts runs still `queued` (a startup_failure
# run has CONCLUDED, so it is outside that window too), and a
# `workflow_run`-triggered arm can never observe a startup_failure
# source run at all (GitHub never dispatches the downstream run - the
# console-kb #3980 evidence that forced the patrol shape). The class
# has a confirmed real-world instance in this repository: greetings'
# June 30/July 1 window - five `issues`-triggered Greetings runs
# (28463194874, 28470417829, 28470499435, 28476070115, 28550492523)
# sat in continuous `startup_failure` for 28.6 hours before a chance
# agent audit found them (issue #355, filed at the exact minute of the
# LAST failure); greetings' `pull_request_target`-event failures in
# that window were the burst class the patrol exists for, and its
# `issues`-event failures fell between all of the detectors until
# this table grew the dual-trigger correction (the mcp #1715 class
# boundary: a workflow carrying pull_request_target AND a class
# trigger is burst-covered for its pull_request_target runs only -
# which is why greetings and ai-fix are in the table; the gap that
# produced the class's own recorded incident was exactly this
# exclusion). The five pure event callers held zero startup_failure
# runs ever at the fold's landing (verified 2026-12-17), which is
# when the detector should land, before the first instance on those
# files - the same reasoning the stuck-queued detector (#1308) and
# the liveness job (#1169) used.
# One repository-wide runs query over the window with the watch
# table's name filter riding in the --jq projection (the same split
# the burst class uses; `?workflow_id=` would need one call per
# watched workflow), BOTH window ends bounded server-side
# (`created=<since>..<until>` - an open-ended `created=<since>..*`
# page serves the repository's NEWEST matching runs, which with 560
# startup_failure runs on record would serve December pull_request_
# target runs on page 1 of a June-window by-hand query and count zero
# watched names, the exact false clean the mode exists to prevent).
# The page walk is the list-runs shape: per_page=100, a partial page
# ends the walk, and a cap-exhausted walk is FATAL (the #1248/#1515
# polarity: a truncated window must never read as a clean one) when
# the API's own total_count for the same window query exceeds the
# fetched total. Prints one `run_count=<N>` line plus one
# `status=clean|detected` line; a non-zero count is the DETECTED
# state and still exits 0 (the alarm branch belongs to the caller),
# and exit 1 on a failed or unparsable query, a malformed
# EVENT_CALLER_WINDOW_HOURS or EVENT_CALLER_MAX_PAGES, or a
# page-cap-exhausted walk, so a dead query can never read as a clean
# window.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY, the
# EVENT_CALLER_WATCH_TABLE/EVENT_CALLER_WATCH_NAMES_JQ constants and
# the helper functions come from scripts/patrol-modes/patrol_lib.sh,
# sourced by the dispatcher before this file; a mode body cannot be
# linted standalone.
require REPOSITORY
# A non-numeric EVENT_CALLER_WINDOW_HOURS would make `date -u -d`
# fail, the API would answer the broken window with total_count: 0,
# and the mode would report a clean window it never checked - the
# exact false all-clear the exit-1 contract exists to prevent (the
# malformed-STUCK_THRESHOLD_HOURS / malformed-UNVALIDATED_WINDOW_HOURS
# refusal, applied here the same way).
event_caller_window_hours="${EVENT_CALLER_WINDOW_HOURS:-26}"
case "$event_caller_window_hours" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: event-caller-failure-count: EVENT_CALLER_WINDOW_HOURS must be a positive integer (got '${event_caller_window_hours}')" >&2
    exit 1
    ;;
esac
# The page-walk bound (the list-runs MAX_PAGES shape). A non-numeric
# value fails loudly the same way: a broken bound must not read as a
# clean window.
event_caller_max_pages="${EVENT_CALLER_MAX_PAGES:-10}"
case "$event_caller_max_pages" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: event-caller-failure-count: EVENT_CALLER_MAX_PAGES must be a positive integer (got '${event_caller_max_pages}')" >&2
    exit 1
    ;;
esac
gh_bin="${GH:-gh}"
# Both window ends come from one clock (`date -u`): the lower bound
# is EVENT_CALLER_WINDOW_HOURS ago and the upper bound is now, so a
# runner clock skewed ahead of the API's created timestamps cannot
# leave a sliver the server-side window cuts off at <until> (an
# open-ended `..*` page serves the repository's newest matching
# runs, the exact false clean the bounded window exists to prevent).
event_caller_since="$(date -u -d "${event_caller_window_hours} hours ago" '+%Y-%m-%dT%H:%M:%SZ')"
event_caller_until="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
# The page walk is the list-runs shape: per_page=100, a partial page
# is the last, EVENT_CALLER_MAX_PAGES bounds the loop, and a
# cap-exhausted walk is FATAL (the #1248/#1515 polarity: a truncated
# window must never read as a clean one) when the API's own
# total_count for the same window query exceeds the fetched total.
# The projection counts each page's watched-name runs client-side
# (the API exposes no server-side name filter), so the count is the
# SUM of the walked pages. No quotes around the command
# substitution, and 2>&1 inside it so a failed query's error text is
# captured in the output (the list-runs capture shape); a failure is
# fatal (a dead query must never read as a clean window). gh's
# stderr warnings merge into the same capture, so the marker reads
# below take only their own lines.
event_caller_count=0
event_caller_page=1
event_caller_window_total=""
event_caller_fetched_total=0
while [ "$event_caller_page" -le "$event_caller_max_pages" ]; do
  # The projection emits the page's bookkeeping before the count
  # line: `# window_total <n>` (the server-computed total_count,
  # when the response carries it) and `# page_runs <n>` (this
  # page's RAW in-window run count, so the stop condition compares
  # like with like - a full page of non-watched startup_failure
  # runs must still page on, exactly like list-runs' mixed-event
  # pages), then the page's watched-name count.
  if ! event_caller_page_out="$("$gh_bin" api \
    "repos/${REPOSITORY}/actions/runs?status=startup_failure&created=${event_caller_since}..${event_caller_until}&per_page=100&page=${event_caller_page}" \
    --jq "(if .total_count then \"# window_total \" + (.total_count | tostring) else empty end),
          (.workflow_runs | (length | \"# page_runs \" + tostring),
            ([.[] | select(.name as \$n | ${EVENT_CALLER_WATCH_NAMES_JQ} | index(\$n))] | length | tostring))" 2>&1)"; then
    echo "startup_failure_patrol.sh: event-caller-failure-count: gh api failed for repo=${REPOSITORY} status=startup_failure window=${event_caller_since}..${event_caller_until} page=${event_caller_page}: ${event_caller_page_out}" >&2
    exit 1
  fi
  event_caller_page_total="$(printf '%s\n' "$event_caller_page_out" | sed -n 's/^# window_total //p' | tail -1)"
  # Once captured, never unset: a later page that omits the total
  # (a stub, or an API variant) must not lose the first page's
  # value - the comparison below reads one stable number (the
  # list-runs idempotence rule).
  if [ -n "$event_caller_page_total" ]; then
    event_caller_window_total="$event_caller_page_total"
  fi
  event_caller_page_runs="$(printf '%s\n' "$event_caller_page_out" | sed -n 's/^# page_runs //p' | tail -1)"
  event_caller_page_count="$(printf '%s\n' "$event_caller_page_out" | sed -n '/^# /d; /^[0-9][0-9]*$/p' | tail -1)"
  # An unparsable page must not silently truncate the window: fail
  # loudly instead (the same polarity the merged-fork mode's
  # unparsable-id guard carries).
  case "$event_caller_page_runs" in
    ''|*[!0-9]*)
      echo "startup_failure_patrol.sh: event-caller-failure-count: unparsable page_runs marker for repo=${REPOSITORY} status=startup_failure (got '${event_caller_page_runs}')" >&2
      exit 1
      ;;
  esac
  case "$event_caller_page_count" in
    ''|*[!0-9]*)
      echo "startup_failure_patrol.sh: event-caller-failure-count: unparsable watched-name count for repo=${REPOSITORY} status=startup_failure (got '${event_caller_page_count}')" >&2
      exit 1
      ;;
  esac
  event_caller_count=$((event_caller_count + event_caller_page_count))
  event_caller_fetched_total=$((event_caller_fetched_total + event_caller_page_runs))
  # A short page is the listing's end; a full page pages on (the
  # RAW page count, not the watched-name count, is compared so a
  # full page of non-watched startup_failure runs still pages).
  if [ "$event_caller_page_runs" -lt 100 ]; then
    break
  fi
  event_caller_page=$((event_caller_page + 1))
done
# The cap check (the #1248/#1515 contract, the list-runs port): a
# walk that consumed every allowed page without a partial one may
# have left runs behind, and the API's total_count is the exact
# in-window total, so when it exceeds the fetched total the mode
# fails loudly with both numbers instead of reporting a truncated
# window as clean. A response with no total_count cannot be
# verified either way: the walk is reported unverified rather than
# assumed complete, so no silent path remains.
if [ "$event_caller_page" -gt "$event_caller_max_pages" ]; then
  # A non-numeric total_count marker (corrupt response, stub drift)
  # must not crash the comparison: treat it as absent so the
  # unverified-capped branch below reports it rather than a bash
  # arithmetic error mid-diagnostic (the list-runs rule).
  case "$event_caller_window_total" in
    ''|*[!0-9]*) event_caller_window_total="" ;;
  esac
  if [ -n "$event_caller_window_total" ] && [ "$event_caller_window_total" -gt "$event_caller_fetched_total" ]; then
    echo "startup_failure_patrol.sh: event-caller-failure-count: page cap truncated the window for repo=${REPOSITORY}: the API reports ${event_caller_window_total} startup_failure runs in ${event_caller_since}..${event_caller_until} but the ${event_caller_max_pages}-page walk fetched only ${event_caller_fetched_total}; raise EVENT_CALLER_MAX_PAGES so the mode counts the whole window - a truncated window must never read as a clean one (#1248, the homebrew-tap #905 / kubestellar-mcp #1515 contract ported)" >&2
    exit 1
  fi
  if [ -z "$event_caller_window_total" ]; then
    echo "startup_failure_patrol.sh: event-caller-failure-count: page cap reached for repo=${REPOSITORY} and the API response carried no total_count to verify the window against: fetched ${event_caller_fetched_total} runs in ${event_caller_max_pages} full pages; raise EVENT_CALLER_MAX_PAGES or verify the window total by hand - a capped walk must not report a truncated window as complete (#1248, the homebrew-tap #905 / kubestellar-mcp #1515 contract ported)" >&2
    exit 1
  fi
fi
# A non-zero count is the DETECTED state and still exits 0 (the
# alarm branch - filing the event-caller tracker - belongs to the
# caller, the same polarity every count mode carries for its
# window).
printf 'run_count=%s\n' "$event_caller_count"
if [ "$event_caller_count" -eq 0 ]; then
  printf 'status=clean\n'
else
  printf 'status=detected\n'
fi
