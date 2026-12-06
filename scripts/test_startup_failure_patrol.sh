#!/usr/bin/env bash
# test_startup_failure_patrol.sh - regression tests for
# scripts/startup_failure_patrol.sh, the tested half of
# .github/workflows/startup-failure-patrol.yml.
#
# The patrol is the detector the Scheduled Workflow Failure Runbook's
# response step 4 proposes for the correlated `pull_request_target`
# `startup_failure` burst class (a `workflow_run` arm can never observe a
# `startup_failure` source run - kubestellar/console-kb#3980 - so the
# scheduled Actions-API patrol is the only viable detector). The query,
# the lookback filter and the issue/comment body rendering must not
# regress silently, because the patrol is the only alerting layer for
# that class: a silent formatting or filtering regression would file a
# wrong or empty burst report with nothing else to catch it.
#
# Guards:
#   list-runs:
#     1. calls `gh api repos/<REPOSITORY>/actions/runs?status=startup_failure&per_page=100`
#        with a jq filter that selects `.event == "pull_request_target"`
#        - dropping either the status filter or the event filter would
#        widen or narrow the burst class the patrol reports;
#     2. filters results to the LOOKBACK_HOURS window (old runs are
#        dropped, fresh runs are kept);
#     3. prints one TSV line per run: id, workflow name, created_at,
#        head_branch;
#     4. an empty window prints nothing and exits 0 (a clean window is
#        not a failure);
#     5. a failed `gh` query exits 1 with a diagnostic on stderr, so a
#        dead patrol fails the job instead of reporting a false
#        all-clear;
#     6. missing REPOSITORY exits 1 with the required-env-var message.
#   patrol-body:
#     7. renders the detail table with the repository and the detected
#        timestamp, the optional patrol-run URL, one row per input TSV
#        line with a link to the run, the run/branch counts, and the
#        runbook incident-class link - the context an on-call reader
#        needs;
#     8. empty input renders the counts as zero rather than a broken
#        table;
#     9. missing REPOSITORY exits 1 with the required-env-var message;
#    10. workflow-name and branch cells are escaped for markdown
#        (see md_escape_field): a branch name carrying backtick, pipe, brackets, & or
#        angle brackets renders as literal characters (entities / \|)
#        and cannot break out of the inline-code span, split the table
#        row, or plant live link syntax in the auto-filed issue; a
#        benign branch name renders unchanged.
#   error contract:
#    10. an unknown or missing mode exits 1 with the expected message.
#
# Usage: scripts/test_startup_failure_patrol.sh
# Exit status: 0 if all assertions pass, 1 otherwise.

# shellcheck disable=SC2016  # literal backtick/markdown strings in single quotes, not variable expansion
set -uo pipefail

# Self-contained pass/fail scaffolding, matching this repo's other shell
# test scripts (scripts/test_check-card-test-coverage.sh): no shared
# test_lib.sh exists here, so each test file carries its own accumulator.
PASS=0
FAIL=0
FAILURES=()

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$REPO_ROOT/scripts/startup_failure_patrol.sh"

if [ ! -f "$SCRIPT" ]; then
  echo "FAIL: $SCRIPT not found" >&2
  exit 1
fi

record_pass() { PASS=$((PASS + 1)); echo "  ok $1"; }
record_fail() { FAIL=$((FAIL + 1)); FAILURES+=("$1: $2"); echo "  FAIL $1 - $2" >&2; }

# needle-first argument order: (name, needle, haystack)
assert_contains() {
  local name="$1" needle="$2" hay="$3"
  if printf '%s' "$hay" | grep -qF -- "$needle"; then
    record_pass "$name"
  else
    record_fail "$name" "missing '$needle' in output: $hay"
  fi
}

assert_not_contains() {
  local name="$1" needle="$2" hay="$3"
  if ! printf '%s' "$hay" | grep -qF -- "$needle"; then
    record_pass "$name"
  else
    record_fail "$name" "unexpected '$needle' in output"
  fi
}

assert_exit_code() {
  local name="$1" expected="$2" actual="$3" message="${4:-exit code}"
  if [ "$expected" -eq "$actual" ]; then
    record_pass "$name"
  else
    record_fail "$name" "$message: expected $expected, got $actual"
  fi
}

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

# make_stub_gh <dir> <tsv_or_empty> <exit_code>
# Writes a fake `gh` on PATH that records its argv to $dir/gh.argv,
# prints <tsv_or_empty> on stdout and exits <exit_code>. Only a `gh api`
# invocation is expected; anything else is an error so a regression that
# starts calling `gh` from an unexpected code path is caught here.
make_stub_gh() {
  local dir="$1" tsv="$2" exit_code="$3"
  mkdir -p "$dir"
  cat > "$dir/gh" <<STUB
#!/usr/bin/env bash
printf '%s\n' "\$*" > "$dir/gh.argv"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
printf '%s' "$tsv"
exit $exit_code
STUB
  chmod +x "$dir/gh"
}

# --- list-runs: query shape ---
stub_query="$work_dir/stub_query"
# Two fresh runs (relative to any date the test runs at, via a very
# large lookback) and one old run (lookback 0 excludes everything).
make_stub_gh "$stub_query" "111	PR Verifier	2026-12-05T02:01:12Z	branch-a
112	Greetings	2026-12-05T02:01:11Z	branch-a
113	AI Fix with Copilot	2026-10-01T00:00:00Z	branch-old
" 0
output=$(GH="$stub_query/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs base exit" 0 "$code"
assert_contains "list-runs fresh run kept" $'111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a' "$output"
assert_contains "list-runs second run kept" $'112\tGreetings\t2026-12-05T02:01:11Z\tbranch-a' "$output"

argv="$(cat "$stub_query/gh.argv")"
assert_contains "list-runs argv api endpoint" "repos/kubestellar/console-marketplace/actions/runs?status=startup_failure&per_page=100" "$argv"
assert_contains "list-runs argv event filter" 'select(.event == "pull_request_target")' "$argv"
assert_contains "list-runs argv tsv projection" '@tsv' "$argv"

# --- list-runs: lookback filter drops old runs ---
output=$(GH="$stub_query/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=0 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs lookback-0 exit" 0 "$code"
assert_not_contains "list-runs lookback-0 drops old" "branch-old" "$output"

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
make_stub_gh "$stub_bad_date" "111	PR Verifier	not-a-date	branch-a
222	Greetings	2026-12-05T02:01:11Z	branch-b
" 0
output=$(GH="$stub_bad_date/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs bad-date exit" 0 "$code"
assert_not_contains "list-runs bad-date skipped" "not-a-date" "$output"
assert_contains "list-runs bad-date keeps parseable" $'222\tGreetings\t2026-12-05T02:01:11Z\tbranch-b' "$output"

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

# --- patrol-body: base case with runs and a patrol URL ---
input=$'111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a\n112\tGreetings\t2026-12-05T02:01:11Z\tbranch-a\n113\tAI Fix with Copilot\t2026-12-05T01:30:58Z\tbranch-b\n'
output=$(printf '%s\n' "$input" | NOW="2026-12-05 04:00 UTC" \
  LOOKBACK_HOURS=26 REPOSITORY="kubestellar/console-marketplace" \
  PATROL_RUN_URL="https://github.com/kubestellar/console-marketplace/actions/runs/999" \
  "$SCRIPT" patrol-body 2>&1)
code=$?
assert_exit_code "patrol-body base exit" 0 "$code"
assert_contains "patrol-body heading" '## pull_request_target startup_failure burst' "$output"
assert_contains "patrol-body lookback line" 'in the last 26 hours' "$output"
assert_contains "patrol-body repository row" '| **Repository** | `kubestellar/console-marketplace` |' "$output"
assert_contains "patrol-body detected row" '| **Detected** | 2026-12-05 04:00 UTC |' "$output"
assert_contains "patrol-body patrol-run row" '| **Patrol run** | https://github.com/kubestellar/console-marketplace/actions/runs/999 |' "$output"
assert_contains "patrol-body run link" '[111](https://github.com/kubestellar/console-marketplace/actions/runs/111)' "$output"
assert_contains "patrol-body run row branch" '`branch-a`' "$output"
assert_contains "patrol-body counts" '**3 run(s) across 2 branch(es).**' "$output"
assert_contains "patrol-body runbook link" 'runbooks/scheduled-scan-alert-gap.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows' "$output"
assert_contains "patrol-body footer" 'automatically created by the startup-failure patrol workflow' "$output"

# --- patrol-body: empty input renders zero counts, no broken table ---
output=$(printf '' | NOW="2026-12-05 04:00 UTC" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" patrol-body 2>&1)
code=$?
assert_exit_code "patrol-body empty exit" 0 "$code"
assert_contains "patrol-body empty counts" '**0 run(s) across 0 branch(es).**' "$output"
assert_not_contains "patrol-body empty no table header" '| Run | Workflow |' "$output"

# --- patrol-body: hostile branch/workflow fields are escaped ---
# head_branch comes from a PR's source branch, chosen freely by an
# outside PR author; the workflow name is repo-maintained but
# untrusted. Unescaped, either would break the inline-code span, split
# the table row and plant live link syntax in the auto-filed issue.
hostile_input=$'111\tPR Verifier\t2026-12-05T02:01:12Z\tev`il|[b](https://evil.example/x)&<i>\n112\tGr`eetings | [x](y)\t2026-12-05T02:01:11Z\tplain-branch\n'
output=$(printf '%s' "$hostile_input" | NOW="2026-12-05 04:00 UTC" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" patrol-body 2>&1)
code=$?
assert_exit_code "patrol-body hostile exit" 0 "$code"
# the branch cell stays inside one inline-code span, one table row
assert_contains "patrol-body hostile branch escaped" '`ev&#96;il\|&#91;b&#93;(https://evil.example/x)&amp;&lt;i&gt;`' "$output"
# the workflow-name cell is escaped too
assert_contains "patrol-body hostile workflow escaped" '| Gr&#96;eetings \| &#91;x&#93;(y) |' "$output"
# benign branch names render byte-identically
assert_contains "patrol-body benign branch unchanged" '`plain-branch`' "$output"
# no live markdown link syntax survives outside the patrol's own links:
# the escaped row must not contain an unescaped [b]( run link
assert_not_contains "patrol-body hostile no live link" '[b](https://evil.example/x)' "$output"
# the pipe in the branch name cannot split the row: the escaped form
# keeps the row's trailing backtick-delimited cell
assert_not_contains "patrol-body hostile no raw pipe in code span" '`ev`il' "$output"

# --- patrol-body: missing REPOSITORY ---
output=$(printf '' | "$SCRIPT" patrol-body 2>&1)
code=$?
assert_exit_code "patrol-body missing env exit" 1 "$code"
assert_contains "patrol-body missing env message" 'missing required env var REPOSITORY' "$output"

# --- error contract: unknown mode and no mode ---
output=$("$SCRIPT" bogus-mode 2>&1)
code=$?
assert_exit_code "unknown mode exit" 1 "$code"
assert_contains "unknown mode message" "unknown mode 'bogus-mode'" "$output"

output=$("$SCRIPT" 2>&1)
code=$?
assert_exit_code "no mode exit" 1 "$code"
assert_contains "no mode message" "unknown mode ''" "$output"

echo
echo "==================================="
echo "PASS: $PASS   FAIL: $FAIL"
if [ "$FAIL" -gt 0 ]; then
  printf '  - %s\n' "${FAILURES[@]}" >&2
  exit 1
fi

