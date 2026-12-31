# json_escape fork-batch structural pin (issue #1588, the #1481
# row-loop class at its next site): json_escape forked one python3
# process per record leg, and the four record printfs pay it 13
# (patrol-summary), 3 (funnel-summary), 3 (liveness-summary) and 2-3
# (badge-ratchet) times per invocation, so the patrol suite's 81
# patrol-summary invocations alone spent ~156s of a 252s suite on
# python3 interpreter startup, and every new record leg multiplied the
# fork count. The record legs are now built with ONE batched call per
# invocation (json_escape_batch in patrol_lib.sh, a mapfile -t split of
# one process's newline-joined output); these arms are the
# timing-independent guard that keeps the per-leg fork shape from
# returning, the same shape list-runs-fork-batch.test.sh pins for the
# row loops. Both pin the MODE FILE's source; no test can measure wall
# time portably, so the shape is pinned instead.
#
# Arm 3's ceiling: patrol-summary's record carries 19 escaped legs
# today; the per-leg $(json_escape " substitution count must stay at
# zero (the batch replaced them all) and the batched call must stay
# exactly one per mode file. A new record leg adds its value to the
# json_escape_batch argument list, not a new fork.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.
PATROL_LIB="$REPO_ROOT/scripts/patrol-modes/patrol_lib.sh"

# Arm 1: the batch helper exists in the library.
if grep -qF 'json_escape_batch()' "$PATROL_LIB"; then
  record_pass "json_escape_batch exists in patrol_lib"
else
  record_fail "json_escape_batch exists in patrol_lib" \
    "scripts/patrol-modes/patrol_lib.sh no longer defines json_escape_batch (issue #1588's batched escape); the per-leg fork shape is back"
fi

# Arm 2: the batch is line-safe by construction - the python one-liner
# must keep escaping newlines to the two-character \n so the mapfile
# split round-trips. The signature is the json.dumps body join.
if grep -qF 'print("\n".join(json.dumps(a)[1:-1] for a in sys.argv[1:]))' "$PATROL_LIB"; then
  record_pass "json_escape_batch joins json.dumps bodies with newlines"
else
  record_fail "json_escape_batch joins json.dumps bodies with newlines" \
    "scripts/patrol-modes/patrol_lib.sh's json_escape_batch no longer prints one json.dumps body per line; the mapfile -t round-trip at the call sites relies on the escaped output being newline-free"
fi

# Arm 3: no record printf carries the per-leg fork signature anymore.
# The exact regression shape is a $(json_escape " command substitution
# inside a mode file - one python3 process per leg.
for mode_file in patrol-summary funnel-summary liveness-summary badge-ratchet; do
  MODE_PATH="$REPO_ROOT/scripts/patrol-modes/${mode_file}.sh"
  if grep -qF '$(json_escape "' "$MODE_PATH"; then
    record_fail "${mode_file} record legs are batched (no per-leg json_escape fork)" \
      "scripts/patrol-modes/${mode_file}.sh contains the per-leg '\$(json_escape \"' fork (issue #1588's regression shape: one python3 process per record leg, and the fork count scales with every new leg); build the record's escaped legs with one json_escape_batch call instead"
  else
    record_pass "${mode_file} record legs are batched (no per-leg json_escape fork)"
  fi
done

# Arm 4: each switched mode file carries exactly one batched call.
for mode_file in patrol-summary funnel-summary liveness-summary badge-ratchet; do
  MODE_PATH="$REPO_ROOT/scripts/patrol-modes/${mode_file}.sh"
  BATCH_CALLS="$(grep -cF 'json_escape_batch ' "$MODE_PATH" || true)"
  if [ "$BATCH_CALLS" -eq 1 ]; then
    record_pass "${mode_file} builds its record legs with one json_escape_batch call"
  else
    record_fail "${mode_file} builds its record legs with one json_escape_batch call" \
      "scripts/patrol-modes/${mode_file}.sh carries ${BATCH_CALLS} json_escape_batch call sites (expected 1); either batch went missing or was split back into per-leg calls"
  fi
done
