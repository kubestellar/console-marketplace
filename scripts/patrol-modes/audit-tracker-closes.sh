# audit-tracker-closes mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The post-hoc observer of the tracker's close contract (the
# console-kb spec 9 port): a closed burst-tracking issue is
# compliant only when its comment timeline carries the
# clean-window all-clear. The listing is walked to its end with a
# loud page cap (the #1248 polarity rule: a truncated read must
# never read as a complete, clean audit), and a per-tracker
# comment page that comes back full is refused the same way
# (console-kb #4118/#4119: a possibly-truncated timeline is never
# judged). Historical violations are reported and exit 0 -
# recorded facts, not gate regressions; only a failed query (or a
# possibly-truncated read) exits 1.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
gh_bin="${GH:-gh}"
LISTING_PAGE_SIZE=100
LISTING_PAGE_CAP=50
# Per-tracker comment read page size (console-kb #4118's contract,
# applied to this port): a page that comes back exactly full can
# hold more comments past page 1, and the all-clear the
# classification keys on can be among them, so a possibly
# truncated timeline is never judged - it fails loudly below
# instead, the same truncation-polarity rule the listing walk's
# cap carries. Measured 2026-12-08 on this repository's closed
# tracker chain: 13/6/17 comments, far below the page size.
COMMENTS_PAGE_SIZE=100
trackers_found=0
violations=0
page=1
audit_records=""
while [ "$page" -le "$LISTING_PAGE_CAP" ]; do
  # Server-side projection (#1248's shape applied to the audit's
  # own read): the raw closed-issue listing page is over 1 MiB for
  # 100 items, so only the fields the audit consumes cross the
  # pipe. closed_by.type is the evidence-class discriminator below
  # (the #1262 finding): the burst can end with the tracker ALREADY
  # closed by a human's root-cause fix (owner policy 28093 closed
  # #1238 at 15:40:07Z on 2026-12-09, 16 hours before the first
  # clean patrol window could possibly report), and such a close
  # has no all-clear comment to find - the all-clear the workflow
  # renders only after the close. 2>&1 inside the substitution
  # captures the error text; a failed query is fatal so a dead
  # query can never read as a clean audit.
  if ! page_json="$("$gh_bin" api \
    "repos/${REPOSITORY}/issues?state=closed&per_page=${LISTING_PAGE_SIZE}&page=${page}" \
    --jq 'map({number, title, closed_at, state, closer: (.closed_by.type // "unknown")})' 2>&1)"; then
    echo "startup_failure_patrol.sh: audit-tracker-closes: gh api failed for repo=${REPOSITORY} page=${page}: ${page_json}" >&2
    exit 1
  fi
  # Select this page's closed burst trackers by the exact title
  # (the same dedup key select-tracker searches for). A failed
  # parse of the projected JSON is fatal for the same reason as a
  # failed query.
  # The listing query already filters state=closed, so the
  # projection needs only the fields the classification reads;
  # carrying .state through here made shellcheck flag the read
  # variable as unused (SC2034, the standalone-scripts lint that
  # landed with the shellcheck gate proposal on this class).
  page_trackers="$(printf '%s\n' "$page_json" | jq -r --arg title "$BURST_TRACKER_TITLE" \
    '.[] | select(.title == $title) | [.number, (.closed_at // ""), (.closer // "unknown")] | @tsv' 2>&1)" || {
    echo "startup_failure_patrol.sh: audit-tracker-closes: listing parse failed for page=${page}: ${page_trackers}" >&2
    exit 1
  }
  while IFS="$(printf '\t')" read -r tracker_number closed_at tracker_closer; do
    [ -n "$tracker_number" ] || continue
    trackers_found=$((trackers_found + 1))
    # The tracker's comment timeline, projected to body+created_at
    # (the two fields the classification reads).
    if ! comments_json="$("$gh_bin" api \
      "repos/${REPOSITORY}/issues/${tracker_number}/comments?per_page=${COMMENTS_PAGE_SIZE}" \
      --jq 'map({body, created_at})' 2>&1)"; then
      echo "startup_failure_patrol.sh: audit-tracker-closes: gh api failed for issue=${tracker_number}: ${comments_json}" >&2
      exit 1
    fi
    # The full-page refusal the console-kb source landed as #4119
    # over its #4118 finding: a comment page that returns exactly
    # COMMENTS_PAGE_SIZE items may hold the all-clear past page 1,
    # so the audit refuses to judge it rather than reporting a
    # compliant close as a VIOLATION (or vice versa) on a read it
    # cannot see the end of. A short page audits as below.
    comments_count="$(printf '%s\n' "$comments_json" | jq 'length' 2>&1)" || {
      echo "startup_failure_patrol.sh: audit-tracker-closes: comments count parse failed for issue=${tracker_number}: ${comments_count}" >&2
      exit 1
    }
    if [ "$comments_count" -ge "$COMMENTS_PAGE_SIZE" ]; then
      echo "startup_failure_patrol.sh: audit-tracker-closes: comment timeline for #${tracker_number} possibly truncated: the page returned exactly ${COMMENTS_PAGE_SIZE} comments, so the timeline may hold more past page 1 and the all-clear can be among them; walk the timeline by hand (or raise COMMENTS_PAGE_SIZE) before judging this close (#4118's contract, the console-kb #4119 shape)" >&2
      exit 1
    fi
    # Classification, two evidence classes. The all-clear class
    # (bot-closed trackers): only a comment whose body STARTS with
    # the clean-window heading (after leading whitespace) counts
    # as the all-clear - prose describing the close condition, the
    # shape every collateral close's reopen comment took, does
    # not. The all-clear is not time-ordered against the close:
    # the contract is "closed WITH that comment as the evidence",
    # so an all-clear present on the timeline is the evidence
    # regardless of which second each event landed in. Leading
    # whitespace is trimmed with the same regex console-kb's
    # replace(/^\\s+/) trim uses, so a re-pasted all-clear body
    # still counts without letting other prefixes through.
    # The human-close class (#1262): a tracker closed by a User
    # needs no all-clear - the patrol deliberately never closes
    # the tracker itself ("ending an incident stays a human act"),
    # so a human close IS the contract's evidence, the same trust
    # the all-clear grants the bot close. Without this arm the
    # audit flagged #1238's owner-close (the repo's first
    # root-cause-fix close, verified by run 48338932490) as a
    # VIOLATION forever: the all-clear it waited for can only
    # arrive on the first clean patrol window AFTER the close,
    # which the closed tracker's select-tracker search (open
    # issues only) then can no longer find. Bot closes keep the
    # all-clear requirement unchanged: every collateral close in
    # the #1171/#1185/#1192 chain was a bot close, and that is
    # the class the audit exists to catch.
    if [ "$tracker_closer" = "User" ]; then
      audit_records="${audit_records}burst-tracker close audit: #${tracker_number} closed ${closed_at}: OK - closed by a human (the patrol never closes the tracker itself, so a human close is its own evidence; the all-clear requirement applies to bot closes)
"
    elif ! compliant="$(printf '%s\n' "$comments_json" | jq -r --arg heading "$CLEAN_WINDOW_HEADING" \
      '[.[] | select(((.body // "") | sub("^\\s+"; "") | startswith($heading)))] | if any then "true" else "false" end' 2>&1)"; then
      echo "startup_failure_patrol.sh: audit-tracker-closes: comments parse failed for issue=${tracker_number}: ${compliant}" >&2
      exit 1
    elif [ "$compliant" = "true" ]; then
      audit_records="${audit_records}burst-tracker close audit: #${tracker_number} closed ${closed_at}: OK - clean-window all-clear present on the timeline
"
    else
      violations=$((violations + 1))
      audit_records="${audit_records}burst-tracker close audit: #${tracker_number} closed ${closed_at}: VIOLATION - closed by ${tracker_closer} with no clean-window all-clear comment on its timeline (the patrol's clean-window-body mode is the only evidence a bot close can offer; a human close needs none)
"
    fi
  done <<EOF5
$page_trackers
EOF5
  # A short page is the listing's end; a full page at the cap is a
  # truncated read and must fail loudly, never audit as clean.
  # An unparsable page count is fatal for the same reason as a
  # failed query: reading it as a short page would audit a
  # truncated listing as complete.
  if ! page_count="$(printf '%s\n' "$page_json" | jq 'length' 2>&1)"; then
    echo "startup_failure_patrol.sh: audit-tracker-closes: page count parse failed for page=${page}: ${page_count}" >&2
    exit 1
  fi
  if [ "$page_count" -lt "$LISTING_PAGE_SIZE" ]; then
    break
  fi
  if [ "$page" -ge "$LISTING_PAGE_CAP" ]; then
    echo "startup_failure_patrol.sh: audit-tracker-closes: closed-issue listing for ${REPOSITORY} still full at page ${page} (> $(( (LISTING_PAGE_CAP - 1) * LISTING_PAGE_SIZE )) items); refusing to audit a truncated read" >&2
    exit 1
  fi
  page=$((page + 1))
done
if [ "$trackers_found" -eq 0 ]; then
  printf 'burst-tracker close audit: no closed %s issues found\n' "$BURST_TRACKER_TITLE"
fi
printf '%s' "$audit_records"
# The breach leg (issue #1365, the #1334 badge-ratchet shape): the
# two standing violations are settled war debt - finally-closed
# bot closes whose all-clear can never arrive - so a bare count
# cannot distinguish the recorded debt from a NEW collateral
# close, the one event the mode exists to catch. The committed
# baseline carries the settled census; the breach is the excess
# over it. The verdict lines above are unchanged (every close
# stays a recorded fact); only the summary record and the table
# learn the baseline/breach split. An unparsable baseline is the
# malformed-BADGE_RATCHET_BASELINE refusal shape: a broken
# comparison must not read as an at-baseline pass.
audit_baseline="${AUDIT_BASELINE_VIOLATIONS:-$AUDIT_BASELINE_VIOLATIONS_DEFAULT}"
case "$audit_baseline" in
  ''|*[!0-9]*)
    echo "startup_failure_patrol.sh: audit-tracker-closes: AUDIT_BASELINE_VIOLATIONS must be a non-negative integer (got '${audit_baseline}')" >&2
    exit 1
    ;;
esac
if [ "$violations" -gt "$audit_baseline" ]; then
  audit_breach=$((violations - audit_baseline))
else
  audit_breach=0
fi
if [ "$violations" -gt 0 ]; then
  audit_status='violations'
else
  audit_status='pass'
fi
# A fresh breach is the detected state, not a job failure (the
# audit's exit-0-on-violations contract, the tap's #897 ruling
# kept by this port), but it carries the error level so the one
# structured line every patrol run leaves can never read the war
# debt and a new collateral close as the same signal.
if [ "$audit_breach" -gt 0 ]; then
  audit_level='error'
elif [ "$violations" -gt 0 ]; then
  audit_level='warn'
else
  audit_level='info'
fi
printf 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"%s","status":"%s","trackers":%s,"violations":%s,"baseline":%s,"breach":%s}\n' \
  "$audit_level" "$audit_status" "$trackers_found" "$violations" "$audit_baseline" "$audit_breach"
audit_table="## Burst Tracker Close Audit

| Metric | Value |
|--------|-------|
| Status | ${audit_status} |
| Closed trackers audited | ${trackers_found} |
| Contract violations | ${violations} |
| Settled-violation baseline | ${audit_baseline} |
| New violations (breach) | ${audit_breach} |"
write_step_summary "$audit_table"
