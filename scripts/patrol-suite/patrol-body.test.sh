# patrol-body section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- patrol-body: base case with runs and a patrol URL ---
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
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
assert_contains "patrol-body runbook link" 'runbooks/scheduled-scan-alert-gap/incident-class.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows' "$output"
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
