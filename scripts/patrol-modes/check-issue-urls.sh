# check-issue-urls mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The stale-tracker leg (issue #1202). Selects the help-wanted
# entries from registry.json (the entries whose Contribute button
# the console UI renders - MarketplaceCard.tsx:171 and
# MarketplaceRow.tsx:78 open item.issueUrl directly) and queries
# each entry's issueUrl target state. Registry parsing uses
# python3 (the runner image the patrol workflow uses ships it;
# the repo's own validator and unit tests are python3) because
# JSON in bash is error-prone and the registry is the data of
# record: an unparsable registry is fatal (exit 1), never a
# silent zero-entry pass. The status filter is the #1121 ruling:
# "available" entries with closed issueUrls are documented
# history, only "help-wanted" entries promise live work.
#
# The selection-scope line (issue #1529, the scope-blind all-clear
# class): the mode also prints one machine-readable
# `checked_count=<n>` line on every successful pass - the
# selection's own size, the number of help-wanted entries the
# window actually queried. Since 2026-12-13 the registry has held
# zero help-wanted entries, so every run selects an empty set and
# the funnel record's stale_count:"0" pass is byte-identical to a
# measured-clean window over live trackers AND to a silently
# broken selection (the exact all-clear-it-never-measured shape
# the fatal arms exist to prevent; the status leg fixed the
# dead-query shape, the empty-selection shape reads pass through
# the same key). The count line is the measurement the record's
# checked_count leg binds; a failed query or an unparsable
# registry exits 1 BEFORE the line, so a dead check can never read
# as a checked-zero. The dead-check arms are checked-first by
# construction: the line prints at the end of the successful walk
# only (after EOF4 below), never before a query can fail.
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
gh_bin="${GH:-gh}"
registry_path="${REGISTRY_PATH:-$REPO_ROOT_DIR/registry.json}"
if [ ! -f "$registry_path" ]; then
  echo "startup_failure_patrol.sh: check-issue-urls: registry not found at $registry_path" >&2
  exit 1
fi
# One TSV line per help-wanted entry: id<TAB>issueUrl. Emitted
# via python3's json module so the selection is exactly the
# registry's own status field, not a regex over pretty-printed
# JSON.
if ! hw_entries="$(python3 - "$registry_path" <<'PYREG'
import json, sys
with open(sys.argv[1]) as f:
    registry = json.load(f)
entries = registry.get("presets", []) + registry.get("items", [])
for entry in entries:
    if entry.get("status") == "help-wanted" and entry.get("issueUrl"):
        print(entry['id'] + chr(9) + entry['issueUrl'])
PYREG
)"; then
  echo "startup_failure_patrol.sh: check-issue-urls: registry parse failed for $registry_path" >&2
  exit 1
fi
stale_count=0
checked_count=0
while IFS="$(printf '\t')" read -r entry_id issue_url; do
  [ -n "$entry_id" ] || continue
  # The issueUrl shape is pinned by
  # tests/test_registry_optional_field_invariants.py:
  # https://github.com/kubestellar/<repo>/issues/<n>. Extract
  # <repo>/<n> and query that issue's state.
  api_path="$(printf '%s' "$issue_url" | sed -n 's|^https://github.com/kubestellar/\([^/]*\)/issues/\([0-9][0-9]*\)$|repos/kubestellar/\1/issues/\2|p')"
  if [ -z "$api_path" ]; then
    echo "startup_failure_patrol.sh: check-issue-urls: entry ${entry_id} issueUrl is not the pinned kubestellar issues/<n> shape: ${issue_url}" >&2
    exit 1
  fi
  # One query per help-wanted entry. A failed query is fatal
  # (exit 1) for the same reason every other mode treats it as
  # fatal: a dead check must never report a false all-clear.
  if ! issue_state="$("$gh_bin" api "$api_path" --jq '.state' 2>&1)"; then
    echo "startup_failure_patrol.sh: check-issue-urls: gh api failed for ${entry_id} (${api_path}): ${issue_state}" >&2
    exit 1
  fi
  checked_count=$((checked_count + 1))
  if [ "$issue_state" != "open" ]; then
    if [ "$stale_count" -eq 0 ]; then
      print_tracker_header
    fi
    # entry_id is escaped: the registry is a PR-editable file and this
    # mode itself asserts no id charset (the validator's _SAFE_ID_RE
    # runs in a different workflow), so a hostile id must render as
    # literal characters, not break out of the inline-code span or
    # plant live link syntax in the auto-filed issue - the same
    # md_escape_field rule patrol-body's workflow-name and branch
    # cells already apply. issue_url is shape-pinned to
    # kubestellar/<repo>/issues/<n> above (off-shape exits 1), and
    # issue_state is the API's fixed open/closed vocabulary, so
    # neither needs escaping.
    printf -- '- registry entry `%s` points at %s, which is **%s** - the Contribute button for this entry dead-ends at a closed tracker\n' \
      "$(md_escape_field "$entry_id")" "$issue_url" "$issue_state"
    stale_count=$((stale_count + 1))
  fi
done <<EOF4
$hw_entries
EOF4
# The selection-scope line (issue #1529): one machine-readable
# `checked_count=<n>` line after the successful walk, the
# stuck-queued-count / event-caller-failure-count output shape.
# The count is the number of entries the walk actually queried
# (incremented only on the far side of each successful query), so
# a window that selected nothing prints checked_count=0 as a
# MEASURED zero - the honest scope the funnel record's
# checked_count leg binds - while a failed query or an unparsable
# registry exits 1 above and never reaches this line, so a dead
# check cannot read as a checked-zero.
printf 'checked_count=%s\n' "$checked_count"
