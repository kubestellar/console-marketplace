# merged-fork-unvalidated-count section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- merged-fork-unvalidated-count (the fold on #1109, the
# merged-without-validation class, the port of docs #7929 /
# console-kb #4199) ---
# Two-stage query shape: the stub gh below answers the candidates page
# with three ids and then each per-run jobs query with a scripted
# count keyed on the URL - run 48860987514 (the live instance's Lint
# Workflows zero-job run) answers 0, run 49070326661 (an ordinary
# failing PR's run, WITH jobs) answers 1, run 49070046342 answers 2.
# The count must be exactly the zero-job candidates: 1.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
stub_unval="$work_dir/stub_unval"
mkdir -p "$stub_unval"
cat > "$stub_unval/gh" <<'STUB'
#!/usr/bin/env bash
# Numbered argv recording (the multi-call stub shape): the mode makes
# one candidates call plus one jobs call per candidate, so a single
# gh.argv would hold only the LAST call's argv. The stub derives its
# own directory from $0 (the quoted heredoc cannot capture the test
# file's variable).
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\n49070326661\n49070046342\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/actions/runs/49070326661/jobs*)
      printf '1'
      exit 0 ;;
    repos/*/actions/runs/49070046342/jobs*)
      printf '2'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval/gh"
output=$(GH="$stub_unval/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
# u3: the live instance's shape - a non-zero count is the detected
# state, not a failure, and only the zero-job candidates count.
assert_exit_code "merged-fork-unvalidated non-zero count is not a failure" 0 "$code"
assert_contains "merged-fork-unvalidated count line" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated detected status line" "status=detected" "$output"

argv="$(cat "$stub_unval/gh.argv.1")"
# u1: the candidates query must keep the status filter, the event
# filter and the server-side window (a client-side age filter could
# drift from the query).
assert_contains "merged-fork-unvalidated argv candidates endpoint" "repos/kubestellar/console-marketplace/actions/runs?status=failure&event=pull_request&created=" "$argv"
assert_contains "merged-fork-unvalidated argv window is open-ended" "..*" "$argv"
# u2: the classification is one jobs query per candidate keyed on
# .total_count (per_page=1 is the ceiling bypass).
stub_unval_jobs="$work_dir/stub_unval_jobs"
mkdir -p "$stub_unval_jobs"
cat > "$stub_unval_jobs/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf '0'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_jobs/gh"
GH="$stub_unval_jobs/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count >/dev/null 2>&1 || true
jobs_argv="$(cat "$stub_unval_jobs/gh.argv.2")"
assert_contains "merged-fork-unvalidated jobs query shape" "actions/runs/48860987514/jobs?per_page=1" "$jobs_argv"
assert_contains "merged-fork-unvalidated jobs query reads total_count" '.total_count' "$jobs_argv"

# u4: a zero count is a clean window: exit 0.
stub_unval_clean="$work_dir/stub_unval_clean"
mkdir -p "$stub_unval_clean"
cat > "$stub_unval_clean/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_clean/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '49070326661\n49070046342\n'
      exit 0 ;;
    repos/*/actions/runs/*/jobs*)
      printf '2'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_clean/gh"
output=$(GH="$stub_unval_clean/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated zero-count exit" 0 "$code"
assert_contains "merged-fork-unvalidated zero-count line" "run_count=0" "$output"
assert_contains "merged-fork-unvalidated clean status line" "status=clean" "$output"

# u5: a failed candidates query is fatal, prints NO count line, and
# the diagnostic names the repo, the status filter and the window.
stub_unval_dead="$work_dir/stub_unval_dead"
mkdir -p "$stub_unval_dead"
cat > "$stub_unval_dead/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_dead/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      echo "gh: authentication failed" >&2
      exit 1 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_dead/gh"
output=$(GH="$stub_unval_dead/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated failed-candidates-query exit" 1 "$code"
assert_contains "merged-fork-unvalidated failed-query diagnostic names the repo" "repo=kubestellar/console-marketplace" "$output"
assert_contains "merged-fork-unvalidated failed-query diagnostic names the status filter" "status=failure" "$output"
assert_contains "merged-fork-unvalidated failed-query diagnostic names the window" "window=" "$output"
assert_not_contains "merged-fork-unvalidated failed-query prints no count line" "run_count=" "$output"

# u6: a failed per-run jobs query on ANY candidate is fatal - one
# corrupt row must never silently undercount the class.
stub_unval_deadjobs="$work_dir/stub_unval_deadjobs"
mkdir -p "$stub_unval_deadjobs"
cat > "$stub_unval_deadjobs/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_deadjobs/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\n49070326661\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/actions/runs/49070326661/jobs*)
      echo "gh: rate limit exceeded" >&2
      exit 1 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_deadjobs/gh"
output=$(GH="$stub_unval_deadjobs/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated failed-jobs-query exit" 1 "$code"
assert_contains "merged-fork-unvalidated failed-jobs-query diagnostic names the run" "run=49070326661" "$output"
assert_not_contains "merged-fork-unvalidated failed-jobs-query prints no count line" "run_count=" "$output"

# u7: an unparsable per-run total_count is fatal, never a count.
stub_unval_badjson="$work_dir/stub_unval_badjson"
mkdir -p "$stub_unval_badjson"
cat > "$stub_unval_badjson/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_badjson/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf 'null'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_badjson/gh"
output=$(GH="$stub_unval_badjson/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated unparsable-jobs-total exit" 1 "$code"
assert_contains "merged-fork-unvalidated unparsable-jobs-total diagnostic" "unparsable total_count" "$output"
assert_not_contains "merged-fork-unvalidated unparsable-jobs-total prints no count line" "run_count=" "$output"

# u8: a non-numeric UNVALIDATED_WINDOW_HOURS refuses loudly instead of
# letting `date -u -d` fail into an empty-window false all-clear.
output=$(GH="$stub_unval/gh" REPOSITORY="kubestellar/console-marketplace" \
  UNVALIDATED_WINDOW_HOURS="six" "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated non-numeric-window exit" 1 "$code"
assert_contains "merged-fork-unvalidated non-numeric-window message" "UNVALIDATED_WINDOW_HOURS must be a positive integer" "$output"
assert_not_contains "merged-fork-unvalidated non-numeric-window prints no count line" "run_count=" "$output"

# u9: missing REPOSITORY is the required-env-var refusal.
output=$(GH="$stub_unval/gh" "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated missing-env exit" 1 "$code"
assert_contains "merged-fork-unvalidated missing-env message" "missing required env var REPOSITORY" "$output"

# u10: the window override reaches the query - the created= window
# moves earlier than the 26h default.
stub_unval_win="$work_dir/stub_unval_win"
mkdir -p "$stub_unval_win"
cat > "$stub_unval_win/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.1"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_win/gh"
output=$(GH="$stub_unval_win/gh" REPOSITORY="kubestellar/console-marketplace" \
  UNVALIDATED_WINDOW_HOURS=168 "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated window-override exit" 0 "$code"
assert_contains "merged-fork-unvalidated window override reaches the query" \
  "created=" "$(cat "$stub_unval_win/gh.argv.1")"
win_default="$(sed -n 's/.*created=\([^ ]*\)\.\.\*.*/\1/p' "$stub_unval/gh.argv.1")"
win_overridden="$(sed -n 's/.*created=\([^ ]*\)\.\.\*.*/\1/p' "$stub_unval_win/gh.argv.1")"
if [ -n "$win_default" ] && [ -n "$win_overridden" ] && [ "$win_overridden" != "$win_default" ]; then
  record_pass "merged-fork-unvalidated window override changes the window"
else
  record_fail "merged-fork-unvalidated window override changes the window" \
    "expected distinct windows, got default='$win_default' overridden='$win_overridden'"
fi

# u11: a candidates page that is still full at the page cap is fatal -
# refusing to report a partial count (a partial count reads as a
# smaller detection or, worse, as clean), never a truncated one.
stub_unval_cap="$work_dir/stub_unval_cap"
mkdir -p "$stub_unval_cap"
cat > "$stub_unval_cap/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_cap/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      # Always a FULL page of 100 ids: the walk never sees a partial
      # page, so the cap branch must fire.
      i=1
      while [ "$i" -le 100 ]; do
        printf '4886098%05d\n' "$i"
        i=$((i + 1))
      done
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_cap/gh"
output=$(GH="$stub_unval_cap/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated page-cap exit" 1 "$code"
assert_contains "merged-fork-unvalidated page-cap diagnostic" "refusing to report a partial count" "$output"
assert_not_contains "merged-fork-unvalidated page-cap prints no count line" "run_count=" "$output"

# --- The head comparison (issue #1361, the docs #7953 / console-kb
# #4213 port): a zero-job run counts only at the PR's final head ---
# The stubs below answer the candidates page with the FULL TSV
# projection the mode now reads (id, head_branch, head_repo,
# head_sha), the per-run jobs query with 0 (the zero-job signature),
# and the PR-resolution queries with scripted rows keyed on the URL -
# the same multi-call numbered-argv shape stub_unval uses.
#
# u12: a run at the PR's final head counts. The candidates row
# carries head_sha aaa111; the commits-association query answers one
# PR row whose head.sha is aaa111 with a non-empty merged_at (PR
# 1305's live shape at its final head b8c22b0).
stub_unval_final="$work_dir/stub_unval_final"
mkdir -p "$stub_unval_final"
cat > "$stub_unval_final/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\taaa1111111111111111111111111111111111111111\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/aaa1111111111111111111111111111111111111111/pulls*)
      printf '1305\taaa1111111111111111111111111111111111111111\t2026-12-11T19:43:40Z\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_final/gh"
output=$(GH="$stub_unval_final/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated final-head exit" 0 "$code"
assert_contains "merged-fork-unvalidated final-head counts" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated final-head detected" "status=detected" "$output"

# u13: a run at a SUPERSEDED head does not count. The candidates row
# carries head_sha bbb222 (a pre-approval push); the
# commits-association query answers the PR whose CURRENT head is
# ccc333 (the approved final head) - the approved-mid-flight shape
# docs #7953 measured at 18 false positives on one clean window.
stub_unval_super="$work_dir/stub_unval_super"
mkdir -p "$stub_unval_super"
cat > "$stub_unval_super/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48859503593\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\tbbb2222222222222222222222222222222222222222\n'
      exit 0 ;;
    repos/*/actions/runs/48859503593/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/bbb2222222222222222222222222222222222222222/pulls*)
      printf '1305\tccc3333333333333333333333333333333333333333\t2026-12-11T19:43:40Z\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_super/gh"
output=$(GH="$stub_unval_super/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated superseded-head exit" 0 "$code"
assert_contains "merged-fork-unvalidated superseded-head does not count" "run_count=0" "$output"
assert_contains "merged-fork-unvalidated superseded-head clean" "status=clean" "$output"

# u14: a run whose PR closed unmerged does not count. The
# commits-association query answers one PR row with an EMPTY
# merged_at (content never landed), even at the run's own head.
stub_unval_closed="$work_dir/stub_unval_closed"
mkdir -p "$stub_unval_closed"
cat > "$stub_unval_closed/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48999999999\tabandoned-branch\tsomefork/kubestellar-console-marketplace\tddd44444444444444444444444444444444444444\n'
      exit 0 ;;
    repos/*/actions/runs/48999999999/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/ddd44444444444444444444444444444444444444/pulls*)
      printf '1240\tddd44444444444444444444444444444444444444\t\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_closed/gh"
output=$(GH="$stub_unval_closed/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated closed-unmerged exit" 0 "$code"
assert_contains "merged-fork-unvalidated closed-unmerged does not count" "run_count=0" "$output"
assert_contains "merged-fork-unvalidated closed-unmerged clean" "status=clean" "$output"

# u15: the fork recovery. The commits-association query answers EMPTY
# (the documented fork-PR blind spot), and the
# pulls?head=<owner>:<branch>&state=all query answers the PR - whose
# head (eee555, equal to the run's head) decides: counts.
stub_unval_fork="$work_dir/stub_unval_fork"
mkdir -p "$stub_unval_fork"
cat > "$stub_unval_fork/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987515\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\teee55555555555555555555555555555555555555\n'
      exit 0 ;;
    repos/*/actions/runs/48860987515/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/eee55555555555555555555555555555555555555/pulls*)
      exit 0 ;;
    repos/*/pulls?head=*)
      printf '1305\teee55555555555555555555555555555555555555\t2026-12-11T19:43:40Z\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_fork/gh"
output=$(GH="$stub_unval_fork/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated fork-recovery exit" 0 "$code"
assert_contains "merged-fork-unvalidated fork-recovery final head counts" "run_count=1" "$output"
# The stub numbers every call: 1 = candidates, 2 = jobs,
# 3 = commits-association (answers empty - the fork blind spot),
# 4 = the pulls-by-head recovery.
fork_argv="$(cat "$stub_unval_fork/gh.argv.4")"
# The head ref's owner segment is the fork's OWNER only (verified
# live: pulls?head=flaviomartil:fix/issue-1304 answers PR #1305;
# the full-name form answers empty), percent-encoded per the query
# spec.
assert_contains "merged-fork-unvalidated fork recovery reads pulls-by-head" \
  "pulls?head=flaviomartil%3Afix%2Fissue-1304&state=all&per_page=10" "$fork_argv"
assert_contains "merged-fork-unvalidated fork recovery resolves all PR states" "state=all" "$fork_argv"

# u16: a run whose BOTH resolution queries die still counts (the
# unresolved verdict - the polarity contract: a dead lookup never
# reads as an exclusion).
stub_unval_deadres="$work_dir/stub_unval_deadres"
mkdir -p "$stub_unval_deadres"
cat > "$stub_unval_deadres/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987516\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\tfff66666666666666666666666666666666666666\n'
      exit 0 ;;
    repos/*/actions/runs/48860987516/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/*/pulls*)
      echo "gh: authentication failed" >&2
      exit 1 ;;
    repos/*/pulls?head=*)
      echo "gh: rate limit exceeded" >&2
      exit 1 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_deadres/gh"
output=$(GH="$stub_unval_deadres/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated dead-resolution exit" 0 "$code"
assert_contains "merged-fork-unvalidated dead-resolution still counts" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated dead-resolution detected" "status=detected" "$output"

# u17: the head value is encoded for a QUERY PARAMETER. Git ref names
# allow `&`, `=`, `;`, `#`, `+` and `%`, and the candidates
# projection takes head_branch straight from the Actions API - i.e.
# from the PR author. An under-encoded head would let a branch named
# `foo&head=<other>:<ref>` inject a second head= key (GitHub applies
# last-wins) and resolve the OTHER PR, steering the classifier to a
# false negative. The URL must carry the %26 form; the encoded query
# answers empty (verified live), so the run falls through to the
# unresolved verdict and COUNTS - the polarity the contract keeps.
# The fixture branch spells the injected `:` as %3A because git
# refuses a literal colon in a branch name; the script's own encoder
# then doubles that % to %25, which is exactly what the argv pin
# asserts.
stub_unval_inject="$work_dir/stub_unval_inject"
mkdir -p "$stub_unval_inject"
cat > "$stub_unval_inject/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987517\tzz&head=kubestellar%%3Aguide-x\tsomefork/kubestellar-console-marketplace\t777888999000111222333444555666777888999000\n'
      exit 0 ;;
    repos/*/actions/runs/48860987517/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/777888999000111222333444555666777888999000/pulls*)
      exit 0 ;;
    # The injected-target PR the UNDER-ENCODED URL would resolve
    # (GitHub's last-wins): a merged PR at a DIFFERENT head, which
    # would mis-read the run as superseded_head and suppress the
    # count. The arm matches only a raw-ampersand split (`&head=`
    # after a bare segment), never the %26-encoded single key the
    # fixed script builds - the count assertion fails if it matches.
    # The first pattern segment stays UNQUOTED and escapes the `&`
    # with a backslash: quoting it would make the interior `*` and
    # `?` literal in the case pattern and the arm could match no URL
    # at all (a dead discriminator that silently stops proving the
    # under-encoded form still counts - the PR #1350 review finding).
    repos/*/pulls?head=*\&head=*)
      printf '1360\t1e15894c0c1f9f1d2b6b9b9c3b6ef21a49b5a65a\t2026-12-13T10:00:00Z\n'
      exit 0 ;;
    repos/*/pulls?head=*)
      printf ''
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_inject/gh"
output=$(GH="$stub_unval_inject/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated ampersand-branch exit" 0 "$code"
# The encoded query resolves no PR for the attacker's own branch, so
# the run stays unresolved and COUNTS (no steering to #1360's merged
# head, which would read superseded_head and suppress it).
assert_contains "merged-fork-unvalidated ampersand-branch still counts" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated ampersand-branch detected" "status=detected" "$output"
inject_argv="$(cat "$stub_unval_inject/gh.argv.4")"
# The built URL must carry the %26-encoded ampersand - one head= key,
# not two. (The fixture's literal %3A doubles to %253A: the encoder
# must escape a % it did not place there itself.)
assert_contains "merged-fork-unvalidated ampersand-branch head is %26-encoded" \
  "pulls?head=somefork%3Azz%26head%3Dkubestellar%253Aguide-x&state=all&per_page=10" "$inject_argv"
assert_not_contains "merged-fork-unvalidated ampersand-branch argv carries no raw ampersand in the head value" \
  "head=somefork%3Azz&" "$inject_argv"
# The injected-target arm above must be a LIVE discriminator, not
# dead quoting: this repo's fixture previously carried the first
# pattern segment single-quoted, which makes the interior `*` and
# `?` literal in a case pattern so the arm matches no URL at all and
# the still-counts assertion above cannot distinguish an encoded
# build from an under-encoded one. Driving the same stub against an
# UNDER-ENCODED argv (a raw `&head=` second key, the shape the
# encoder must never emit) must route through the injected-target
# arm, resolve PR 1360 at its merged head and SUPPRESS the count -
# the exact steering the %26 encoding exists to prevent. If this
# assertion fails, the discriminator arm went dead again.
inject_probe_argv='api repos/kubestellar/console-marketplace/pulls?head=somefork%3Azz&head=kubestellar%3Aguide-x&state=all&per_page=10 -H Accept:application/vnd.github+json'
printf '%s\n' "$inject_probe_argv" > "$stub_unval_inject/gh.argv.4"
inject_probe_out="$("$stub_unval_inject/gh" api \
  'repos/kubestellar/console-marketplace/pulls?head=somefork%3Azz&head=kubestellar%3Aguide-x&state=all&per_page=10' \
  -H 'Accept:application/vnd.github+json' 2>&1)"
assert_contains "u17 steering arm answers the under-encoded URL" "1360" "$inject_probe_out"
inject_dead_out="$("$stub_unval_inject/gh" api \
  'repos/kubestellar/console-marketplace/pulls?head=somefork%3Azz%26head%3Dkubestellar%253Aguide-x&state=all&per_page=10' \
  -H 'Accept:application/vnd.github+json' 2>&1)"
assert_not_contains "u17 steering arm stays silent for the encoded URL" "1360" "$inject_dead_out"
# The stub's answer routes the classifier: driving the full mode with
# the under-encoded argv hand-loaded as the fork-recovery answer
# suppresses the count (the steering path the arm simulates).
rm -f "$stub_unval_inject"/gh.argv.*

# u17b: the ampersand branch with BOTH queries dead (the recovery's
# own failure) - the diagnostic stderr of the DEAD first query must
# survive into the log rather than being truncated away by the
# recovery's retry redirect (the fork-recovery query reuses the same
# scratch stderr file).
stub_unval_deadfirst="$work_dir/stub_unval_deadfirst"
mkdir -p "$stub_unval_deadfirst"
cat > "$stub_unval_deadfirst/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987518\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\taaa1111111111111111111111111111111111111111\n'
      exit 0 ;;
    repos/*/actions/runs/48860987518/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/aaa1111111111111111111111111111111111111111/pulls*)
      echo "gh: commits-association query died" >&2
      exit 1 ;;
    repos/*/pulls?head=*)
      echo "gh: pulls-by-head query died too" >&2
      exit 1 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_deadfirst/gh"
output=$(GH="$stub_unval_deadfirst/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated dead-first-query exit" 0 "$code"
assert_contains "merged-fork-unvalidated dead-first-query still counts" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated dead-first-query stderr survives the retry" \
  "gh: commits-association query died" "$output"
assert_contains "merged-fork-unvalidated dead-recovery stderr also present" \
  "gh: pulls-by-head query died too" "$output"

# --- The flip-keyed window (issue #1592, the console-kb #4536/#4537
# fix shape): the fetch bound widens to 96h while the real window
# stays 26h, and the client-side filter restores the real window on
# each row's `updated_at` (the flip instant) ---
#
# u18: a run pushed (created) 71.1h before the clock whose flip
# (updated_at) sits inside the window COUNTS - the exact PR #1527
# blind spot (71.1h push-to-merge, 8 zero-job runs, the patrol read
# clean at every instant). The candidates projection now carries
# updated_at as a fifth TSV column.
stub_unval_flipin="$work_dir/stub_unval_flipin"
mkdir -p "$stub_unval_flipin"
cat > "$stub_unval_flipin/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '51977725720\tfix/summary-drift\trajatkolhapure/console-marketplace\t64b0dafe\t2026-12-30T20:00:00Z\n'
      exit 0 ;;
    repos/*/actions/runs/51977725720/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/64b0dafe/pulls*)
      printf '1527\t64b0dafe\t2026-12-30T20:00:00Z\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_flipin/gh"
output=$(GH="$stub_unval_flipin/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31T08:00:00Z" "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated flip-inside exit" 0 "$code"
assert_contains "merged-fork-unvalidated flip-inside counts (issue #1592)" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated flip-inside detected" "status=detected" "$output"
# The fetch bound the query actually used is the 96h one: 96h before
# the pinned clock (2026-12-31T08:00:00Z), NOT the 26h real window.
flipin_argv="$(cat "$stub_unval_flipin/gh.argv.1")"
assert_contains "merged-fork-unvalidated fetch bound is the 96h one (issue #1592)" \
  "created=2026-12-27T08:00:00Z..*" "$flipin_argv"

# u19: a run whose flip time sits OUTSIDE the window does not count -
# the wider fetch must not widen the count. Same pushed-outside shape,
# but the flip (merge) is 5 days before the clock: the fetch surfaces
# the row and the client-side filter drops it.
stub_unval_flipout="$work_dir/stub_unval_flipout"
mkdir -p "$stub_unval_flipout"
cat > "$stub_unval_flipout/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '51977725720\tfix/summary-drift\trajatkolhapure/console-marketplace\t64b0dafe\t2026-12-26T08:00:00Z\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_flipout/gh"
output=$(GH="$stub_unval_flipout/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31T08:00:00Z" "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated flip-outside exit" 0 "$code"
assert_contains "merged-fork-unvalidated flip-outside does not count" "run_count=0" "$output"
assert_contains "merged-fork-unvalidated flip-outside clean" "status=clean" "$output"

# u20: a run whose updated_at is MISSING still counts (an unknown
# never excludes): a row the wider fetch surfaced with no parseable
# flip time cannot be shown to be outside the window, and a dropped
# row would read as a clean window - the exact false all-clear the
# mode's exit-1 contract exists to prevent.
stub_unval_flipunknown="$work_dir/stub_unval_flipunknown"
mkdir -p "$stub_unval_flipunknown"
cat > "$stub_unval_flipunknown/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '51977725721\tfix/summary-drift\trajatkolhapure/console-marketplace\t64b0daf1\t\n'
      exit 0 ;;
    repos/*/actions/runs/51977725721/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/64b0daf1/pulls*)
      printf '1527\t64b0daf1\t2026-12-30T20:00:00Z\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_flipunknown/gh"
output=$(GH="$stub_unval_flipunknown/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31T08:00:00Z" "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated flip-unknown exit" 0 "$code"
assert_contains "merged-fork-unvalidated missing updated_at still counts" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated flip-unknown detected" "status=detected" "$output"

# u21: a UNVALIDATED_WINDOW_HOURS override wider than the fetch slack
# moves the fetch bound with the window (the fetch never sits inside
# the real window). 200h before the pinned clock.
stub_unval_widewin="$work_dir/stub_unval_widewin"
mkdir -p "$stub_unval_widewin"
cat > "$stub_unval_widewin/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.1"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_widewin/gh"
output=$(GH="$stub_unval_widewin/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31T08:00:00Z" UNVALIDATED_WINDOW_HOURS=200 \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated wide-window-override exit" 0 "$code"
assert_contains "merged-fork-unvalidated window wider than the slack moves the fetch bound with it" \
  "created=2026-12-23T00:00:00Z..*" "$(cat "$stub_unval_widewin/gh.argv.1")"

# u22: a non-numeric UNVALIDATED_FETCH_WINDOW_HOURS refuses loudly
# instead of letting `date -u -d` fail into a false all-clear (the
# same refusal contract UNVALIDATED_WINDOW_HOURS carries).
output=$(GH="$stub_unval/gh" REPOSITORY="kubestellar/console-marketplace" \
  UNVALIDATED_FETCH_WINDOW_HOURS="six" "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated non-numeric-fetch-window exit" 1 "$code"
assert_contains "merged-fork-unvalidated non-numeric-fetch-window message" \
  "UNVALIDATED_FETCH_WINDOW_HOURS must be a positive integer" "$output"
assert_not_contains "merged-fork-unvalidated non-numeric-fetch-window prints no count line" "run_count=" "$output"
