# badge-ratchet section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- badge-ratchet (issue #1334, the retired-workflow badge ratchet) ---
# The owner ruling's shape ("record the baseline now, fail only on
# increases, warning-only for one release then enforce"): the mode
# counts the retired Unit Tests workflow's failure-conclusion runs
# (the red-run census the badge summarizes) and compares it against
# the committed baseline. The stub gh records argv to gh.argv so the
# query shape is assertable; the TSV parameter it prints is the raw
# total_count the mode must parse.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
stub_badge="$work_dir/stub_badge"
make_stub_gh "$stub_badge" "1" 0
output=$(GH="$stub_badge/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
# b1/b2: the recorded state passes - a count AT the baseline is the
# debt the ratchet carries (the jscpd-baseline shape), and the record
# line names both halves of the comparison.
assert_exit_code "badge-ratchet at-baseline exit" 0 "$code"
assert_contains "badge-ratchet at-baseline count line" "red_runs=1" "$output"
assert_contains "badge-ratchet at-baseline summary record" "BADGE_RATCHET_SUMMARY:" "$output"
assert_contains "badge-ratchet at-baseline record names the baseline" '"baseline":"1"' "$output"
assert_contains "badge-ratchet at-baseline record names the workflow" '"workflow":"unit-tests.yml"' "$output"

argv="$(cat "$stub_badge/gh.argv")"
# b3: the query must key on the retired workflow's runs endpoint with
# the failure status filter and the server-computed total_count shape
# (per_page=1 is the ceiling bypass, the stuck-queued-count shape).
assert_contains "badge-ratchet argv api endpoint" "repos/kubestellar/console-marketplace/actions/workflows/unit-tests.yml/runs?status=failure" "$argv"
assert_contains "badge-ratchet argv page size" "per_page=1" "$argv"
assert_contains "badge-ratchet argv reads total_count" '.total_count' "$argv"

# b4: a count BELOW the baseline (the post-dispatch state: a passing
# run recorded, zero failures left) is a ratchet-down notice, exit 0 -
# the ratchet never fails on decreases.
stub_badge_below="$work_dir/stub_badge_below"
make_stub_gh "$stub_badge_below" "0" 0
output=$(GH="$stub_badge_below/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet below-baseline exit" 0 "$code"
assert_contains "badge-ratchet below-baseline count line" "red_runs=0" "$output"
assert_contains "badge-ratchet below-baseline info record" '"level":"info"' "$output"

# b5: an INCREASE with the grace period open
# (BADGE_RATCHET_WARNING_ONLY=true) warns and exits 0 - the ruling's
# one-release warning-only window, the #1200 WARNING_ONLY shape. The
# default flipped to enforcement 2026-12-22 (the grace period's
# close is recorded in the detector-classes triage section), so the
# case pins the override arm: the constant is no longer the default
# this stub exercises, and the grace-period behavior stays pinned
# for the override (a by-hand re-run that re-opens it).
stub_badge_up="$work_dir/stub_badge_up"
make_stub_gh "$stub_badge_up" "2" 0
output=$(GH="$stub_badge_up/gh" REPOSITORY="kubestellar/console-marketplace" \
  BADGE_RATCHET_WARNING_ONLY=true "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet increase warning-only exit" 0 "$code"
assert_contains "badge-ratchet increase warning-only count line" "red_runs=2" "$output"
assert_contains "badge-ratchet increase warning-only emits the workflow warning" "::warning::badge-ratchet" "$output"
assert_contains "badge-ratchet increase warning-only names the ratchet" "issue #1334" "$output"
assert_contains "badge-ratchet increase warning-only record carries the grace state" '"warning_only":"true"' "$output"
assert_contains "badge-ratchet increase warning-only record is warning level" '"level":"warning"' "$output"
assert_contains "badge-ratchet increase warning-only names the maintainer dispatch" "gh workflow run unit-tests.yml" "$output"

# b5b: the same increase under the flipped DEFAULT (no override)
# exits 1 - the enforcement flip's own regression arm, proving the
# committed constant's state and not just the override path. This is
# the arm that fails if BADGE_RATCHET_WARNING_ONLY_DEFAULT is ever
# silently re-opened to true.
output=$(GH="$stub_badge_up/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet increase default-enforced exit" 1 "$code"
assert_contains "badge-ratchet increase default-enforced count line" "red_runs=2" "$output"
assert_contains "badge-ratchet increase default-enforced record carries the flipped state" '"warning_only":"false"' "$output"
assert_contains "badge-ratchet increase default-enforced record is error level" '"level":"error"' "$output"

# b6: the enforcement flip - the same increase with
# BADGE_RATCHET_WARNING_ONLY=false exits 1 (the flip is one line, and
# these same cases must hold on both sides of it).
output=$(GH="$stub_badge_up/gh" REPOSITORY="kubestellar/console-marketplace" \
  BADGE_RATCHET_WARNING_ONLY=false "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet increase enforced exit" 1 "$code"
assert_contains "badge-ratchet increase enforced diagnostic" "increased: 2 > baseline 1" "$output"
assert_contains "badge-ratchet increase enforced record is error level" '"level":"error"' "$output"
assert_contains "badge-ratchet increase enforced record carries the flipped state" '"warning_only":"false"' "$output"

# b7: a failed query is fatal, prints NO count line, and the
# diagnostic names the repo, the workflow and the status filter.
stub_badge_dead="$work_dir/stub_badge_dead"
make_stub_gh "$stub_badge_dead" "gh: authentication failed" 1
output=$(GH="$stub_badge_dead/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet failed-query exit" 1 "$code"
assert_contains "badge-ratchet failed-query diagnostic names the repo" "repo=kubestellar/console-marketplace" "$output"
assert_contains "badge-ratchet failed-query diagnostic names the workflow" "workflow=unit-tests.yml" "$output"
assert_contains "badge-ratchet failed-query diagnostic names the status filter" "status=failure" "$output"
assert_not_contains "badge-ratchet failed-query prints no count line" "red_runs=" "$output"

# b8: an unparsable total_count (null, non-numeric) is fatal, never a
# count - a corrupt response must not read as an at-baseline pass.
stub_badge_badjson="$work_dir/stub_badge_badjson"
make_stub_gh "$stub_badge_badjson" "null" 0
output=$(GH="$stub_badge_badjson/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet unparsable-total exit" 1 "$code"
assert_contains "badge-ratchet unparsable-total diagnostic" "unparsable total_count" "$output"
assert_not_contains "badge-ratchet unparsable-total prints no count line" "red_runs=" "$output"

# b9: a non-numeric BADGE_RATCHET_BASELINE refuses loudly instead of
# letting the integer comparison fail into a false verdict (the
# malformed-STUCK_THRESHOLD_HOURS refusal shape).
output=$(GH="$stub_badge/gh" REPOSITORY="kubestellar/console-marketplace" \
  BADGE_RATCHET_BASELINE="one" "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet non-numeric-baseline exit" 1 "$code"
assert_contains "badge-ratchet non-numeric-baseline message" "BADGE_RATCHET_BASELINE must be a non-negative integer" "$output"
assert_not_contains "badge-ratchet non-numeric-baseline prints no count line" "red_runs=" "$output"

# b10: missing REPOSITORY is the required-env-var refusal.
output=$(GH="$stub_badge/gh" "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet missing-env exit" 1 "$code"
assert_contains "badge-ratchet missing-env message" "missing required env var REPOSITORY" "$output"

# b11: the baseline override reaches the comparison - the same stub
# census (2) that warns at the default baseline 1 passes when the
# baseline is carried to 2, proving the env var is read and the
# comparison is against the carried value, not the default.
output=$(GH="$stub_badge_up/gh" REPOSITORY="kubestellar/console-marketplace" \
  BADGE_RATCHET_BASELINE=2 "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet baseline-override exit" 0 "$code"
assert_contains "badge-ratchet baseline override reaches the comparison" \
  '"baseline":"2"' "$output"
