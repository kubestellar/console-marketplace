# list-runs fork-batch structural pin, added with issue #1481 (the
# architect's row-loop finding): pagination (#1153) multiplied the
# walk to 1000 rows while the second-pass window filter kept the
# single-page-era shape of ONE `date` FORK PER ROW
# (`created_epoch="$(date -u -d "$created_at" +%s ...)"` inside the
# per-row filter loop), so a 1000-run burst spent ~52s on fork+exec
# for ~1.5s of conversion work and the regression suite's 1000-row
# stub arms alone stalled past a minute. The pass is now batched
# (one awk validation pass, one `date -u -f -` for the whole
# column, one awk join); these arms are the timing-independent
# guard that keeps the fork-per-row shape from returning. Both pin
# the MODE FILE's source, the same shape
# tests/patrol-mode-registry-drift.test.mjs uses over mode files
# and scripts/patrol-suite/cross-mode-pins.test.sh uses over the
# library: no test can measure wall time portably (a GitHub
# runner's per-fork cost is ~1ms, which is exactly why nothing
# flagged the original regression), so the shape is pinned instead.
# Red-first note: against pre-#1481 main both arms FAIL (the
# filter loop carried the per-row `date -u -d "$created_at"`
# substitution and no `date -u -f -` batch); the batched second
# pass flips them, and the arms keep the shape pinned.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
LIST_RUNS_MODE="$REPO_ROOT/scripts/patrol-modes/list-runs.sh"
# Arm 1: the second pass must keep the batched conversion - one
# `date -u -f -` process for the whole created_at column.
if grep -qF 'date -u -f - +%s' "$LIST_RUNS_MODE"; then
  record_pass "list-runs second pass is batched (date -u -f -)"
else
  record_fail "list-runs second pass is batched (date -u -f -)" \
    "scripts/patrol-modes/list-runs.sh must convert the created_at column with ONE 'date -u -f - +%s' process (issue #1481); the batched shape is gone"
fi
# Arm 2: the per-row fork signature must stay absent. The exact
# single-page-era shape is a `date -u -d "$created_at"` command
# substitution - one process per run row, the shape pagination
# multiplied to 1000. (The mode's OTHER date uses - the window
# math, the since_iso projection and the policy-cutoff resolution -
# are mode-scoped single conversions outside any per-row loop and
# do not match this signature.)
if grep -qF 'date -u -d "$created_at"' "$LIST_RUNS_MODE"; then
  record_fail "list-runs filter loop carries no per-row date fork" \
    "scripts/patrol-modes/list-runs.sh contains the per-row 'date -u -d \"\$created_at\"' fork (issue #1481's regression shape: one subprocess per run row, and the fork count scales with the window now that pagination walks up to 1000 rows); convert the column with one 'date -u -f -' batch instead"
else
  record_pass "list-runs filter loop carries no per-row date fork"
fi
