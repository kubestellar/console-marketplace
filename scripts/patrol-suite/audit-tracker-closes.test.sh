# audit-tracker-closes section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- audit-tracker-closes (the #1238 folded finding, console-kb spec 9 port) ---
# The post-hoc observer of the tracker's close contract: a closed
# burst-tracking issue is compliant only when its comment timeline
# carries the clean-window all-clear heading (the exact string
# clean-window-body renders; the cross-mode pin below is how the two
# modes cannot drift). Historical violations exit 0 - recorded facts,
# not gate regressions; only a failed query exits 1.

# make_stub_gh_audit <dir> <listing_json_pages...>
# Writes a fake gh that answers ONLY `gh api` calls, serving the
# closed-issue listing pages in order (one JSON line per page; the
# stub advances its cursor per call, so a multi-page walk works) and
# recording every argv to $dir/gh.argv.<n> so the query shape is
# assertable. Anything but `gh api` is an error, same contract as
# make_stub_gh. The shape follows make_issue_url_gh below (a script
# assembled with a quoted heredoc plus one substituted variable)
# rather than nested printf quoting.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
make_stub_gh_audit() {
  local dir="$1"; shift
  mkdir -p "$dir"
  {
    printf '#!/usr/bin/env bash\n'
    printf "dir='%s'\n" "$dir"
    cat <<'STUBAUDIT'
n=$(ls "$dir" 2>/dev/null | grep -c '^gh\.argv\.' || true)
n=$((n + 1))
printf '%s\n' "$*" > "$dir/gh.argv.$n"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
cur="$(cat "$dir/cursor" 2>/dev/null || echo 0)"
cur=$((cur + 1))
printf '%s' "$cur" > "$dir/cursor"
sed -n "${cur}p" "$dir/pages.txt"
exit 0
STUBAUDIT
  } > "$dir/gh"
  chmod +x "$dir/gh"
  printf '%s\n' "$@" > "$dir/pages.txt"
}

# The classification fixtures mirror this repository's own 2026-12-08
# instances (the #1238 chain's collateral closes): a keyword-closed
# tracker with patrol tables and reopen prose but no all-clear, and a
# compliant close whose timeline carries the patrol's rendered heading.
# The all-clear body the clean-window-body mode renders; only the
# heading line is load-bearing for the classification, so the fixture
# carries the heading plus one prose line in the same shape.
AUDIT_ALL_CLEAR_HEADING_LINE="## Clean window: pull_request_target startup_failure burst"
audit_no_allclear_comments='[{"body":"## pull_request_target startup_failure burst\n\n(the patrol run table)","created_at":"2026-12-08T08:22:27Z"},{"body":"Reopened: the close at 09:04:17Z was a closing-keyword artifact; the close condition is unmet.","created_at":"2026-12-08T09:23:17Z"}]'
audit_allclear_comments="[{\"body\":\"patrol burst table\",\"created_at\":\"2026-12-10T08:20:00Z\"},{\"body\":\"$AUDIT_ALL_CLEAR_HEADING_LINE\",\"created_at\":\"2026-12-11T08:24:00Z\"}]"

# One listing page carrying four closed issues: a keyword-closed burst
# tracker (bot close, violation), a compliant-closed burst tracker
# (bot close, OK via all-clear), a human-closed burst tracker (OK via
# the closer's own authority, #1262), and a closed issue with a
# different title (not selected). The page is short (4 < 100), so the
# walk stops after page 1. The closer field mirrors the extended
# listing projection: closed_by.type is the evidence-class
# discriminator the #1262 fix keys on.
audit_dir="$work_dir/audit"
make_stub_gh_audit "$audit_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T13:07:16Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1140,\"title\":\"docs: some count record\",\"closed_at\":\"2026-12-06T12:00:00Z\",\"state\":\"closed\",\"closer\":\"User\"},{\"number\":1233,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T16:51:18Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"User\"}]" \
  "$audit_no_allclear_comments" \
  "$audit_allclear_comments" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes exit 0 with historical violations" 0 "$code"
assert_contains "audit-tracker-closes violation line" "burst-tracker close audit: #1171 closed 2026-12-08T13:07:16Z: VIOLATION" "$output"
assert_contains "audit-tracker-closes violation reason" "no clean-window all-clear comment on its timeline" "$output"
assert_contains "audit-tracker-closes ok line" "burst-tracker close audit: #1233 closed 2026-12-08T16:51:18Z: OK - clean-window all-clear present on the timeline" "$output"
assert_contains "audit-tracker-closes human-close ok line" "burst-tracker close audit: #1238 closed 2026-12-09T15:40:07Z: OK - closed by a human" "$output"
assert_not_contains "audit-tracker-closes human-close not a violation" "#1238 closed 2026-12-09T15:40:07Z: VIOLATION" "$output"
assert_not_contains "audit-tracker-closes skips other titles" "#1140" "$output"
assert_contains "audit-tracker-closes summary record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"warn","status":"violations","trackers":3,"violations":1,"baseline":2,"breach":0}' "$output"
# The argv shape: the listing query carries state, page size and page.
audit_argv="$(cat "$audit_dir/gh.argv.1")"
assert_contains "audit-tracker-closes listing argv" "repos/kubestellar/console-marketplace/issues?state=closed&per_page=100&page=1" "$audit_argv"
assert_contains "audit-tracker-closes listing projection" "map({number, title, closed_at, state, closer: (.closed_by.type // \"unknown\")})" "$audit_argv"
audit_argv2="$(cat "$audit_dir/gh.argv.2")"
assert_contains "audit-tracker-closes comments argv" "repos/kubestellar/console-marketplace/issues/1171/comments?per_page=100" "$audit_argv2"
assert_contains "audit-tracker-closes comments projection" "map({body, created_at})" "$audit_argv2"

# A clean audit (no closed tracker carries the title) prints the
# no-trackers line and the pass record.
audit_clean_dir="$work_dir/audit_clean"
make_stub_gh_audit "$audit_clean_dir" \
  "[{\"number\":1140,\"title\":\"docs: some count record\",\"closed_at\":\"2026-12-06T12:00:00Z\",\"state\":\"closed\"}]"
output=$(GH="$audit_clean_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes clean exit" 0 "$code"
assert_contains "audit-tracker-closes no trackers line" "no closed Workflow failure: pull_request_target startup_failure burst issues found" "$output"
assert_contains "audit-tracker-closes clean record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"info","status":"pass","trackers":0,"violations":0,"baseline":2,"breach":0}' "$output"

# Prose describing the close condition does not count as the all-clear
# (every collateral close's reopen comment described it); only the
# heading the clean-window-body mode renders does.
audit_prose_dir="$work_dir/audit_prose"
make_stub_gh_audit "$audit_prose_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T13:07:16Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  '[{"body":"Reopened: the close condition is unmet. What closes it: the burst clears AND a patrol window reports a clean pass.","created_at":"2026-12-08T09:23:17Z"}]'
output=$(GH="$audit_prose_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes prose exit" 0 "$code"
assert_contains "audit-tracker-closes prose is a violation" "#1171 closed 2026-12-08T13:07:16Z: VIOLATION" "$output"

# An all-clear heading after leading whitespace still counts.
audit_ws_dir="$work_dir/audit_ws"
make_stub_gh_audit "$audit_ws_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T09:00:00Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "[{\"body\":\"\\n  $AUDIT_ALL_CLEAR_HEADING_LINE\",\"created_at\":\"2026-12-09T08:24:00Z\"}]"
output=$(GH="$audit_ws_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes leading-ws exit" 0 "$code"
assert_contains "audit-tracker-closes leading-ws all-clear counts" "#1171 closed 2026-12-09T09:00:00Z: OK" "$output"

# A heading embedded mid-comment does not count.
audit_mid_dir="$work_dir/audit_mid"
make_stub_gh_audit "$audit_mid_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T09:00:00Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "[{\"body\":\"context before\\n$AUDIT_ALL_CLEAR_HEADING_LINE\",\"created_at\":\"2026-12-09T08:24:00Z\"}]"
output=$(GH="$audit_mid_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes mid-comment exit" 0 "$code"
assert_contains "audit-tracker-closes mid-comment is a violation" "#1171 closed 2026-12-09T09:00:00Z: VIOLATION" "$output"

# The step-summary table lands in $GITHUB_STEP_SUMMARY when set.
audit_sum_dir="$work_dir/audit_sum"
make_stub_gh_audit "$audit_sum_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T13:07:16Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments"
audit_summary_file="$audit_sum_dir/step-summary.md"
output=$(GH="$audit_sum_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  GITHUB_STEP_SUMMARY="$audit_summary_file" "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes step-summary exit" 0 "$code"
assert_contains "audit-tracker-closes table written to step summary" "## Burst Tracker Close Audit" "$(cat "$audit_summary_file")"
assert_contains "audit-tracker-closes table violations row" "| Contract violations | 1 |" "$(cat "$audit_summary_file")"
assert_not_contains "audit-tracker-closes table not on stdout" "## Burst Tracker Close Audit" "$output"

# A failed listing query is fatal (exit 1): a dead query must never
# read as a clean audit. The stub fails the very first gh api call,
# which is the closed-issue listing query.
audit_dead_dir="$work_dir/audit_dead"
mkdir -p "$audit_dead_dir"
cat > "$audit_dead_dir/gh" <<'FAILSTUB'
#!/usr/bin/env bash
echo "gh: HTTP 403" >&2
exit 1
FAILSTUB
chmod +x "$audit_dead_dir/gh"
output=$(GH="$audit_dead_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes failed-query exit" 1 "$code"
assert_contains "audit-tracker-closes failed-query diagnostic" "gh api failed for repo=kubestellar/console-marketplace" "$output"

# A comment page that comes back exactly full (100 items) is refused:
# the all-clear the classification keys on can sit past page 1, so a
# possibly-truncated timeline is never judged (the console-kb #4118
# finding, fixed there as #4119; this port carries the same refusal).
# Without the guard this fixture would audit as a VIOLATION on a read
# that cannot see the all-clear a page 2 might carry - red-first for
# the refusal's diagnostic, not the verdict.
audit_fullpage_dir="$work_dir/audit_fullpage"
audit_fullpage_comments="$(jq -cn '[range(0;100) | {body: ("patrol table row " + tostring), created_at: "2026-12-08T08:22:27Z"}]')"
make_stub_gh_audit "$audit_fullpage_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T13:07:16Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_fullpage_comments"
output=$(GH="$audit_fullpage_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes full comment page refused" 1 "$code"
assert_contains "audit-tracker-closes full-page diagnostic names the tracker" "comment timeline for #1171 possibly truncated" "$output"
assert_contains "audit-tracker-closes full-page diagnostic names the page size" "the page returned exactly 100 comments" "$output"
assert_not_contains "audit-tracker-closes full page not judged" "#1171 closed 2026-12-08T13:07:16Z: VIOLATION" "$output"

# The boundary just below the page size (99 comments, the all-clear
# among them) audits normally: a short page is a complete read.
audit_99_dir="$work_dir/audit_99"
audit_99_comments="$(jq -cn --arg h "$AUDIT_ALL_CLEAR_HEADING_LINE" \
  '[range(0;98) | {body: ("patrol table row " + tostring), created_at: "2026-12-08T08:22:27Z"}] + [{body: $h, created_at: "2026-12-11T08:24:00Z"}]')"
make_stub_gh_audit "$audit_99_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-11T09:00:00Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_99_comments"
output=$(GH="$audit_99_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes 99-comment boundary exit" 0 "$code"
assert_contains "audit-tracker-closes 99-comment boundary audits" "#1171 closed 2026-12-11T09:00:00Z: OK" "$output"

# The #1262 finding: a burst that ends with the tracker ALREADY closed
# by a human's root-cause fix (the 2026-12-09 owner close of #1238:
# policy 28093 re-allowed pull_request_target at 15:38Z, the owner
# closed the tracker at 15:40:07Z, and the first clean patrol window
# could only arrive at the next 08:13 UTC cron, 16+ hours later). Such
# a close has no all-clear comment to find - the workflow renders the
# all-clear only after a clean window, and select-tracker searches
# OPEN issues only, so the closed tracker can never receive it. The
# audit therefore classifies by closer: a User close is its own
# evidence (the patrol deliberately never closes the tracker itself,
# "ending an incident stays a human act"), while Bot closes keep the
# all-clear requirement unchanged - every collateral close in the
# #1171/#1185/#1192 chain was a bot close, and that is the class the
# audit exists to catch. Red-first for the #1238 shape: this fixture
# is the live repository's own state (owner close, patrol tables and
# reopen prose on the timeline, no all-clear heading).
audit_human_dir="$work_dir/audit_human"
make_stub_gh_audit "$audit_human_dir" \
  "[{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"User\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_human_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes human-close exit" 0 "$code"
assert_contains "audit-tracker-closes human close is OK" "#1238 closed 2026-12-09T15:40:07Z: OK - closed by a human" "$output"
assert_not_contains "audit-tracker-closes human close not a violation" "#1238 closed 2026-12-09T15:40:07Z: VIOLATION" "$output"
assert_contains "audit-tracker-closes human-close summary record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"info","status":"pass","trackers":1,"violations":0,"baseline":2,"breach":0}' "$output"

# The human-close arm must NOT swallow a bot close that lacks the
# all-clear: the same timeline with a Bot closer stays a violation
# (the #1262 fix's guard against widening - if the closer field were
# dropped or defaulted to User, every collateral close would read as
# compliant).
audit_human_bot_dir="$work_dir/audit_human_bot"
make_stub_gh_audit "$audit_human_bot_dir" \
  "[{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_human_bot_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes bot-close exit" 0 "$code"
assert_contains "audit-tracker-closes bot close stays a violation" "#1238 closed 2026-12-09T15:40:07Z: VIOLATION - closed by Bot" "$output"
assert_contains "audit-tracker-closes bot-close violation names the closer class" "a human close needs none" "$output"

# A missing closer field (the projection's "unknown" default, e.g. a
# closed_by GitHub could not resolve) is not a human close: it keeps
# the all-clear requirement and stays a violation, so the evidence
# class never widens by absence.
audit_unknown_dir="$work_dir/audit_unknown"
make_stub_gh_audit "$audit_unknown_dir" \
  "[{\"number\":1199,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T18:00:00Z\",\"state\":\"closed\",\"closer\":\"unknown\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_unknown_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes unknown-closer exit" 0 "$code"
assert_contains "audit-tracker-closes unknown closer is not a human close" "#1199 closed 2026-12-09T18:00:00Z: VIOLATION - closed by unknown" "$output"

# Missing REPOSITORY exits 1 with the required-env-var message.
output=$("$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes missing env exit" 1 "$code"
assert_contains "audit-tracker-closes missing env message" "missing required env var REPOSITORY" "$output"

# --- audit-tracker-closes breach leg (issue #1365, the #1334 ratchet shape) ---
# The two standing violations are settled war debt (finally-closed bot
# closes whose all-clear can never arrive), so a bare count cannot
# distinguish the recorded debt from a NEW collateral close. The
# committed baseline (AUDIT_BASELINE_VIOLATIONS, default 2) carries the
# settled census; the breach is the excess over it. These fixtures hold
# the three states a responder needs to tell apart: at-baseline (the
# recorded debt, warn level, breach 0), a fresh breach (error level,
# breach > 0, exit still 0 - the detected state, not a gate regression),
# and below-baseline (the recorded state getting better, breach 0).

# The live census shape (issue #1365's landing measurement): 5 closed
# trackers - 2 standing bot-close violations + 3 human closes - reads
# AT-baseline: warn level (violations > 0), breach 0, and the two new
# record legs present so a responder can diff against the baseline.
audit_atbase_dir="$work_dir/audit_atbase"
make_stub_gh_audit "$audit_atbase_dir" \
  "[{\"number\":1276,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-10T14:34:52Z\",\"state\":\"closed\",\"closer\":\"User\"},{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"User\"},{\"number\":1192,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T23:32:34Z\",\"state\":\"closed\",\"closer\":\"User\"},{\"number\":1185,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T01:56:56Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-07T23:40:54Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments"
audit_atbase_summary_file="$audit_atbase_dir/step-summary.md"
output=$(GH="$audit_atbase_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  GITHUB_STEP_SUMMARY="$audit_atbase_summary_file" "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes at-baseline exit" 0 "$code"
assert_contains "audit-tracker-closes at-baseline record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"warn","status":"violations","trackers":5,"violations":2,"baseline":2,"breach":0}' "$output"
assert_contains "audit-tracker-closes at-baseline verdict lines unchanged" "#1185 closed 2026-12-08T01:56:56Z: VIOLATION" "$output"
assert_contains "audit-tracker-closes at-baseline table baseline row" "| Settled-violation baseline | 2 |" "$(cat "$audit_atbase_summary_file")"
assert_contains "audit-tracker-closes at-baseline table breach row" "| New violations (breach) | 0 |" "$(cat "$audit_atbase_summary_file")"

# A fresh breach (issue #1365's event class): a THIRD uncontracted bot
# close - the one event the mode exists to catch - reads breach 1 at
# error level. Before the breach leg this fixture was byte-identical in
# shape to the at-baseline record above except the violations count
# (3 vs 2), same warn level, same status: indistinguishable without a
# hand-computed diff. Exit stays 0 (the tap's #897 ruling: the detected
# state is not a gate regression).
audit_breach_dir="$work_dir/audit_breach"
make_stub_gh_audit "$audit_breach_dir" \
  "[{\"number\":1301,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-14T09:00:00Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1185,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T01:56:56Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-07T23:40:54Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments"
audit_breach_summary_file="$audit_breach_dir/step-summary.md"
output=$(GH="$audit_breach_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  GITHUB_STEP_SUMMARY="$audit_breach_summary_file" "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes fresh-breach exit" 0 "$code"
assert_contains "audit-tracker-closes fresh-breach record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"error","status":"violations","trackers":3,"violations":3,"baseline":2,"breach":1}' "$output"
assert_contains "audit-tracker-closes fresh-breach verdict names the new close" "#1301 closed 2026-12-14T09:00:00Z: VIOLATION" "$output"
assert_contains "audit-tracker-closes fresh-breach table breach row" "| New violations (breach) | 1 |" "$(cat "$audit_breach_summary_file")"

# Below baseline (the ratchet-down direction): a census of ONE
# violation against the committed TWO is the recorded state getting
# better (e.g. a reopened-then-human-closed tracker re-auditing OK),
# never a breach; the constant is lowered in the same change per the
# badge-ratchet's ratchet-down note, asserted by the doc-drift pin.
audit_below_dir="$work_dir/audit_below"
make_stub_gh_audit "$audit_below_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-07T23:40:54Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"User\"}]" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_below_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes below-baseline exit" 0 "$code"
assert_contains "audit-tracker-closes below-baseline record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"warn","status":"violations","trackers":2,"violations":1,"baseline":2,"breach":0}' "$output"

# The baseline is overridable by env (the BADGE_RATCHET_BASELINE
# shape): an operator re-auditing after a ratchet-down passes the new
# census, and the record echoes it. A zero baseline turns every
# violation into a breach (the strictest reading).
audit_env_dir="$work_dir/audit_env"
make_stub_gh_audit "$audit_env_dir" \
  "[{\"number\":1185,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T01:56:56Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_env_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  AUDIT_BASELINE_VIOLATIONS=0 "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes env-baseline exit" 0 "$code"
assert_contains "audit-tracker-closes env-baseline record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"error","status":"violations","trackers":1,"violations":1,"baseline":0,"breach":1}' "$output"

# A malformed baseline is the malformed-BADGE_RATCHET_BASELINE refusal
# shape: a broken comparison must not read as an at-baseline pass. The
# stub dir is fresh (the audit stub advances its cursor per call, so a
# reused dir answers the listing query with an empty page and the walk
# fails for the wrong reason).
audit_malformed_dir="$work_dir/audit_malformed"
make_stub_gh_audit "$audit_malformed_dir" \
  "[{\"number\":1185,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T01:56:56Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_malformed_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  AUDIT_BASELINE_VIOLATIONS="two" "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes malformed-baseline exit" 1 "$code"
assert_contains "audit-tracker-closes malformed-baseline diagnostic" "AUDIT_BASELINE_VIOLATIONS must be a non-negative integer (got 'two')" "$output"
