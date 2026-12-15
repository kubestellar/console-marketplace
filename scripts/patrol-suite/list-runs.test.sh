# list-runs section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- list-runs: query shape ---
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
stub_query="$work_dir/stub_query"
# Two fresh runs (relative to any date the test runs at, via a very
# large lookback) and one old run (lookback 0 excludes everything).
# The leading `# page_runs 3` line mirrors the first line the real
# `gh api --jq` emits (the page's raw run count, before the
# pull_request_target filter): list-runs must consume it for its stop
# condition and strip it from stdout, where the workflow greps for the
# run count.
make_stub_gh "$stub_query" "# page_runs 3
111	PR Verifier	2026-12-05T02:01:12Z	branch-a
112	Greetings	2026-12-05T02:01:11Z	branch-a
113	AI Fix with Copilot	2026-10-01T00:00:00Z	branch-old
" 0
output=$(GH="$stub_query/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs base exit" 0 "$code"
assert_contains "list-runs fresh run kept" $'111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a' "$output"
assert_contains "list-runs second run kept" $'112\tGreetings\t2026-12-05T02:01:11Z\tbranch-a' "$output"
assert_not_contains "list-runs strips page-count marker" "# page_runs" "$output"

argv="$(cat "$stub_query/gh.argv")"
# The endpoint must keep the status filter and the page size; the
# created= window parameter and page numbering are asserted by the
# pagination cases below (issue #1153).
assert_contains "list-runs argv api endpoint" "repos/kubestellar/console-marketplace/actions/runs?status=startup_failure&created=" "$argv"
assert_contains "list-runs argv keeps page size" "per_page=100" "$argv"
assert_contains "list-runs argv event filter" 'select(.event == "pull_request_target")' "$argv"
assert_contains "list-runs argv tsv projection" '@tsv' "$argv"
assert_contains "list-runs argv emits page run count" '# page_runs' "$argv"

# --- list-runs: lookback filter drops old runs ---
output=$(GH="$stub_query/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=0 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs lookback-0 exit" 0 "$code"
assert_not_contains "list-runs lookback-0 drops old" "branch-old" "$output"

# --- 4b. the burst cutoff drops settled pre-policy history ---
# --- (issue #1284, the console #25668 canonical fix ported): a run  ---
# --- created before the repository Actions policy allowing           ---
# --- pull_request_target existed cannot evidence a current failure.  ---
# --- The 2026-12-10 re-filing was exactly this shape: the 08:13 slot ---
# --- filed fresh tracker #1276 over 20 runs created 06:41-11:29Z     ---
# --- Dec-9, before policy 28093 existed at 15:38Z, and the owner     ---
# --- closed it as detector replay with the "ignore runs older than   ---
# --- the policy's activation" ruling.                                ---
# --- The stub's policy created_at (15:00:00Z) is deliberately        ---
# --- DISTINCT from the recorded default fallback instant             ---
# --- (2026-12-09T15:27:20Z), and run 112 (15:10Z) sits between the   ---
# --- two: it survives only when the cutoff actually resolves from    ---
# --- the policy API (the primary arm). When the primary arm is dead  ---
# --- (the PR #1285 review finding: a jq projection that does not     ---
# --- compile, its error swallowed by 2>/dev/null || true), the       ---
# --- fallback instant drops run 112 too, so the keeps-112 assertion  ---
# --- fails red - the arm is discriminated, not just reached.         ---
stub_cutoff="$work_dir/stub_cutoff"
make_policy_stub_gh "$stub_cutoff" \
"# window_total 3
# page_runs 3
111	PR Verifier	2026-12-09T14:55:24Z	br-old
112	Greetings	2026-12-09T15:10:00Z	br-mid
222	Copilot PR Automation	2026-12-09T16:00:00Z	br-new
" "2026-12-09T15:00:00Z" "pull_request_target"
output=$(GH="$stub_cutoff/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs cutoff exit" 0 "$code"
assert_not_contains "list-runs cutoff drops pre-policy run" \
  $'111\tPR Verifier\t2026-12-09T14:55:24Z\tbr-old' "$output"
# The between-the-instants run is the primary-arm discriminator: the
# policy API's 15:00:00Z cutoff keeps it, the recorded-default
# fallback (15:27:20Z) drops it. A dead primary arm fails here.
assert_contains "list-runs cutoff keeps policy-instant run (primary arm)" \
  $'112\tGreetings\t2026-12-09T15:10:00Z\tbr-mid' "$output"
assert_not_contains "list-runs cutoff primary arm is silent (no fallback line)" \
  "no active policy allows pull_request_target" "$output"
assert_contains "list-runs cutoff keeps post-policy run" \
  $'222\tCopilot PR Automation\t2026-12-09T16:00:00Z\tbr-new' "$output"

# --- 4c. a window holding ONLY pre-policy runs reads as clean (the ---
# --- re-filing bug's exact live shape: the 2026-12-10 patrol filed  ---
# --- the fresh tracker over runs created 06:41-11:29Z Dec-9 against ---
# --- policy 28093 created 15:38Z; every burst step is gated on      ---
# --- run_count != '0', so an empty read resolves instead of filing) ---
stub_allpre="$work_dir/stub_allpre"
make_policy_stub_gh "$stub_allpre" \
"# window_total 2
# page_runs 2
111	PR Verifier	2026-12-09T06:41:11Z	ops/dec9
112	Copilot PR Automation	2026-12-09T11:29:16Z	scanner/fix
" "2026-12-09T15:27:20Z" "pull_request_target"
output=$(GH="$stub_allpre/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs all-pre-policy exit" 0 "$code"
assert_not_contains "list-runs all-pre-policy window reads clean" $'111\t' "$output"
assert_not_contains "list-runs all-pre-policy no second run either" $'112\t' "$output"

# --- 4d. a DISALLOWING policy sets no cutoff from the API (the event ---
# --- must be in the policy's allowed_events allow-list; a policy      ---
# --- without it contributes nothing and the fallbacks carry the       ---
# --- window)                                                           ---
stub_disallow="$work_dir/stub_disallow"
make_policy_stub_gh "$stub_disallow" \
"# window_total 1
# page_runs 1
111	PR Verifier	2026-12-09T15:01:24Z	br-old
" "2026-12-09T15:27:20Z" "issues"
output=$(GH="$stub_disallow/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=2026-12-09T15:27:20Z "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs disallowing-policy exit" 0 "$code"
assert_not_contains "list-runs disallowing policy falls back to POLICY_CUTOFF" \
  $'111\tPR Verifier' "$output"
assert_contains "list-runs disallowing policy fallback is loud" \
  "no active policy allows pull_request_target" "$output"

# --- 4e. an unreadable policies endpoint (the 403 shape the repository ---
# --- token gets live) falls back to POLICY_CUTOFF loudly, and the       ---
# --- default cutoff drops settled history with no env set               ---
stub_403="$work_dir/stub_403"
make_stub_gh "$stub_403" \
"# window_total 1
# page_runs 1
111	PR Verifier	2026-12-09T15:01:24Z	br-old
" 0
output=$(GH="$stub_403/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=2026-12-09T15:27:20Z "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs 403-fallback exit" 0 "$code"
assert_not_contains "list-runs 403 fallback still drops settled history" \
  $'111\tPR Verifier' "$output"
assert_contains "list-runs 403 fallback is loud" "policy lookup failed" "$output"
output=$(GH="$stub_403/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs default-cutoff exit" 0 "$code"
assert_not_contains "list-runs default cutoff drops settled history" \
  $'111\tPR Verifier' "$output"
assert_contains "list-runs default cutoff names the recorded instant" \
  "using the recorded activation instant 2026-12-09T15:27:20Z" "$output"

# --- 4f. a malformed POLICY_CUTOFF exits 1 instead of widening the ---
# --- window (the same refusal contract LOOKBACK_HOURS carries)      ---
output=$(GH="$stub_403/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF="not-a-date" "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs malformed-cutoff exit" 1 "$code"
assert_contains "list-runs malformed-cutoff diagnostic" \
  "invalid POLICY_CUTOFF 'not-a-date'" "$output"

# --- list-runs: clean window is exit 0 with empty stdout ---
stub_empty="$work_dir/stub_empty"
make_stub_gh "$stub_empty" "" 0
output=$(GH="$stub_empty/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs clean-window exit" 0 "$code"
assert_not_contains "list-runs clean-window empty stdout" $'\t' "$output"

# --- list-runs: malformed created_at line is skipped, not fatal ---
stub_bad_date="$work_dir/stub_bad_date"
make_stub_gh "$stub_bad_date" "# page_runs 2
111	PR Verifier	not-a-date	branch-a
222	Greetings	2026-12-05T02:01:11Z	branch-b
" 0
output=$(GH="$stub_bad_date/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs bad-date exit" 0 "$code"
assert_not_contains "list-runs bad-date skipped" "not-a-date" "$output"
assert_contains "list-runs bad-date keeps parseable" $'222\tGreetings\t2026-12-05T02:01:11Z\tbranch-b' "$output"

# --- list-runs: pagination concatenates pages past the 100-run cap ---
# Issue #1153 (the homebrew-tap#846 class): the org-wide burst put more
# than 100 in-window pull_request_target startup_failure runs in a
# sibling repository, and this repository's own burst produced 160 runs
# over Dec 4-6; a single per_page=100 page silently truncated the
# window. A stubbed gh serving two pages (a full page of 100, then a
# partial page of 7) must yield all 107 runs: the burst report's count
# and its oldest runs (which establish burst duration) both come from
# the tail of the window.
make_page_stub_gh() {
  # make_page_stub_gh <dir> <page1_tsv_file> [<page2_tsv_file> ...]
  # Serves <page1_tsv_file> for the first gh api call, <page2_tsv_file>
  # for the second (page=2), and so on for each further page file
  # given, recording each argv to $dir/gh.argv.<n>. Calls beyond the
  # last page file fail the stub so a runaway loop is caught rather
  # than silently served empty pages.
  local dir="$1"
  shift
  mkdir -p "$dir"
  {
    printf '#!/usr/bin/env bash\n'
    # dir and the page list are the only generated parts; the quoted
    # heredoc below needs no escaping because it reads them at run
    # time rather than expanding them at generation time.
    printf "dir='%s'\n" "$dir"
    printf 'pages=('
    printf " '%s'" "$@"
    printf ')\n'
    cat <<'STUB'
# The policies endpoint answers the 403 shape the repository token
# gets live and does NOT consume a numbered page slot (list-runs
# resolves its burst cutoff there first; the walk's page numbering
# must stay keyed on run-page requests only, so this arm exits before
# the argv recording line below).
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/policies*)
      echo "gh: Resource not accessible by integration (HTTP 403)" >&2
      exit 1 ;;
  esac
done
printf '%s\n' "$*" > "$dir/gh.argv.$(ls "$dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
calls=$(ls "$dir" | grep -c '^gh\.argv\.' || true)
if [ "$calls" -ge 1 ] && [ "$calls" -le "${#pages[@]}" ]; then
  cat "${pages[$((calls - 1))]}"
  exit 0
fi
echo "unexpected extra gh api call #${calls}: $*" >&2
exit 99
STUB
  } > "$dir/gh"
  chmod +x "$dir/gh"
}

stub_pages="$work_dir/stub_pages"
mkdir -p "$stub_pages"
# 100 runs on page 1 (ids 1..100), 7 on page 2 (ids 101..107), all
# fresh relative to the huge lookback the test passes. Each page's
# leading `# page_runs <n>` marker carries the page's raw run count
# (what the real --jq emits first), so page 1 reads as full and page 2
# as partial.
{
  printf '# page_runs 100\n'
  for i in $(seq 1 100); do
    printf '%s\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-a\n' "$i"
  done
} > "$stub_pages/page1.tsv"
{
  printf '# page_runs 7\n'
  for i in $(seq 101 107); do
    printf '%s\tGreetings\t2026-12-04T13:00:00Z\tbranch-b\n' "$i"
  done
} > "$stub_pages/page2.tsv"
make_page_stub_gh "$stub_pages" "$stub_pages/page1.tsv" "$stub_pages/page2.tsv"
output=$(GH="$stub_pages/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs pagination exit" 0 "$code"
assert_contains "list-runs pagination keeps page-1 tail" $'100\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-a' "$output"
assert_contains "list-runs pagination keeps page-2 head" $'101\tGreetings\t2026-12-04T13:00:00Z\tbranch-b' "$output"
assert_contains "list-runs pagination keeps page-2 tail" $'107\tGreetings\t2026-12-04T13:00:00Z\tbranch-b' "$output"
assert_not_contains "list-runs pagination strips marker" "# page_runs" "$output"
# Count TSV run lines, not every output line: the loud
# policy-lookup fallback warning is part of the contract now (the
# policies endpoint answers the 403 shape live), and it must not
# read as an extra run.
run_total="$(printf '%s\n' "$output" | grep -c "$(printf '\t')" || true)"
if [ "$run_total" -ne 107 ]; then
  record_fail "list-runs pagination total count" \
    "expected 107 runs across both pages, got $run_total (the patrol is capped at one page of 100 - issue #1153)"
else
  record_pass "list-runs pagination total count"
fi

# page=2 must have been requested (the pagination contract itself)
second_argv="$(cat "$stub_pages/gh.argv.2")"
assert_contains "list-runs pagination requests page 2" "page=2" "$second_argv"
# the first page request must carry the server-side window filter so
# page 1 is bounded to the lookback by the API rather than by luck of
# newest-first ordering (issue #1153): a created=<timestamp>..* parameter.
first_argv="$(cat "$stub_pages/gh.argv.1")"
assert_contains "list-runs first page carries created filter" "created=" "$first_argv"
assert_contains "list-runs created filter is open-ended" "..*" "$first_argv"

# --- list-runs: a partial first page stops pagination (no page=2) ---
stub_partial="$work_dir/stub_partial"
mkdir -p "$stub_partial"
printf '# page_runs 1\n111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a\n' > "$stub_partial/page1.tsv"
: > "$stub_partial/page2.tsv"
make_page_stub_gh "$stub_partial" "$stub_partial/page1.tsv" "$stub_partial/page2.tsv"
output=$(GH="$stub_partial/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs partial-page exit" 0 "$code"
assert_contains "list-runs partial-page keeps run" $'111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a' "$output"
if [ -e "$stub_partial/gh.argv.2" ]; then
  record_fail "list-runs partial-page stops paginating" \
    "a page with fewer than per_page results is the last page; a second gh api call was made anyway"
else
  record_pass "list-runs partial-page stops paginating"
fi

# --- list-runs: a mixed-event full page keeps paginating ---
# The stop condition must compare the page's RAW run count (all
# startup_failure runs the API returned, before the pull_request_target
# filter) against per_page, not the filtered TSV line count: a full
# page whose 100 raw runs include non-PR-triggered ones (schedule,
# push) drops below 100 after the jq event filter, and comparing the
# filtered count reads it as partial and silently re-truncates the
# window the pagination opened up, oldest runs first. During the
# org-wide burst, mixed-event pages are the expected case. The stub
# serves two full raw pages (100 raw runs each, 80 pull_request_target
# each) and a genuinely partial third page: the patrol must reach page
# 3 and report all 167 in-window runs.
stub_mixed="$work_dir/stub_mixed"
mkdir -p "$stub_mixed"
{
  printf '# page_runs 100\n'
  for i in $(seq 1 80); do
    printf '%s\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-a\n' "$i"
  done
} > "$stub_mixed/page1.tsv"
{
  printf '# page_runs 100\n'
  for i in $(seq 81 160); do
    printf '%s\tPR Verifier\t2026-12-05T01:30:00Z\tbranch-c\n' "$i"
  done
} > "$stub_mixed/page2.tsv"
{
  printf '# page_runs 20\n'
  for i in $(seq 161 167); do
    printf '%s\tGreetings\t2026-12-04T13:00:00Z\tbranch-b\n' "$i"
  done
} > "$stub_mixed/page3.tsv"
# Three pages, so the two mixed-event full pages do not exhaust the
# stub before the partial one: a stub that only served two pages
# cannot distinguish "kept paginating" from "ran out of stub".
make_page_stub_gh "$stub_mixed" "$stub_mixed/page1.tsv" \
  "$stub_mixed/page2.tsv" "$stub_mixed/page3.tsv"
output=$(GH="$stub_mixed/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs mixed-event exit" 0 "$code"
assert_contains "list-runs mixed-event keeps page-1 tail" $'80\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-a' "$output"
assert_contains "list-runs mixed-event keeps page-2 head" $'81\tPR Verifier\t2026-12-05T01:30:00Z\tbranch-c' "$output"
assert_contains "list-runs mixed-event keeps page-2 tail" $'160\tPR Verifier\t2026-12-05T01:30:00Z\tbranch-c' "$output"
assert_contains "list-runs mixed-event keeps page-3 run" $'167\tGreetings\t2026-12-04T13:00:00Z\tbranch-b' "$output"
# Tab lines only, same reason as run_total above: the loud cutoff
# fallback line is not a run row.
mixed_total="$(printf '%s\n' "$output" | grep -c "$(printf '\t')" || true)"
if [ "$mixed_total" -ne 167 ]; then
  record_fail "list-runs mixed-event total count" \
    "expected 167 runs across three pages, got $mixed_total (a mixed-event full page reads as partial and stops pagination early - the issue #1153 regression)"
else
  record_pass "list-runs mixed-event total count"
fi
# page=3 must have been requested: the mixed-event full pages must not
# stop pagination at page 1 or 2.
if [ ! -e "$stub_mixed/gh.argv.3" ]; then
  record_fail "list-runs mixed-event requests page 3" \
    "a full page whose raw count is per_page must page on even when its event-filtered count is below per_page; page 3 was never requested"
else
  record_pass "list-runs mixed-event requests page 3"
fi
third_argv="$(cat "$stub_mixed/gh.argv.3")"
assert_contains "list-runs mixed-event page-3 argv" "page=3" "$third_argv"

# --- list-runs: a window the page cap cannot cover is exit 1, never a ---
# --- silent truncated report (issue #1248, the tap #905 / mcp #1516  ---
# --- contract)                                                       ---
# MAX_PAGES is 10 pages x PER_PAGE=100 raw runs. Before this guard,
# such a window stopped at 10 full pages with exit 0 and no signal
# anywhere: the workflow's run_count, the burst body's counts and the
# issue's run table all carried 1000 (a ceiling) as if it were the
# window, and the dropped runs were the oldest ones - the half that
# establishes burst duration. The stub serves 10 full raw pages (100
# runs each) with the API's own total_count for the window (1200)
# carried on every page as the `# window_total` marker: the mode must
# fail loudly with both numbers instead of reporting 1000 of 1200.
make_capped_stub_gh() {
  # make_capped_stub_gh <dir> <window_total_or_empty>
  # Serves MAX_PAGES full pages of 100 raw runs each, recording each
  # argv. When <window_total_or_empty> is non-empty, every page also
  # carries the `# window_total <n>` marker the real --jq projection
  # emits from the API response's total_count field; when empty, the
  # pages carry no total to verify against (the unverified-capped
  # case below).
  local dir="$1" window_total="$2"
  mkdir -p "$dir"
  {
    printf '#!/usr/bin/env bash\n'
    printf "dir='%s'\n" "$dir"
    printf "window_total='%s'\n" "$window_total"
    cat <<'STUB'
# The policies endpoint answers the 403 shape the repository token
# gets live and does NOT consume a numbered page slot (list-runs
# resolves its burst cutoff there first; the walk's page numbering
# must stay keyed on run-page requests only, so this arm exits before
# the argv recording line below).
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/policies*)
      echo "gh: Resource not accessible by integration (HTTP 403)" >&2
      exit 1 ;;
  esac
done
printf '%s\n' "$*" > "$dir/gh.argv.$(ls "$dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
calls=$(ls "$dir" | grep -c '^gh\.argv\.' || true)
if [ -n "$window_total" ]; then
  printf '# window_total %s\n' "$window_total"
fi
printf '# page_runs 100\n'
start=$(( (calls - 1) * 100 + 1 ))
end=$(( calls * 100 ))
for i in $(seq "$start" "$end"); do
  printf '%s\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-cap\n' "$i"
done
STUB
  } > "$dir/gh"
  chmod +x "$dir/gh"
}

stub_capped="$work_dir/stub_capped"
make_capped_stub_gh "$stub_capped" "1200"
output=$(GH="$stub_capped/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs capped-window exit" 1 "$code"
assert_contains "list-runs capped-window diagnostic" \
  "page cap truncated the window" "$output"
assert_contains "list-runs capped-window names API total" \
  "the API reports 1200 startup_failure runs" "$output"
assert_contains "list-runs capped-window names fetched total" \
  "fetched only 1000" "$output"
assert_contains "list-runs capped-window names the remedy" \
  "raise MAX_PAGES" "$output"
# The run lines themselves stay off the report: the failure is the
# diagnostic on stderr, not a partial TSV an operator could mistake
# for the whole window (2>&1 in the harness merges the streams, so
# assert no run row leaks past the failure).
if [ "$(printf '%s\n' "$output" | grep -c 'branch-cap')" -ne 0 ]; then
  record_fail "list-runs capped-window emits no partial report" \
    "the capped window must fail with the diagnostic alone, not emit the 1000 fetched runs as a report"
else
  record_pass "list-runs capped-window emits no partial report"
fi

# --- list-runs: a capped window fully covered by the fetched pages ---
# --- stays exit 0 (the cap check must not false-alarm)             ---
# total_count equal to the fetched total means the window held
# exactly the runs the walk collected: the report is complete and the
# mode must not fail. This is the boundary case between "capped and
# truncated" and "capped and complete"; a guard that only keyed on
# page-count would fail here and red a healthy patrol every day the
# window happens to land on exactly MAX_PAGES x PER_PAGE runs.
stub_exact="$work_dir/stub_exact"
make_capped_stub_gh "$stub_exact" "1000"
output=$(GH="$stub_exact/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs capped-exact exit" 0 "$code"
exact_total="$(printf '%s\n' "$output" | grep -c 'branch-cap' || true)"
if [ "$exact_total" -eq 1000 ]; then
  record_pass "list-runs capped-exact total count"
else
  record_fail "list-runs capped-exact total count" \
    "expected the complete 1000-run window on stdout, got $exact_total (a fully covered capped window must report in full, not fail or truncate)"
fi

# --- list-runs: a capped window with no total_count to verify  ---
# --- against is exit 1 (unverified, not assumed complete)      ---
# The total_count cross-check needs the API response to carry the
# field. A stub (or an API variant) that omits it cannot be verified
# either way; the walk must say so and fail rather than treat the
# silence as "the window was complete" - that assumption is exactly
# the silent truncation this guard exists to close.
stub_nototal="$work_dir/stub_nototal"
make_capped_stub_gh "$stub_nototal" ""
output=$(GH="$stub_nototal/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs capped-nototal exit" 1 "$code"
assert_contains "list-runs capped-nototal diagnostic" \
  "carried no total_count to verify the window against" "$output"

# --- list-runs: a non-numeric window_total marker reads as absent ---
# A corrupt marker (`NaN`, empty digits) must not crash the -gt
# comparison mid-diagnostic: the guard treats it as absent and falls
# into the unverified-capped branch, so the failure mode stays the
# documented one instead of a bash arithmetic error whose exit status
# (0) leaks a truncated window as success.
stub_badtotal="$work_dir/stub_badtotal"
make_capped_stub_gh "$stub_badtotal" "NaN"
output=$(GH="$stub_badtotal/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs capped-badtotal exit" 1 "$code"
assert_contains "list-runs capped-badtotal diagnostic" \
  "carried no total_count to verify the window against" "$output"

# --- list-runs: the window_total marker is stripped from stdout ---
# (the TSV contract to patrol-body and the workflow's run_count must
# not see either pagination marker; the existing suite pins
# `# page_runs`, this pins its new sibling).
stub_query_wt="$work_dir/stub_query_wt"
mkdir -p "$stub_query_wt"
printf '# window_total 2\n# page_runs 2\n111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a\n112\tGreetings\t2026-12-05T02:01:11Z\tbranch-b\n' > "$stub_query_wt/page.tsv"
make_page_stub_gh "$stub_query_wt" "$stub_query_wt/page.tsv"
output=$(GH="$stub_query_wt/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs window-total-marker exit" 0 "$code"
assert_not_contains "list-runs window-total marker stripped" "# window_total" "$output"
assert_contains "list-runs window-total keeps runs" \
  $'111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a' "$output"

# --- list-runs: failed query is exit 1, never a false all-clear ---
stub_fail="$work_dir/stub_fail"
make_stub_gh "$stub_fail" "" 1
output=$(GH="$stub_fail/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs failed-query exit" 1 "$code"
assert_contains "list-runs failed-query diagnostic" "gh api failed for repo=kubestellar/console-marketplace" "$output"

# --- list-runs: missing REPOSITORY ---
output=$("$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs missing env exit" 1 "$code"
assert_contains "list-runs missing env message" 'missing required env var REPOSITORY' "$output"
