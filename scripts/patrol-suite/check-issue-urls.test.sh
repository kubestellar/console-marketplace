# check-issue-urls section of the startup-failure patrol regression suite,
# split from scripts/test_startup_failure_patrol.sh by issue #1382 (the
# #1379 Option A follow-up). SOURCED by the harness in
# scripts/test_startup_failure_patrol.sh: it shares the harness's
# accumulator (record_pass/record_fail), its stub helpers
# (make_stub_gh and friends) and its work_dir cleanup trap; it must
# never be executed standalone. The assertions below moved verbatim.
# --- check-issue-urls (issue #1202, the stale-tracker class) ---
# The funnel class has been hand-fixed twice (#1121: 30 help-wanted
# entries at closed issues; #1194: the remaining 4 repointed at fresh
# trackers #1195-#1198) and this mode is the guard. The unit-testable
# core: given a registry fixture and a stubbed issue-state map, the
# mode reports exactly the closed-target help-wanted entries and no
# others.

# make_issue_url_gh <dir> <answers_file>
# Writes a fake `gh` that serves the state for each issues/<n> query
# from <answers_file>: one `api-path<TAB>state` line per issue (the
# api path is repos/kubestellar/<repo>/issues/<n>, exactly what the
# mode derives from the issueUrl). Each call's argv is recorded to
# $dir/gh.argv.<n> so the query shape is assertable. Anything but
# `gh api` is an error, same contract as make_liveness_gh.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
make_issue_url_gh() {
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
# The mode calls: gh api <api-path> --jq '.state' - the api path is $2.
answer="$(awk -F '\t' -v k="$2" '$1 == k { print $2 }' "$dir/answers.tsv")"
if [ -z "$answer" ]; then
  echo "no stubbed answer for $2" >&2
  exit 98
fi
printf '%s' "$answer"
exit 0
STUB
  } > "$dir/gh"
  chmod +x "$dir/gh"
  cp "$answers" "$dir/answers.tsv"
}

# write_registry_fixture <path> <entries-tsv>
# Writes a minimal registry.json whose presets carry the id/status/
# issueUrl rows from <entries-tsv> (id<TAB>status<TAB>issueUrl per
# line), so the mode's selection logic runs against real JSON.
write_registry_fixture() {
  local path="$1" entries="$2"
  python3 - "$path" "$entries" <<'PYFX'
import json, sys
path, entries_path = sys.argv[1], sys.argv[2]
presets = []
with open(entries_path) as f:
    for line in f:
        line = line.rstrip("\n")
        if not line:
            continue
        entry_id, status, issue_url = line.split("\t")
        presets.append({"id": entry_id, "status": status, "issueUrl": issue_url})
with open(path, "w") as f:
    json.dump({"version": 1, "items": [], "presets": presets}, f, indent=2)
PYFX
}

# Fixture: two help-wanted entries (one open tracker, one closed) and
# one available entry at a closed issue - the #1121 history ruling
# that must NOT be reported (available entries are not the funnel's
# live surface).
issue_fixture_dir="$work_dir/issue_urls"
mkdir -p "$issue_fixture_dir"
cat > "$issue_fixture_dir/entries.tsv" <<'FIXENTRIES'
cncf-open-card	help-wanted	https://github.com/kubestellar/console-marketplace/issues/1195
cncf-stale-card	help-wanted	https://github.com/kubestellar/console-marketplace/issues/41
cncf-history-card	available	https://github.com/kubestellar/console-marketplace/issues/46
FIXENTRIES
write_registry_fixture "$issue_fixture_dir/registry.json" "$issue_fixture_dir/entries.tsv"
# Issue-state answers: 1195 open (the live tracker), 41 closed (the
# stale one), 46 closed (but its entry is available, so never queried
# and never reported).
cat > "$issue_fixture_dir/answers.tsv" <<'FIXANSWERS'
repos/kubestellar/console-marketplace/issues/1195	open
repos/kubestellar/console-marketplace/issues/41	closed
repos/kubestellar/console-marketplace/issues/46	closed
FIXANSWERS
make_issue_url_gh "$issue_fixture_dir/stub" "$issue_fixture_dir/answers.tsv"

# --- check-issue-urls: reports exactly the closed help-wanted tracker ---
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry.json" \
  REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-08 09:00 UTC" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls mixed exit" 0 "$code"
assert_contains "check-issue-urls reports the stale entry" 'registry entry `cncf-stale-card` points at https://github.com/kubestellar/console-marketplace/issues/41, which is **closed**' "$output"
assert_not_contains "check-issue-urls omits the open tracker" 'cncf-open-card' "$output"
assert_not_contains "check-issue-urls omits the available-history entry" 'cncf-history-card' "$output"
# the header opens the report with the class explanation
assert_contains "check-issue-urls header present" '## Marketplace Contribute funnel: stale tracker links' "$output"
assert_contains "check-issue-urls header repository" '| **Repository** | `kubestellar/console-marketplace` |' "$output"
assert_contains "check-issue-urls header detected" '| **Detected** | 2026-12-08 09:00 UTC |' "$output"

# the mode queried exactly the two help-wanted entries, never the
# available one: the #1121 history ruling is a status filter, not a
# query-everything-and-filter-output
queried=0
for f in "$issue_fixture_dir/stub"/gh.argv.*; do
  [ -e "$f" ] && queried=$((queried + 1))
done
if [ "$queried" -eq 2 ]; then
  record_pass "check-issue-urls queries only help-wanted entries"
else
  record_fail "check-issue-urls queries only help-wanted entries" \
    "expected 2 queries (the two help-wanted entries), got $queried"
fi

# --- check-issue-urls: the selection-scope line (issue #1529, the
# scope-blind all-clear class): the mode prints its checked_count=<n>
# line on every successful pass - the selection's own size, the
# measurement the funnel record's checked_count leg binds. The mixed
# fixture's two help-wanted entries print checked_count=2; a dead
# check (the failed-query and broken-registry arms below) exits 1
# before the line, so a dead check can never read as a checked-zero.
assert_contains "check-issue-urls mixed prints checked_count" 'checked_count=2' "$output"

# --- check-issue-urls: clean window prints nothing, exits 0 ---
cat > "$issue_fixture_dir/entries_clean.tsv" <<'CLEANENTRIES'
cncf-open-card	help-wanted	https://github.com/kubestellar/console-marketplace/issues/1195
cncf-history-card	available	https://github.com/kubestellar/console-marketplace/issues/46
CLEANENTRIES
write_registry_fixture "$issue_fixture_dir/registry_clean.json" "$issue_fixture_dir/entries_clean.tsv"
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_clean.json" \
  REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-08 09:00 UTC" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls clean exit" 0 "$code"
if [ -n "$(printf '%s\n' "$output" | grep -v '^\s*$' | grep -v '^checked_count=')" ]; then
  record_fail "check-issue-urls clean empty stdout" "a clean window must print nothing but its checked_count line, got: $output"
else
  record_pass "check-issue-urls clean empty stdout"
fi
# the clean fixture's ONE help-wanted entry prints checked_count=1 (a
# measured scope, not a free text-only clean window)
assert_contains "check-issue-urls clean prints checked_count" 'checked_count=1' "$output"

# --- check-issue-urls: a failed gh query exits 1 (no false all-clear) ---
issue_fail_dir="$work_dir/issue_urls_fail"
mkdir -p "$issue_fail_dir"
cat > "$issue_fail_dir/gh" <<'FAILSTUB2'
#!/usr/bin/env bash
echo "gh: Bad credentials (HTTP 401)" >&2
exit 1
FAILSTUB2
chmod +x "$issue_fail_dir/gh"
output=$(GH="$issue_fail_dir/gh" REGISTRY_PATH="$issue_fixture_dir/registry_clean.json" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls failed-query exit" 1 "$code"
assert_contains "check-issue-urls failed-query diagnostic" "gh api failed for cncf-open-card" "$output"
# the scope line never prints on a dead check (a dead check must not
# read as a checked-zero, issue #1529's dead-check arm)
assert_not_contains "check-issue-urls failed-query prints no count line" "checked_count=" "$output"

# --- check-issue-urls: an unparsable registry exits 1 ---
printf 'not json at all' > "$issue_fixture_dir/registry_broken.json"
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_broken.json" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls broken-registry exit" 1 "$code"
assert_contains "check-issue-urls broken-registry diagnostic" "registry parse failed" "$output"
assert_not_contains "check-issue-urls broken-registry prints no count line" "checked_count=" "$output"

# --- check-issue-urls: a missing registry exits 1 ---
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_missing.json" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls missing-registry exit" 1 "$code"
assert_contains "check-issue-urls missing-registry diagnostic" "registry not found" "$output"

# --- check-issue-urls: missing REPOSITORY exits 1 ---
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_clean.json" \
  "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls missing env exit" 1 "$code"
assert_contains "check-issue-urls missing env message" 'missing required env var REPOSITORY' "$output"

# --- check-issue-urls: an issueUrl off the pinned shape exits 1 ---
cat > "$issue_fixture_dir/entries_badshape.tsv" <<'BADSHAPE'
cncf-badshape-card	help-wanted	https://example.com/not-our-issue
BADSHAPE
write_registry_fixture "$issue_fixture_dir/registry_badshape.json" "$issue_fixture_dir/entries_badshape.tsv"
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_badshape.json" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls bad-shape exit" 1 "$code"
assert_contains "check-issue-urls bad-shape diagnostic" "not the pinned kubestellar issues/<n> shape" "$output"

# --- check-issue-urls: hostile registry ids are escaped (the #1178 class) ---
# The stale-tracker line interpolates the registry entry id into a markdown
# issue body inside an inline-code span. The registry is PR-controlled
# (registry.json is a PR-editable file) and its validator gates only the
# charset of ids used in filesystem paths (`_SAFE_ID_RE` in
# validate_marketplace_lib/checks_schema.py, [A-Za-z0-9_-]+) — but that
# gate runs in marketplace-quality.yml's static mode, while this mode
# runs from the patrol workflow against whatever tree it checks out, and
# the mode itself asserts no charset. patrol-body already escapes its
# workflow-name and branch cells through md_escape_field for exactly this
# reason; the check-issue-urls line must not be the one unescaped render
# boundary left in the auto-filed issue bodies.
cat > "$issue_fixture_dir/entries_hostile.tsv" <<'HOSTILEENTRIES'
ev`il|[b](https://evil.example/x)&<i>	help-wanted	https://github.com/kubestellar/console-marketplace/issues/41
HOSTILEENTRIES
write_registry_fixture "$issue_fixture_dir/registry_hostile.json" "$issue_fixture_dir/entries_hostile.tsv"
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_hostile.json" \
  REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-08 09:00 UTC" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls hostile-id exit" 0 "$code"
# the id renders entity-encoded inside the code span: backtick, brackets,
# angle brackets and the leading & are all inert, so the raw metacharacters
# cannot break out of the span or plant live link syntax
assert_contains "check-issue-urls hostile id escaped" 'registry entry `ev&#96;il\|&#91;b&#93;(https://evil.example/x)&amp;&lt;i&gt;` points at' "$output"
assert_not_contains "check-issue-urls hostile no live link" '[b](https://evil.example/x)' "$output"
assert_not_contains "check-issue-urls hostile no raw backtick span breakout" '`ev`il' "$output"

# --- check-issue-urls: the DEFAULT registry path resolves to the repo
# root (issue #1396, the #1382 split regression) ---
# Every assertion above sets REGISTRY_PATH, so none of them exercises
# the default the patrol workflow actually runs with: the scheduled
# funnel job checks out the repository and calls the mode with only
# REPOSITORY set, so the default is the path that runs in production.
# The #1382 per-mode split moved REPO_ROOT_DIR's derivation verbatim
# from scripts/startup_failure_patrol.sh (where ".." climbed to the
# repo root) into scripts/patrol-modes/patrol_lib.sh (one directory
# deeper), silently repointing the default at scripts/registry.json -
# a path that has never existed. The first scheduled run after the
# split (2026-12-16 08:22 UTC) failed its funnel job with
# "registry not found". This assertion runs the mode against an
# isolated tree - a copied scripts/ directory beside a one-entry
# registry.json at the tree root - from an unrelated working
# directory with no REGISTRY_PATH set, so the only way to find the
# registry is the derivation itself: a wrong climb exits 1 with the
# registry-not-found diagnostic instead of querying the entry.
default_tree="$work_dir/issue_urls_default_tree"
mkdir -p "$default_tree"
cp -R "$REPO_ROOT/scripts" "$default_tree/scripts"
write_registry_fixture "$default_tree/registry.json" "$issue_fixture_dir/entries.tsv"
make_issue_url_gh "$default_tree/stub" "$issue_fixture_dir/answers.tsv"
cd "$work_dir" || return 1
output=$(GH="$default_tree/stub/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-08 09:00 UTC" "$default_tree/scripts/startup_failure_patrol.sh" \
  check-issue-urls 2>&1)
code=$?
cd "$REPO_ROOT" || return 1
assert_exit_code "check-issue-urls default-path exit" 0 "$code"
assert_contains "check-issue-urls default-path finds the repo-root registry" 'registry entry `cncf-stale-card` points at https://github.com/kubestellar/console-marketplace/issues/41, which is **closed**' "$output"
assert_not_contains "check-issue-urls default-path not the scripts/ miss" 'registry not found' "$output"

# --- check-issue-urls: an EMPTY selection is a measured zero, not a
# silent all-clear (issue #1529, the scope-blind clean window: the
# live shape since 2026-12-13, when the fifth help-wanted entry
# graduated and the registry has held zero since). The mode still
# exits 0, still prints its checked_count=0 line - the MEASURED
# scope - and the funnel record binds that zero through
# FUNNEL_CHECKED_COUNT so an empty selection can never read the same
# as a broken one. Without the count line this run printed NOTHING
# and the record read stale_count:"0" pass forever.
cat > "$issue_fixture_dir/entries_empty.tsv" <<'EMPTYENTRIES'
cncf-history-card	available	https://github.com/kubestellar/console-marketplace/issues/46
EMPTYENTRIES
write_registry_fixture "$issue_fixture_dir/registry_empty.json" "$issue_fixture_dir/entries_empty.tsv"
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_empty.json" \
  REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-26 08:18 UTC" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls empty-selection exit" 0 "$code"
assert_contains "check-issue-urls empty-selection prints the measured zero" 'checked_count=0' "$output"
# nothing else prints on an empty selection (no stale lines, no header)
if [ -n "$(printf '%s\n' "$output" | grep -v '^\s*$' | grep -v '^checked_count=')" ]; then
  record_fail "check-issue-urls empty-selection no stale output" "an empty selection must print only its checked_count line, got: $output"
else
  record_pass "check-issue-urls empty-selection no stale output"
fi
