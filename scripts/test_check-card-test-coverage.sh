#!/usr/bin/env bash
# Unit tests for scripts/check-card-test-coverage.sh
#
# The script scans a git diff (BASE...HEAD) for newly added
# web/src/components/cards/<name>/index.tsx files and reports which of them
# have no corresponding test file. It is informational — exit is always 0.
#
# These tests build a temporary git repo per case, stage/commit a "base" tree,
# then add card directories on a "head" commit, and invoke the script with the
# base ref. The script's output (report + gap_count + JSON summary) is asserted.
#
# Hermeticity contract (cases 7/7b, 12, 13): the case repos are isolated
# from the caller's filesystem. Each run points the script's REPORT_PATH at
# the case's own directory (the shared /tmp default filename is only pinned
# in source, never written by the suite); make_case aborts on a failed
# mktemp (an empty case path used to leave the subshell cd a no-op, running
# the case body against the caller's CWD — the live checkout — and
# committing "seed" onto its branch); and every git command and file write
# is scoped to the case dir so TMPDIR nesting inside another repository
# cannot leak into it.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="${SCRIPT_DIR}/check-card-test-coverage.sh"

if [ ! -x "$SCRIPT" ]; then
  chmod +x "$SCRIPT" 2>/dev/null || true
fi
if [ ! -f "$SCRIPT" ]; then
  echo "FAIL: $SCRIPT not found" >&2
  exit 1
fi

PASS=0
FAIL=0
FAILURES=()

record_pass() { PASS=$((PASS + 1)); echo "  ✓ $1"; }
record_fail() { FAIL=$((FAIL + 1)); FAILURES+=("$1: $2"); echo "  ✗ $1 — $2" >&2; }

# make_case NAME creates a temp git repo, echoes its path.
#
# Hermeticity (both halves are load-bearing; the first was observed
# live, committing "seed" onto a real checkout's branch):
#   1. mktemp's failure must be fatal. A failed `mktemp -d` (missing
#      or unwritable $TMPDIR) leaves dir empty, and the old
#      subshell's `cd ""` was a silent no-op that STAYED in the
#      caller's CWD - the live repository, when the suite runs from a
#      checkout. The old body then re-initialized that repo, clobbered
#      its README.md with `echo seed > README.md`, and committed
#      "seed" on the checked-out branch. The empty-path check below
#      catches the failure explicitly instead.
#   2. Every git command runs with -C "$dir" and every file write is
#      an absolute path under "$dir", so a case repo nested inside
#      another repository (mktemp honors $TMPDIR, and a caller can
#      point it anywhere, including inside a repo) cannot leak a
#      command or a write into the outer repo.
make_case() {
  local dir
  dir="$(mktemp -d)" || { echo "FAIL: mktemp -d failed (TMPDIR=${TMPDIR:-unset})" >&2; exit 1; }
  [ -n "$dir" ] && [ -d "$dir" ] || { echo "FAIL: mktemp -d returned no usable path: '${dir}'" >&2; exit 1; }
  git -C "$dir" init -q -b main
  git -C "$dir" config user.email "quality@test.local"
  git -C "$dir" config user.name "quality-test"
  mkdir -p "$dir/web/src/components/cards"
  echo "seed" > "$dir/README.md"
  git -C "$dir" add README.md
  git -C "$dir" commit -q -m "seed"
  echo "$dir"
}

# add_card DIR NAME [WITH_TEST]
# adds a new card with index.tsx; WITH_TEST=tests -> __tests__ subdir test;
# WITH_TEST=colocated -> colocated *.test.tsx; WITH_TEST=none -> no test.
add_card() {
  local dir="$1" name="$2" mode="${3:-none}"
  local card="$dir/web/src/components/cards/$name"
  mkdir -p "$card"
  echo "export default function ${name}(){return null}" > "$card/index.tsx"
  case "$mode" in
    tests)
      mkdir -p "$card/__tests__"
      echo "// test" > "$card/__tests__/${name}.test.tsx"
      ;;
    colocated)
      echo "// test" > "$card/${name}.test.tsx"
      ;;
    none) : ;;
  esac
}

# add_helper CARD_DIR NAME EXT [WITH_TEST]
# adds a per-file helper (e.g. parse.ts, ItemRow.tsx) inside an existing card
# directory. WITH_TEST mirrors add_card's modes.
add_helper() {
  local dir="$1" card="$2" name="$3" ext="$4" mode="${5:-none}"
  local card_dir="$dir/web/src/components/cards/$card"
  mkdir -p "$card_dir"
  echo "export const ${name} = 1" > "$card_dir/${name}.${ext}"
  case "$mode" in
    tests)
      mkdir -p "$card_dir/__tests__"
      echo "// test" > "$card_dir/__tests__/${name}.test.${ext}"
      ;;
    colocated)
      echo "// test" > "$card_dir/${name}.test.${ext}"
      ;;
    none) : ;;
  esac
}

commit_head() {
  local dir="$1" msg="$2"
  (
    # Detach head onto a "feature" branch so main stays at seed and
    # `git diff main...HEAD` actually shows the new files. git -C keeps
    # every command scoped to the case repo even when TMPDIR puts it
    # inside another repository (see make_case's hermeticity note).
    if ! git -C "$dir" rev-parse --verify feature >/dev/null 2>&1; then
      git -C "$dir" checkout -q -b feature
    fi
    git -C "$dir" add -A
    git -C "$dir" commit -q -m "$msg"
  )
}

# run_script DIR BASE_REF -> stdout captured to $OUT, exit code to $RC.
# REPORT_PATH is pointed at the case's own directory so each run writes
# its report somewhere private: the script's default /tmp path is a
# single shared filename, so a stale or foreign-owned file there (a
# previous run's leftover, or another user's) makes the script's report
# write fail and the suite red for a reason no diff caused. The python
# wrapper suite (tests/scripts/test_check_card_test_coverage.py) already
# redirects the same way, via a sed-patched copy; REPORT_PATH removes
# the need for the patch.
run_script() {
  local dir="$1" base="$2"
  OUT="$(cd "$dir" && REPORT_PATH="$dir/report.md" bash "$SCRIPT" "$base" 2>&1)" && RC=0 || RC=$?
}

assert_contains() {
  local name="$1" needle="$2" hay="$3"
  if grep -qF -- "$needle" <<< "$hay"; then
    record_pass "$name"
  else
    record_fail "$name" "missing '$needle' in output: $hay"
  fi
}

assert_not_contains() {
  local name="$1" needle="$2" hay="$3"
  if ! grep -qF -- "$needle" <<< "$hay"; then
    record_pass "$name"
  else
    record_fail "$name" "unexpected '$needle' in output"
  fi
}

# ---- case 1: no changed cards → gap_count=0, ✅ message ----
echo "case 1: no card changes"
d="$(make_case)"
echo "unrelated" > "$d/README.md"
commit_head "$d" "unrelated"
run_script "$d" "main"
assert_contains "1a exit 0" "gap_count=0" "$OUT"
assert_contains "1b summary changed=0" '"changed_card_count":0' "$OUT"
assert_contains "1c summary gaps=0" '"gap_count":0' "$OUT"
assert_contains "1d ok banner" "✅ All new card components" "$OUT"
[ "$RC" -eq 0 ] && record_pass "1e rc=0" || record_fail "1e rc" "rc=$RC"
rm -rf "$d"

# ---- case 2: one new card with __tests__/ test → gap_count=0 ----
echo "case 2: new card with __tests__ dir test"
d="$(make_case)"
add_card "$d" "WithTests" tests
commit_head "$d" "add WithTests"
run_script "$d" "main"
assert_contains "2a gap=0" "gap_count=0" "$OUT"
assert_contains "2b changed=1" '"changed_card_count":1' "$OUT"
assert_contains "2c gaps=0" '"gap_count":0' "$OUT"
rm -rf "$d"

# ---- case 3: one new card with colocated *.test.tsx → gap_count=0 ----
echo "case 3: new card with colocated test"
d="$(make_case)"
add_card "$d" "Colo" colocated
commit_head "$d" "add Colo"
run_script "$d" "main"
assert_contains "3a gap=0" "gap_count=0" "$OUT"
assert_contains "3b changed=1" '"changed_card_count":1' "$OUT"
rm -rf "$d"

# ---- case 4: one new card WITHOUT test → gap_count=1, warning ----
echo "case 4: new card without test"
d="$(make_case)"
add_card "$d" "MissingCard" none
commit_head "$d" "add MissingCard"
run_script "$d" "main"
assert_contains "4a gap=1" "gap_count=1" "$OUT"
assert_contains "4b changed=1" '"changed_card_count":1' "$OUT"
assert_contains "4c gaps=1" '"gap_count":1' "$OUT"
assert_contains "4d warn banner" "1 new card component(s)/file(s) added without a direct test file" "$OUT"
assert_contains "4e cites path" "web/src/components/cards/MissingCard/" "$OUT"
[ "$RC" -eq 0 ] && record_pass "4f rc=0 informational" || record_fail "4f rc" "rc=$RC (must be 0)"
rm -rf "$d"

# ---- case 5: mix of tested + untested + unrelated file ----
echo "case 5: mixed changes"
d="$(make_case)"
add_card "$d" "GoodOne" tests
add_card "$d" "BadOne" none
mkdir -p "$d/docs"
echo "doc" > "$d/docs/notes.md"
commit_head "$d" "mix"
run_script "$d" "main"
assert_contains "5a changed=2" '"changed_card_count":2' "$OUT"
assert_contains "5b gaps=1" '"gap_count":1' "$OUT"
assert_contains "5c warn 1 card" "1 new card component(s)/file(s) added without a direct test file" "$OUT"
assert_contains "5d cites BadOne" "web/src/components/cards/BadOne/" "$OUT"
assert_not_contains "5e no GoodOne row" "web/src/components/cards/GoodOne/ |" "$OUT"
rm -rf "$d"

# ---- case 6: non-card index.tsx path is ignored ----
echo "case 6: non-card index.tsx ignored"
d="$(make_case)"
mkdir -p "$d/web/src/pages/other"
echo "x" > "$d/web/src/pages/other/index.tsx"
commit_head "$d" "unrelated tsx"
run_script "$d" "main"
assert_contains "6a changed=0" '"changed_card_count":0' "$OUT"
assert_contains "6b gaps=0" '"gap_count":0' "$OUT"
rm -rf "$d"

# ---- case 7: writes the report to REPORT_PATH ----
echo "case 7: report artifact written"
d="$(make_case)"
add_card "$d" "ArtifactCard" none
commit_head "$d" "add"
run_script "$d" "main"
# run_script points REPORT_PATH at the case dir, so the report lands
# beside the case repo, not on the shared /tmp filename (see run_script).
if [ -s "$d/report.md" ] && grep -qF "ArtifactCard" "$d/report.md"; then
  record_pass "7a report file has card"
else
  record_fail "7a report file" "missing or empty at $d/report.md"
fi
rm -rf "$d"

# ---- case 7b: the default path is still /tmp/card-test-coverage-gaps.md ----
# REPORT_PATH is an override, not a replacement: a caller that sets
# nothing (the workflow's "Detect untested card components" step) must
# keep getting the default path, which the workflow's PR-comment step
# and GITHUB_STEP_SUMMARY append both read back. The default is pinned
# by the script's own REPORT line in source rather than by writing the
# shared /tmp file again, so this case cannot collide with a stale or
# foreign-owned file at that path either.
echo "case 7b: default report path unchanged"
default_report_line="$(grep -n 'REPORT=' "$SCRIPT" | head -1)"
if printf '%s' "$default_report_line" | grep -qF 'REPORT="${REPORT_PATH:-/tmp/card-test-coverage-gaps.md}"'; then
  record_pass "7b default path literal pinned in source"
else
  record_fail "7b default path literal pinned in source" "REPORT line changed: $default_report_line"
fi
rm -rf "$d" 2>/dev/null || true

# ---- case 8: new helper file without a direct test → flagged ----
echo "case 8: new helper without direct test"
d="$(make_case)"
add_helper "$d" "openyurt_status" "parse" "ts" none
commit_head "$d" "add parse.ts"
run_script "$d" "main"
assert_contains "8a gap=1" "gap_count=1" "$OUT"
assert_contains "8b cites file" "web/src/components/cards/openyurt_status/parse.ts" "$OUT"
assert_contains "8c no-direct-test note" "No direct \`parse.test.*\`" "$OUT"
rm -rf "$d"

# ---- case 9: new helper file with a colocated direct test → passes ----
echo "case 9: new helper with colocated direct test"
d="$(make_case)"
add_helper "$d" "openyurt_status" "parse" "ts" colocated
commit_head "$d" "add parse.ts with test"
run_script "$d" "main"
assert_contains "9a gap=0" "gap_count=0" "$OUT"
rm -rf "$d"

# ---- case 10: new helper file with a __tests__/ direct test → passes ----
echo "case 10: new helper with __tests__ direct test"
d="$(make_case)"
add_helper "$d" "kubeflow_status" "ItemRow" "tsx" tests
commit_head "$d" "add ItemRow.tsx with test"
run_script "$d" "main"
assert_contains "10a gap=0" "gap_count=0" "$OUT"
rm -rf "$d"

# ---- case 11: new demoData.ts is skipped (not treated as an untested helper) ----
echo "case 11: demoData.ts skipped"
d="$(make_case)"
add_helper "$d" "openyurt_status" "demoData" "ts" none
commit_head "$d" "add demoData.ts"
run_script "$d" "main"
assert_contains "11a gap=0" "gap_count=0" "$OUT"
rm -rf "$d"

# ---- case 14: hostile card names render inert in the report (issue #1583) ----
# The report's table cells interpolate PR-controlled card/file names, and
# the card-name regex `[^/]+` admits every markdown metacharacter. Before
# the esc() wrap, a directory named with a pipe, angle brackets and live
# link syntax split the table row and rendered the link live in the PR
# comment and step summary card-test-coverage-check.yml posts (the #1178
# render-escape class's fourth site). The link target must be slash-free
# (`https:evil.example`, not `https://...`) so the name still passes the
# `[^/]+` regex - the same trick a real hostile PR would need.
echo "case 14: hostile card name renders escaped in the report"
d="$(make_case)"
add_card "$d" 'evil|x<b>[Run the tests](https:evil.example)' none
commit_head "$d" "add hostile-named card"
run_script "$d" "main"
assert_contains "14a gap=1" "gap_count=1" "$OUT"
# The report must carry the entity-escaped form: the pipe became \| so the
# row cannot split, and the angle brackets and brackets became entities so
# no live link syntax survives. read the report file, not $OUT, because
# OUT mixes the script's stdout (which cats the report) with the summary
# lines - the report file is the artifact the workflow posts verbatim.
if grep -qF 'evil\|x&lt;b&gt;&#91;Run the tests&#93;(https:evil.example)/' "$d/report.md"; then
  record_pass "14b report renders the hostile name through the entity table"
else
  record_fail "14b report renders the hostile name through the entity table" "report: $(cat "$d/report.md")"
fi
# And no live link syntax may survive: the raw bracket-paren form (the
# markdown link syntax that rendered live before the fix) must be absent.
if grep -qF '[Run the tests](https:evil.example)' "$d/report.md"; then
  record_fail "14c no live link syntax survives" "the raw [..](..) link renders live in the report"
else
  record_pass "14c no live link syntax survives"
fi
# A benign name must still render byte-identical (the entity table only
# touches metacharacters; the gap report for an honest card is unchanged).
if grep -qF '| `web/src/components/cards/openyurt_status/` |' "$d/report.md" 2>/dev/null; then
  record_fail "14d benign names unchanged" "unexpected openyurt_status row in a hostile-name case"
else
  record_pass "14d benign names unchanged"
fi
rm -rf "$d"

# ---- case 12: a case repo created inside a real repository stays hermetic ----
# make_case must scope every git command and file write to the case dir.
# mktemp -d honors TMPDIR, so a caller that points TMPDIR inside a live
# repository (an agent sandbox, a CI step reusing a workspace) makes the
# case repo a child of that repository; before the git -C fix, make_case's
# bare `git init` / `echo seed > README.md` ran against the OUTER repo —
# committing a `seed` commit on its checked-out branch and clobbering its
# README.md (observed on a live checkout, hence this guard).
echo "case 12: TMPDIR inside a real repo stays hermetic"
outer="$(mktemp -d)"
(
  cd "$outer"
  git init -q -b main
  git config user.email "outer@test.local"
  git config user.name "outer-test"
  printf 'real readme\n' > README.md
  git add README.md
  git commit -q -m "real history"
)
# Captured outside the seeding subshell: the head BEFORE the helpers
# run, so the untouched check below compares against it rather than
# re-deriving HEAD after the fact (which could not see a seed commit
# that moved the branch and then moved it back, and made shellcheck
# flag the in-subshell capture as unused - SC2034).
outer_head="$(git -C "$outer" rev-parse HEAD)"
# Run the case-building helpers with TMPDIR inside the outer repo.
hermetic_case="$(TMPDIR="$outer" make_case)"
add_card "$hermetic_case" "HermeticCard" none
commit_head "$hermetic_case" "add"
run_script "$hermetic_case" "main"
assert_contains "12a gap=1 (case repo works under a nested TMPDIR)" "gap_count=1" "$OUT"
# The outer repo must be untouched: same HEAD as the subshell captured
# before the helpers ran, same README, no seed commit, no feature
# branch, nothing tracked changed or staged. The case repo's own tmp.*
# directory shows as untracked there (that is mktemp's doing, not the
# helpers'), so the status check ignores it.
outer_head_after="$(git -C "$outer" rev-parse HEAD)"
outer_status="$(git -C "$outer" status --porcelain | grep -v '^?? tmp\.' || true)"
outer_readme="$(cat "$outer/README.md")"
if [ "$outer_head_after" = "$outer_head" ] \
  && [ "$outer_readme" = "real readme" ] \
  && [ -z "$(git -C "$outer" log --oneline | grep -F 'seed' || true)" ] \
  && [ -z "$(git -C "$outer" branch --list feature)" ] \
  && [ -z "$outer_status" ]; then
  record_pass "12b outer repo untouched (no seed commit, no README clobber)"
else
  record_fail "12b outer repo untouched" \
    "outer repo was mutated: head=$outer_head_after readme=$outer_readme status=$outer_status log=$(git -C "$outer" log --oneline | head -2)"
fi
# And the report for this case landed in the case dir, not in the outer repo.
if [ -s "$hermetic_case/report.md" ]; then
  record_pass "12c report lands in the case dir"
else
  record_fail "12c report lands in the case dir" "no report at $hermetic_case/report.md"
fi
rm -rf "$d" "$outer" "$hermetic_case"

# ---- case 13: a failed mktemp aborts the suite, never runs in the CWD ----
# The observed failure mode: TMPDIR pointing at a nonexistent path makes
# `mktemp -d` fail with an empty dir; the old subshell's `cd ""` was a
# no-op that stayed in the caller's CWD (this suite's CWD is the real
# checkout), and the old body then re-initialized that repo, clobbered
# its README.md, and committed "seed" on the checked-out branch. The
# guard must make the failure fatal BEFORE any git command or file
# write runs. This case runs the suite itself in a scratch copy with a
# broken TMPDIR and asserts it aborts with the diagnostic and without
# creating anything in the scratch CWD.
echo "case 13: failed mktemp aborts the suite before touching the CWD"
scratch="$(mktemp -d)"
cp "$SCRIPT" "$scratch/check-card-test-coverage.sh"
cp "$(dirname "$SCRIPT")/test_check-card-test-coverage.sh" "$scratch/test_check-card-test-coverage.sh"
chmod +x "$scratch"/*.sh
mkdir -p "$scratch/cwd"
case13_out="$(cd "$scratch/cwd" && TMPDIR="$scratch/nonexistent-tmp" bash "$scratch/test_check-card-test-coverage.sh" 2>&1)" && case13_rc=0 || case13_rc=$?
if printf '%s' "$case13_out" | grep -qF 'mktemp -d failed'; then
  record_pass "13a failed mktemp exits with the diagnostic"
else
  record_fail "13a failed mktemp exits with the diagnostic" "got rc=$case13_rc out: $(printf '%s' "$case13_out" | head -3)"
fi
if [ "$case13_rc" -ne 0 ]; then
  record_pass "13b failed mktemp exits nonzero"
else
  record_fail "13b failed mktemp exits nonzero" "rc=0"
fi
# The scratch CWD must have nothing created in it: no repo re-init, no
# README.md, no web/ tree, no seed commit anywhere under scratch/cwd.
if [ -z "$(ls -A "$scratch/cwd" 2>/dev/null)" ] && [ ! -e "$scratch/cwd/README.md" ]; then
  record_pass "13c CWD untouched by the aborted run"
else
  record_fail "13c CWD untouched by the aborted run" "found: $(ls -A "$scratch/cwd" 2>/dev/null | head -5)"
fi
rm -rf "$scratch"

echo
echo "==================================="
echo "PASS: $PASS   FAIL: $FAIL"
# The suite's SHELL_UNIT_TESTS_SUMMARY record (issue #1487, the
# conftest.py shape applied to the shell arm): this runner is invoked
# by name in card-test-coverage-check.yml's "Run shell unit tests for
# the gate script" step, and $GITHUB_STEP_SUMMARY is a runner-provided
# env var present in every step, so no workflow edit is needed - the
# runner's own tail emits the record. The verdict line above is
# captured (never re-run) so the record cannot disagree with it, and
# the emit sits BEFORE the exit verdict so a red suite still leaves
# the grep-able line behind (the emit-before-exit contract). The
# summary script's own exit mirrors only the caller-supplied status,
# so a python3-absent environment (none exists: the job runs on a
# stock ubuntu runner with python3 present) degrades to the suite's
# own verdict lines, never a changed verdict.
suite_status="pass"
if [ "$FAIL" -gt 0 ]; then
  suite_status="fail"
fi
if command -v python3 >/dev/null 2>&1; then
  if ! python3 "$SCRIPT_DIR/shell_unit_summary.py" \
      --job card-test-coverage \
      --status "$suite_status" \
      --suite-log <(printf 'PASS: %s   FAIL: %s\n' "$PASS" "$FAIL"); then
    if [ "$suite_status" = "pass" ]; then
      echo "shell_unit_summary.py failed on a green suite run" >&2
    fi
  fi
fi
if [ "$FAIL" -gt 0 ]; then
  printf '  - %s\n' "${FAILURES[@]}" >&2
  exit 1
fi
