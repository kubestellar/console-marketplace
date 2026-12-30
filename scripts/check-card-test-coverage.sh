#!/bin/bash
# scripts/check-card-test-coverage.sh
#
# Detects newly added card component directories in web/src/components/cards/
# that have no corresponding test file, and newly added per-file helpers
# (e.g. parse.ts, fetch.ts, ItemRow.tsx) inside existing card directories
# that have no direct sibling test file of their own.
#
# Usage:
#   ./scripts/check-card-test-coverage.sh            # uses origin/main as base
#   ./scripts/check-card-test-coverage.sh <BASE>     # custom base ref / SHA
#
# Output:
#   /tmp/card-test-coverage-gaps.md — markdown report
#   stdout                          — gap_count=N
#                                     CARD_TEST_COVERAGE_SUMMARY: {...} (bounded,
#                                     grep-able JSON record: changed_card_count,
#                                     gap_count, exit_code — fixed counts only,
#                                     no free text, safe to grep regardless of
#                                     registry size)
#   Exit code: 0 always — informational only, never blocks CI.

set -euo pipefail

BASE_REF="${1:-origin/main}"
# REPORT_PATH lets a caller redirect the report (the unit-test suite
# points it into each case's own directory so concurrent runs — or a
# stale /tmp file left by a previous run or another user — cannot
# collide on the shared default path). The workflow keeps the default.
REPORT="${REPORT_PATH:-/tmp/card-test-coverage-gaps.md}"
REPO_ROOT="$(git rev-parse --show-toplevel)"

cd "$REPO_ROOT"

# Collect newly added index.tsx files in card directories
CHANGED=$(git diff --name-only --diff-filter=AR "${BASE_REF}...HEAD" 2>/dev/null \
  || git diff --name-only --diff-filter=AR "${BASE_REF}..HEAD" 2>/dev/null \
  || true)

# esc <string> - render <string> as inert markdown table-cell content
# (issue #1583, the #1178 render-escape class's fourth site). The names
# this script interpolates into the report are PR-controlled: they come
# from `git diff --name-only` over the PR's head commit, and the
# card-name regex `[^/]+` admits the full markdown metacharacter set
# (`| < > [ ] ( )` and `&`). Unescaped, a directory named like
# `evil|x<b>[Run the tests](https:evil.example)` splits the table row,
# renders live HTML and plants a live link inside the code span of the
# PR comment and step summary card-test-coverage-check.yml posts. The
# entity table is the rule scripts/step_summary_io.py's md_escape pins
# and tests/workflow-render-escape.test.mjs holds byte-for-byte at the
# other sites of this class (& < > ` [ ] as entities, | as \|; sed, not
# bash ${var//}, because a literal & is special in a bash 5.2
# patsub_replacement).
esc() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/`/\&#96;/g' -e 's/\[/\&#91;/g' -e 's/\]/\&#93;/g' -e 's/|/\\|/g'; }

# Helper: check if a test file exists for a card directory
has_test() {
  local card_dir="$1"
  # Check __tests__/ subdirectory
  [ -n "$(find "${card_dir}/__tests__" -maxdepth 1 -name "*.test.*" 2>/dev/null | head -1)" ] && return 0
  # Check co-located test files
  [ -n "$(find "${card_dir}" -maxdepth 1 -name "*.test.*" 2>/dev/null | head -1)" ] && return 0
  return 1
}

GAP_COUNT=0
CHANGED_CARD_COUNT=0
GAPS=""

# Helper: check if a direct test file exists for a specific source file
# (co-located <base>.test.* or __tests__/<base>.test.*), as opposed to
# has_test() above which only checks for *any* test file in the card dir.
has_direct_test() {
  local card_dir="$1" base="$2"
  [ -n "$(find "${card_dir}" -maxdepth 1 -name "${base}.test.*" 2>/dev/null | head -1)" ] && return 0
  [ -n "$(find "${card_dir}/__tests__" -maxdepth 1 -name "${base}.test.*" 2>/dev/null | head -1)" ] && return 0
  return 1
}

# Find new index.tsx files in cards subdirectories
while IFS= read -r f; do
  # Match: web/src/components/cards/<card-dir>/index.tsx
  if [[ "$f" =~ ^web/src/components/cards/([^/]+)/index\.tsx$ ]]; then
    card_name="${BASH_REMATCH[1]}"
    card_dir="web/src/components/cards/${card_name}"
    CHANGED_CARD_COUNT=$((CHANGED_CARD_COUNT + 1))
    if ! has_test "$card_dir"; then
      GAP_COUNT=$((GAP_COUNT + 1))
      GAPS="${GAPS}\n| \`$(esc "${card_dir}")/\` | Missing test file |"
    fi
  fi
done <<< "$CHANGED"

# Find newly added per-file helpers (non-index, non-test, non-demoData)
# inside card directories that have no direct sibling test of their own.
while IFS= read -r f; do
  # Match: web/src/components/cards/<card-dir>/<base>.(ts|tsx)
  if [[ "$f" =~ ^web/src/components/cards/([^/]+)/([^/]+)\.(ts|tsx)$ ]]; then
    card_name="${BASH_REMATCH[1]}"
    base="${BASH_REMATCH[2]}"
    card_dir="web/src/components/cards/${card_name}"
    case "$base" in
      index|demoData|*.test|*.spec) continue ;;
    esac
    if ! has_direct_test "$card_dir" "$base"; then
      GAP_COUNT=$((GAP_COUNT + 1))
      GAPS="${GAPS}\n| \`$(esc "${f}")\` | No direct \`$(esc "${base}").test.*\` |"
    fi
  fi
done <<< "$CHANGED"

# Write report
{
  echo "## 🧪 Card Test Coverage Gate"
  echo ""
  if [ "$GAP_COUNT" -eq 0 ]; then
    echo "✅ All new card components have at least one test file."
  else
    echo "⚠️ **${GAP_COUNT} new card component(s)/file(s) added without a direct test file:**"
    echo ""
    echo "| Card Directory / File | Issue |"
    echo "|---|---|"
    printf "%b\n" "$GAPS"
    echo ""
    echo "**Please add a direct test file** (e.g. \`<Name>.test.tsx\` or \`__tests__/<Name>.test.tsx\`) before merging."
    echo ""
    echo "_This check is informational — it does not block merge._"
  fi
} > "$REPORT"

cat "$REPORT"
echo "gap_count=${GAP_COUNT}"
echo "CARD_TEST_COVERAGE_SUMMARY: {\"changed_card_count\":${CHANGED_CARD_COUNT},\"gap_count\":${GAP_COUNT},\"exit_code\":0}"
exit 0
