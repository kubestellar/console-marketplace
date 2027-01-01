# push-dispatch-failure-count mode - one arm of the startup-failure
# patrol, split-shaped per the #1382 per-mode split (a new mode lands
# as its own file here, one dispatch arm in
# scripts/startup_failure_patrol.sh, one name in the unknown-mode
# error string and one suite section - the lockstep sites the
# mode-registry derivation gate holds). The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The push/dispatch startup_failure observer (issue #1604's script
# half, the port of the landed homebrew-tap #1294 / PR #1295
# reference implementation, the event-keyed complement of
# event-caller-failure-count): counts runs concluded `startup_failure`
# whose event is `push` or `workflow_dispatch` in the
# PUSH_DISPATCH_WINDOW_HOURS window (default 26). The two arms
# partition the startup_failure space the patrol walks instead of
# double-counting it: list-runs covers `pull_request_target` (the
# burst class), event-caller-failure-count covers the watch table's
# NAMES whatever their event, and this mode covers the remaining
# EVENTS - so a `push` or dispatched run that never started is seen
# no matter which workflow owns it. No other detector can see this
# class: workflow-failure-issue.yml's gate reads
# `workflow_run.conclusion == 'failure'` (`startup_failure` is a
# different conclusion, and the workflow_run arm cannot observe a
# startup_failure source at all - GitHub does not start the
# downstream run, console-kb#3980), list-runs selects
# `.event == "pull_request_target"` inside its `--jq` projection (a
# push run is dropped by construction), event-caller-failure-count
# keys on the seven watch-table names (`OpenSSF Scorecard` is not a
# member), check-liveness keys on schedule:-bearing files only and
# its freshness arm reads the newest run of ANY event (a failing push
# run refreshes the freshness signal, so the arm reads verdict=fresh
# on a workflow failing every push), the stuck-queued and
# stuck-inprogress windows scope to `status=queued`/`status=in_progress`
# (a startup_failure run is `completed`), merged-fork-unvalidated-count
# reads `pull_request` runs concluded plain `failure`, and
# badge-ratchet counts failure conclusions of one retired workflow.
# The class is not hypothetical: this repository's OpenSSF Scorecard
# held **8 `push`-event `startup_failure` runs on `main`** in two
# windows (3 on 2026-06-25 from run 28192960015, opened by the
# #320 permissions reshape; 5 on 2026-07-09/10 from run 29047782407
# through 29068534607, opened by the token-permissions reshapes),
# every one verified `total_count: 0` on its jobs endpoint, filed by
# nothing and commented on by nothing - only the last two were ever
# caught, by the chance audit that filed issue #414 after the window
# had already ended - and the narrower sibling member (a
# `workflow_dispatch` of `copilot-automation.yml`, whose entry the
# watch-table widening in the same change carries) is preventive
# coverage the same mode window carries (issue #1604's second
# member; zero dispatched copilot-automation runs exist on record
# today).
# The walk is the event-caller mode's own, with the name filter
# replaced by the event filter: one paged query over
# `repos/<repo>/actions/runs?status=startup_failure&created=<since>..<until>`
# (BOTH bounds server-side, the event-caller mode's clock
# discipline), the `push`/`workflow_dispatch` event filter riding
# the `--jq` projection (the runs endpoint exposes no server-side
# event filter usable with `status=`, and a client-side select
# keeps the page-raw marker's pagination key honest: a full mixed
# page - startup_failure runs of every event - is the incident
# shape, so pagination must key on the count BEFORE the filter), a
# `# page_runs <n>` raw-count marker for pagination, and a
# cap-exhausted walk FATAL (a truncated window must never read as a
# clean one - the #1248/#1515 contract). Exit contract: 0 on a
# successful query whether the count is zero or non-zero (a
# non-zero count is the detected state; the alarm branch belongs to
# the caller), exit 1 on a failed or unparsable query, a
# non-numeric PUSH_DISPATCH_WINDOW_HOURS or PUSH_DISPATCH_MAX_PAGES,
# or a page-cap-exhausted walk, with NO count line, so a dead query
# can never read as a clean window. The workflow half landed with
# issue #1604's wiring (the scanner lane, workflows-capable): the
# patrol job's `Check for push/dispatch startup failures` step
# invokes this mode on the daily cron and binds the PUSH_DISPATCH_*
# record legs, so the mode is the wired detector the runbook
# section documents, with the by-hand invocation as the
# between-runs backstop.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/REPOSITORY, the
# PUSH_DISPATCH_DEFAULT_WINDOW_HOURS/PUSH_DISPATCH_MAX_PAGES constants
# and the push_dispatch_jq helper come from
# scripts/patrol-modes/patrol_lib.sh, sourced by the dispatcher
# before this file; a mode body cannot be linted standalone.
require REPOSITORY
# A non-numeric PUSH_DISPATCH_WINDOW_HOURS would make the window
# computation fail silently, the API would answer the broken window
# with total_count-shaped zeros, and the mode would report a clean
# window it never checked - the exact false all-clear the exit-1
# contract exists to prevent (the LOOKBACK_HOURS,
# STUCK_THRESHOLD_HOURS and EVENT_CALLER_WINDOW_HOURS guards,
# applied here the same way). '0' and octal-shaped values are
# refused with the same message: a zero-width window measures
# nothing, and bash's arithmetic reads '08' as an octal literal and
# fails, leaving since_epoch unset and the query going out with no
# lower bound.
push_dispatch_window_hours="${PUSH_DISPATCH_WINDOW_HOURS:-$PUSH_DISPATCH_DEFAULT_WINDOW_HOURS}"
case "$push_dispatch_window_hours" in
  ''|*[!0-9]*|0*)
    echo "startup_failure_patrol.sh: push-dispatch-failure-count: PUSH_DISPATCH_WINDOW_HOURS must be a positive integer (got '${push_dispatch_window_hours}')" >&2
    exit 1
    ;;
esac
# The page-walk bound (the list-runs MAX_PAGES shape). A non-numeric
# value fails loudly the same way: a broken bound must not read as a
# clean window.
push_dispatch_max_pages="${PUSH_DISPATCH_MAX_PAGES:-$PUSH_DISPATCH_MAX_PAGES_DEFAULT}"
case "$push_dispatch_max_pages" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: push-dispatch-failure-count: PUSH_DISPATCH_MAX_PAGES must be a positive integer (got '${push_dispatch_max_pages}')" >&2
    exit 1
    ;;
esac
gh_bin="${GH:-gh}"
# BOTH window bounds are stated server-side (the event-caller mode's
# discipline): an open-ended page serves the repository's NEWEST
# matching runs - this repository holds 474 startup_failure runs on
# record, all newer than the June 2026 push window, so a historical
# by-hand query would page through every newer run first and count
# zero. The upper bound is the walk's own clock, floored to the
# second, so a historical run counts exactly its window and a patrol
# run counts nothing created after its own clock. NOW is the same
# env clock every other window mode reads (the `now` line's ISO
# instant, second precision), so the mode cannot drift onto a
# different clock shape.
push_dispatch_now_epoch="$(date -u -d "$now" +%s)"
push_dispatch_since_epoch="$(( 10#$push_dispatch_window_hours * 3600 ))"
push_dispatch_since_epoch="$(( push_dispatch_now_epoch - push_dispatch_since_epoch ))"
push_dispatch_since="$(date -u -d "@${push_dispatch_since_epoch}" '+%Y-%m-%dT%H:%M:%SZ')"
push_dispatch_until="$(date -u -d "@${push_dispatch_now_epoch}" '+%Y-%m-%dT%H:%M:%SZ')"
push_dispatch_jq_program="$(push_dispatch_jq)"
push_dispatch_run_count=0
push_dispatch_page=1
push_dispatch_fetched_total=0
while [ "$push_dispatch_page" -le "$push_dispatch_max_pages" ]; do
  push_dispatch_page_json=""
  # gh's stderr goes to a scratch file, NOT into the captured page
  # (the #1538 shape every mode carries): a gh that succeeds while
  # warning must not read as an unparsable page, and a failed
  # query's diagnostic stays exact.
  push_dispatch_gh_stderr="$(mktemp)"
  if ! push_dispatch_page_json="$("$gh_bin" api \
    "repos/${REPOSITORY}/actions/runs?status=startup_failure&created=${push_dispatch_since}..${push_dispatch_until}&per_page=100&page=${push_dispatch_page}" \
    --jq "$push_dispatch_jq_program" 2>"$push_dispatch_gh_stderr")"; then
    echo "startup_failure_patrol.sh: push-dispatch-failure-count: gh api failed for repo=${REPOSITORY} page=${push_dispatch_page} window=${push_dispatch_since}..${push_dispatch_until}: $(cat "$push_dispatch_gh_stderr")" >&2
    rm -f "$push_dispatch_gh_stderr"
    exit 1
  fi
  if [ -s "$push_dispatch_gh_stderr" ]; then
    cat "$push_dispatch_gh_stderr" >&2
  fi
  rm -f "$push_dispatch_gh_stderr"
  # The projected page carries only the marker line and run ids. The
  # RAW page count (before the event filter) is the pagination key:
  # a full mixed page is the incident shape (the July 2026 push
  # window shared its window with other workflows' startup_failure
  # runs), so comparing the EVENT-FILTERED count against per_page
  # would read any such page as partial and stop early - the #1248
  # truncation the event-caller marker exists to prevent.
  push_dispatch_page_runs="$(printf '%s\n' "$push_dispatch_page_json" | sed -n 's/^# page_runs //p')"
  case "$push_dispatch_page_runs" in
    ''|*[!0-9]*)
      echo "startup_failure_patrol.sh: push-dispatch-failure-count: unparsable page_runs marker for repo=${REPOSITORY} page=${push_dispatch_page} (got '${push_dispatch_page_runs}')" >&2
      exit 1
      ;;
  esac
  push_dispatch_fetched_total=$(( push_dispatch_fetched_total + push_dispatch_page_runs ))
  # The id lines are every non-marker, non-empty line of the
  # projected page. An id that is not a number is an unparsable page
  # (stub drift or a corrupt response), never a silent undercount:
  # fail loudly with the page named.
  while IFS= read -r push_dispatch_line; do
    [ -n "$push_dispatch_line" ] || continue
    case "$push_dispatch_line" in
      '# '*)
        continue
        ;;
      *[!0-9]*)
        echo "startup_failure_patrol.sh: push-dispatch-failure-count: unparsable run id '${push_dispatch_line}' for repo=${REPOSITORY} page=${push_dispatch_page}" >&2
        exit 1
        ;;
      *)
        push_dispatch_run_count=$(( push_dispatch_run_count + 1 ))
        ;;
    esac
  done <<EOFPD
$push_dispatch_page_json
EOFPD
  # A page that came back short is the last page: the API has no
  # more matching runs. The raw page count (all startup_failure runs
  # the API returned, before the event filter) is compared against
  # 100 so a full mixed page still pages on.
  if [ "${push_dispatch_page_runs:-0}" -lt 100 ]; then
    break
  fi
  push_dispatch_page=$(( push_dispatch_page + 1 ))
done
# Cap-exhausted walk: fatal, with the numbers the contract names.
# The event-filtered count so far is deliberately NOT printed as
# run_count (the alarm contract reads run_count as a measured
# window; a capped one is a truncated measurement, and its missing
# pages could hold the very runs the class exists to count - the
# exact false clean window the #1248/#1515 contract forbids).
if [ "$push_dispatch_page" -gt "$push_dispatch_max_pages" ]; then
  echo "startup_failure_patrol.sh: push-dispatch-failure-count: page cap exhausted for repo=${REPOSITORY} window=${push_dispatch_since}..${push_dispatch_until}: fetched ${push_dispatch_max_pages} full pages (${push_dispatch_fetched_total} raw runs) without a partial page; raise PUSH_DISPATCH_MAX_PAGES (currently ${push_dispatch_max_pages} pages x 100 runs) so the mode reports the whole window - a truncated window must never read as a clean one (#1248's page-ceiling class, the homebrew-tap #905 / kubestellar-mcp #1515 contract ported)" >&2
  exit 1
fi
# A non-zero count is the DETECTED state and still exits 0 (the
# alarm branch - filing the push/dispatch tracker - belongs to the
# caller, the same polarity every count mode carries for its
# window).
printf 'run_count=%s\n' "$push_dispatch_run_count"
if [ "$push_dispatch_run_count" -eq 0 ]; then
  printf 'status=clean\n'
else
  printf 'status=detected\n'
fi
