# check-liveness section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- check-liveness: stub shape ---
# make_liveness_gh <dir> <answers_file>
# Writes a fake `gh` that serves the newest-run created_at for each
# workflow FILE from <answers_file>: one `file<TAB>created_at` line
# per workflow (an empty created_at means zero runs ever). Each call's
# argv is recorded to $dir/gh.argv.<n> so the query shape (file key,
# per_page=1) is assertable. Anything but `gh api` is an error, same
# contract as make_stub_gh.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
make_liveness_gh() {
  local dir="$1" answers="$2"
  mkdir -p "$dir"
  {
    printf '#!/usr/bin/env bash\n'
    printf "dir='%s'\n" "$dir"
    cat <<'STUB'
n=$(ls "$dir" 2>/dev/null | grep -c '^gh\.argv\.' || true)
n=$((n + 1))
printf '%s\n' "$*" > "$dir/gh.argv.$n"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
key="$(printf '%s\n' "$*" | sed -n 's|.*/actions/workflows/\([^/]*\)/runs.*|\1|p')"
answer="$(awk -F '\t' -v k="$key" '$1 == k { print $2 }' "$dir/answers.tsv")"
if [ "$(printf '%s\n' "$*" | grep -c 'actions/workflows/')" -eq 0 ] || [ -z "$key" ]; then
  echo "unexpected gh api path (not a per-workflow runs query): $*" >&2
  exit 99
fi
printf '%s' "$answer"
exit 0
STUB
  } > "$dir/gh"
  chmod +x "$dir/gh"
  cp "$answers" "$dir/answers.tsv"
}

# A fixed "now" so the age math is deterministic: everything below is
# measured against 2026-12-07 06:00 UTC. Fresh daily = 5h old; late
# daily = 72h old (limit 60h); fresh weekly = 100h old; late weekly =
# 250h old (limit 204h); the patrol entry has zero runs (the state it
# sat in between its landing and its first cron).
LIVENESS_NOW="2026-12-07 06:00 UTC"

# --- check-liveness: clean window (fresh dailies and weeklies) ---
stub_fresh="$work_dir/stub_fresh"
cat > "$work_dir/answers_fresh.tsv" <<'ANSWERS'
stale.yml	2026-12-07T01:00:00Z
marketplace-auto-qa.yml	2026-12-06T06:16:38Z
console-registry-drift.yml	2026-12-06T07:05:09Z
console-render-smoke.yml	2026-12-07T01:44:16Z
startup-failure-patrol.yml	2026-12-07T05:50:00Z
fuzz.yml	2026-12-03T03:00:00Z
codeql.yml	2026-12-03T04:00:00Z
scorecard.yml	2026-12-03T06:00:00Z
ANSWERS
make_liveness_gh "$stub_fresh" "$work_dir/answers_fresh.tsv"
output=$(GH="$stub_fresh/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="$LIVENESS_NOW" "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness clean exit" 0 "$code"
assert_not_contains "check-liveness clean no late line" "is " "$output"
if [ -n "$(printf '%s\n' "$output" | grep -v '^\s*$')" ]; then
  record_fail "check-liveness clean empty stdout" "a clean window must print nothing, got: $output"
else
  record_pass "check-liveness clean empty stdout"
fi
# exactly one query per watched workflow, eight of them
query_count=0
for f in "$stub_fresh"/gh.argv.*; do
  [ -e "$f" ] && query_count=$((query_count + 1))
done
if [ "$query_count" -ne 8 ]; then
  record_fail "check-liveness queries every watched workflow" \
    "expected 8 per-workflow queries (one per watch-table row), got $query_count"
else
  record_pass "check-liveness queries every watched workflow"
fi
# the query shape: keyed by workflow FILE (a display-name path 404s,
# verified live when this landed) and per_page=1 (only the newest run
# is the signal)
first_liveness_argv="$(cat "$stub_fresh/gh.argv.1")"
assert_contains "check-liveness argv workflow-file key" "actions/workflows/stale.yml/runs" "$first_liveness_argv"
assert_contains "check-liveness argv per_page=1" "per_page=1" "$first_liveness_argv"
assert_contains "check-liveness argv newest-run projection" '.workflow_runs[0].created_at' "$first_liveness_argv"

# --- check-liveness: late daily, late weekly, and zero-runs patrol ---
stub_late="$work_dir/stub_late"
cat > "$work_dir/answers_late.tsv" <<'ANSWERS'
stale.yml	2026-12-07T01:00:00Z
marketplace-auto-qa.yml	2026-12-04T06:16:38Z
console-registry-drift.yml	2026-12-06T07:05:09Z
console-render-smoke.yml	2026-12-07T01:44:16Z
startup-failure-patrol.yml
fuzz.yml	2026-12-03T03:00:00Z
codeql.yml	2026-11-27T04:00:00Z
scorecard.yml	2026-12-03T06:00:00Z
ANSWERS
make_liveness_gh "$stub_late" "$work_dir/answers_late.tsv"
output=$(GH="$stub_late/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="$LIVENESS_NOW" PATROL_RUN_URL="https://github.com/kubestellar/console-marketplace/actions/runs/999" \
  "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness late exit" 0 "$code"
# the header block opens the output (a reader landing on the auto-filed
# issue needs the class explanation, not just the alarm)
assert_contains "check-liveness heading" '## Scheduled workflow not running (liveness)' "$output"
assert_contains "check-liveness header repository row" '| **Repository** | `kubestellar/console-marketplace` |' "$output"
assert_contains "check-liveness header detected row" '| **Detected** | 2026-12-07 06:00 UTC |' "$output"
assert_contains "check-liveness header patrol-run row" '| **Patrol run** | https://github.com/kubestellar/console-marketplace/actions/runs/999 |' "$output"
# the late daily: Marketplace Auto-QA's newest run 2026-12-04T06:16:38Z
# is 71h old at 2026-12-07 06:00 UTC, past the 60h (24h + 36h) limit
assert_contains "check-liveness late daily line" '- `Marketplace Auto-QA` (`marketplace-auto-qa.yml`): newest run 2026-12-04T06:16:38Z is 71h old (limit 60h = 24h period + 36h grace)' "$output"
# the late weekly: CodeQL's newest run 2026-11-27T04:00:00Z is 242h
# old, past the 204h (168h + 36h) limit - the weekly limit must not be
# read as the daily one
assert_contains "check-liveness late weekly line" '- `CodeQL Analysis` (`codeql.yml`): newest run 2026-11-27T04:00:00Z is 242h old (limit 204h = 168h period + 36h grace)' "$output"
# the zero-runs workflow reads as never-executed, not as a parse error
assert_contains "check-liveness zero-runs line" '- `Startup Failure Patrol` (`startup-failure-patrol.yml`): **no runs found** (never executed; expected only between its landing and its first cron)' "$output"
# a fresh daily and a fresh weekly stay silent
assert_not_contains "check-liveness fresh daily silent" '`Stale Issues`' "$output"
assert_not_contains "check-liveness fresh weekly silent" '`JSON Fuzzing`' "$output"
# exactly three late lines (the auto-qa, codeql and patrol entries)
late_lines="$(printf '%s\n' "$output" | grep -c '^- ' || true)"
if [ "$late_lines" -ne 3 ]; then
  record_fail "check-liveness late line count" \
    "expected exactly 3 late lines (auto-qa, codeql, patrol), got $late_lines"
else
  record_pass "check-liveness late line count"
fi

# --- check-liveness: a boundary run exactly at the limit is late ---
# The limit is inclusive (>=): a workflow whose newest run is exactly
# period + grace old has already missed its next scheduled slot, which
# is the definition of late. 60h-old daily at the fixed now.
stub_boundary="$work_dir/stub_boundary"
cat > "$work_dir/answers_boundary.tsv" <<'ANSWERS'
stale.yml	2026-12-04T18:00:00Z
marketplace-auto-qa.yml	2026-12-07T05:00:00Z
console-registry-drift.yml	2026-12-07T05:00:00Z
console-render-smoke.yml	2026-12-07T05:00:00Z
startup-failure-patrol.yml	2026-12-07T05:50:00Z
fuzz.yml	2026-12-07T05:00:00Z
codeql.yml	2026-12-07T05:00:00Z
scorecard.yml	2026-12-07T05:00:00Z
ANSWERS
make_liveness_gh "$stub_boundary" "$work_dir/answers_boundary.tsv"
output=$(GH="$stub_boundary/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="$LIVENESS_NOW" "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness boundary exit" 0 "$code"
assert_contains "check-liveness boundary line is late" '- `Stale Issues` (`stale.yml`): newest run 2026-12-04T18:00:00Z is 60h old (limit 60h = 24h period + 36h grace)' "$output"

# --- check-liveness: a failed query is exit 1, never a false all-clear ---
stub_liveness_fail="$work_dir/stub_liveness_fail"
cat > "$work_dir/answers_fail.tsv" <<'ANSWERS'
stale.yml	2026-12-07T01:00:00Z
ANSWERS
make_liveness_gh "$stub_liveness_fail" "$work_dir/answers_fail.tsv"
# rewrite the stub's gh to always fail after recording argv
cat > "$stub_liveness_fail/gh" <<'FAILSTUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_liveness_fail_dir_placeholder/gh.argv.1"
echo "gh: Not Found (HTTP 404)" >&2
exit 1
FAILSTUB
sed -i "s|stub_liveness_fail_dir_placeholder|$stub_liveness_fail|" "$stub_liveness_fail/gh"
chmod +x "$stub_liveness_fail/gh"
output=$(GH="$stub_liveness_fail/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="$LIVENESS_NOW" "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness failed-query exit" 1 "$code"
assert_contains "check-liveness failed-query diagnostic" "gh api failed for workflow=stale.yml" "$output"

# --- check-liveness: missing REPOSITORY ---
output=$(GH="$stub_fresh/gh" NOW="$LIVENESS_NOW" "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness missing env exit" 1 "$code"
assert_contains "check-liveness missing env message" 'missing required env var REPOSITORY' "$output"
