# select-tracker section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- select-tracker (issue #1245, the dedup-selection leg) ---
# The four alerting workflow sites each pasted the search-then-reduce
# block inline and it drifted between the two commits of #1244; the
# mode is the extracted copy, so these cases pin its contract the way
# the workflow sites' behavior was pinned, plus the stderr/stdout
# split the inline copies could not guarantee.
#
# make_stub_gh_issue_list <dir> <post_jq_output> <exit_code>
# Writes a fake gh that answers ONLY a `gh issue list` invocation
# (argv recorded to $dir/gh.argv), printing <post_jq_output> - the
# output gh itself produces AFTER applying its --jq filter, so the
# fixture pins the reduce-to-one jq's RESULT (the [number, warning]
# pair, a bare number array, or []) rather than re-implementing gh's
# filter application - and exiting <exit_code>; anything else fails
# the stub so a mode regression that switches to a different gh
# subcommand is caught. The argv recording still carries the REAL jq
# text, so the query-shape pins below hold.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
make_stub_gh_issue_list() {
  local dir="$1" json="$2" exit_code="$3"
  mkdir -p "$dir"
  # The fixture body is single-quoted inside the generated stub
  # (json fixtures carry double quotes and parens the shell would
  # otherwise parse), with the single quotes inside the fixture
  # escaped the '\'' way.
  local quoted_json
  quoted_json="$(printf "%s" "$json" | sed "s/'/'\\\\''/g")"
  cat > "$dir/gh" <<STUB
#!/usr/bin/env bash
printf '%s\n' "\$*" > "$dir/gh.argv"
if [ "\$1" != "issue" ] || [ "\$2" != "list" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
printf '%s' '${quoted_json}'
exit $exit_code
STUB
  chmod +x "$dir/gh"
}

# The multi-match fixture: the reduce-to-one jq's output for two open
# issues under the exact dedup title (the 2026-12-08 #1192/#1238 flap
# state the contract exists for): the oldest number paired with the
# ::warning:: line that names every match and cites the runbook.
stub_multi="$work_dir/stub_select_multi"
make_stub_gh_issue_list "$stub_multi" '[1192,"::warning::title dedup matched 2 open issues (1192, 1238); acting on the oldest only - see runbooks/scheduled-scan-alert-gap/README.md on tracker flaps"]' 0
stdout_only=$(GH="$stub_multi/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>/dev/null)
code=$?
stderr_only=$(GH="$stub_multi/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>&1 >/dev/null)
assert_exit_code "select-tracker multi-match exit" 0 "$code"
assert_contains "select-tracker multi-match reduces to oldest" "1192" "$stdout_only"
assert_not_contains "select-tracker multi-match stdout is one number only" $'1238' "$(printf '%s' "$stdout_only" | tail -n +2)"
assert_contains "select-tracker multi-match warns on stderr" "title dedup matched 2 open issues (1192, 1238); acting on the oldest only" "$stderr_only"
assert_contains "select-tracker warning cites the runbook" "see runbooks/scheduled-scan-alert-gap/README.md on tracker flaps" "$stderr_only"
assert_not_contains "select-tracker warning never on stdout" "::warning::" "$stdout_only"
argv="$(cat "$stub_multi/gh.argv")"
assert_contains "select-tracker argv issue list" "issue list" "$argv"
assert_contains "select-tracker argv repo" "--repo kubestellar/console-marketplace" "$argv"
assert_contains "select-tracker argv state" "--state open" "$argv"
assert_contains "select-tracker argv default label" "--label workflow-failure" "$argv"
assert_contains "select-tracker argv title search" "in:title" "$argv"
assert_contains "select-tracker argv json fields" "--json number,title" "$argv"
assert_contains "select-tracker argv reduce jq" "select(.title == env.SEARCH_TITLE)" "$argv"
assert_contains "select-tracker argv oldest-only jq" "sort | .[0]" "$argv"

# LABEL is overridable (a future caller filtering on another label
# must not be forced through the default).
stub_label="$work_dir/stub_select_label"
make_stub_gh_issue_list "$stub_label" '[7]' 0
output=$(GH="$stub_label/gh" REPOSITORY="kubestellar/console-marketplace" \
  LABEL="other-label" SEARCH_TITLE="T" "$SCRIPT" select-tracker 2>/dev/null)
code=$?
assert_exit_code "select-tracker label override exit" 0 "$code"
assert_contains "select-tracker label override argv" "--label other-label" "$(cat "$stub_label/gh.argv")"
assert_contains "select-tracker label override passes number" "7" "$output"

# The single-match fixture: the jq's output for one open issue - a
# bare number array, no warning anywhere.
stub_single="$work_dir/stub_select_single"
make_stub_gh_issue_list "$stub_single" '[41]' 0
stdout_only=$(GH="$stub_single/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>/dev/null)
code=$?
stderr_only=$(GH="$stub_single/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>&1 >/dev/null)
assert_exit_code "select-tracker single-match exit" 0 "$code"
assert_contains "select-tracker single-match prints the number" "41" "$stdout_only"
assert_not_contains "select-tracker single-match no warning" "::warning::" "$stderr_only"

# The empty-match fixture: no open issue carries the title - empty
# stdout, exit 0 (no-open-issue is an output, not a failure).
stub_none="$work_dir/stub_select_none"
make_stub_gh_issue_list "$stub_none" '[]' 0
output=$(GH="$stub_none/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="No such title" "$SCRIPT" select-tracker 2>/dev/null)
code=$?
assert_exit_code "select-tracker empty-match exit" 0 "$code"
assert_not_contains "select-tracker empty-match prints nothing" "1" "$output"
if [ -z "$(printf '%s' "$output" | tr -d '[:space:]')" ]; then
  record_pass "select-tracker empty-match stdout empty"
else
  record_fail "select-tracker empty-match stdout empty" "expected no stdout, got: $output"
fi

# A failed query is fatal: exit 1 with a diagnostic naming the repo
# and the title, so a dead dedup never reads as no-open-issue (the
# same exit contract every querying mode carries).
stub_dead="$work_dir/stub_select_dead"
make_stub_gh_issue_list "$stub_dead" 'gh: HTTP 403' 1
output=$(GH="$stub_dead/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>&1)
code=$?
assert_exit_code "select-tracker failed-query exit" 1 "$code"
assert_contains "select-tracker failed-query diagnostic" "gh issue list failed for repo=kubestellar/console-marketplace" "$output"
assert_contains "select-tracker failed-query names the title" 'title="Workflow failure: pull_request_target startup_failure burst"' "$output"

# Missing SEARCH_TITLE exits 1 with the required-env-var message
# (the default search would silently dedup against the wrong title).
# REPOSITORY is provided so the SEARCH_TITLE check is the one that
# fires; a stub is used to prove the guard fires before any gh call.
stub_nosearch="$work_dir/stub_select_nosearch"
make_stub_gh_issue_list "$stub_nosearch" '[1]' 0
output=$(GH="$stub_nosearch/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" select-tracker 2>&1)
code=$?
assert_exit_code "select-tracker missing env exit" 1 "$code"
assert_contains "select-tracker missing env message" "missing required env var SEARCH_TITLE" "$output"
if [ -e "$stub_nosearch/gh.argv" ]; then
  record_fail "select-tracker missing env no query" "the guard must fire before any gh call; a gh argv was recorded anyway"
else
  record_pass "select-tracker missing env no query"
fi
