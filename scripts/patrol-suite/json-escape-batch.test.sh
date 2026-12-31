# json_escape_batch structural pin, added with issue #1588 (the
# record-legs sibling of #1481's row-loop finding): the four
# *_SUMMARY record printfs interpolated one python3 fork PER LEG
# (`"$(json_escape "$var")"` inside the printf's argument list), so
# patrol-summary's thirteen escaped legs paid thirteen interpreter
# startups per invocation - 1731 spawns across the suite, 62% of its
# runtime - and every new record leg (the stuck-inprogress legs in
# #1545, the flaky-render-smoke legs in #1556) multiplied the fork
# count again, doubling the CI shell step in three days. The legs are
# now batched (one json_escape_batch process per record); these arms
# are the timing-independent guard that keeps the fork-per-leg shape
# from returning, the same shape list-runs-fork-batch.test.sh pins
# over the row loops. No test can measure wall time portably (a
# GitHub runner's per-fork cost is ~1ms, which is exactly why nothing
# flagged the regression), so the shape is pinned instead.
# Red-first note: against pre-#1588 main both arms FAIL (the record
# printf carries the per-leg "$(json_escape" substitutions and no
# json_escape_batch call); the batched legs flip them, and the arms
# keep the shape pinned.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.

# Arm 1: every record-emitting mode must batch its legs - one
# json_escape_batch call carries the whole record's escaped fields.
for mode_file in patrol-summary liveness-summary funnel-summary badge-ratchet; do
  MODE_PATH="$REPO_ROOT/scripts/patrol-modes/${mode_file}.sh"
  if grep -qF 'json_escape_batch' "$MODE_PATH"; then
    record_pass "record legs are batched (${mode_file})"
  else
    record_fail "record legs are batched (${mode_file})" \
      "scripts/patrol-modes/${mode_file}.sh must escape its record legs with ONE json_escape_batch call (issue #1588); the batched shape is gone"
  fi
done

# Arm 2: the per-leg fork signature must stay absent from the
# record-emitting modes. The exact pre-batch shape is a
# "$(json_escape "$...")" command substitution INSIDE a printf
# argument list - one python3 fork per record leg. (The single-leg
# json_escape function itself stays in patrol_lib.sh for callers
# outside the record printfs; only the record sites are pinned.)
for mode_file in patrol-summary liveness-summary funnel-summary badge-ratchet; do
  MODE_PATH="$REPO_ROOT/scripts/patrol-modes/${mode_file}.sh"
  if grep -qF '"$(json_escape "' "$MODE_PATH"; then
    record_fail "record printf carries no per-leg escape fork (${mode_file})" \
      "scripts/patrol-modes/${mode_file}.sh contains the per-leg \"\$(json_escape \"...\")\" fork (issue #1588's regression shape: one python3 process per record leg, and the fork count scales with every leg a new window adds); escape the record's legs with one json_escape_batch call instead"
  else
    record_pass "record printf carries no per-leg escape fork (${mode_file})"
  fi
done

# Arm 3: the batch helper must keep json_escape's exact output
# contract - a JSON string literal body - including under the hostile
# string the record cases pin (a raw quote must come out
# backslash-escaped, so a hostile REPOSITORY cannot break the record
# line's parse). This is the behavioral half: batch and single-leg
# escape must agree byte-for-byte on every leg value the records
# carry, hostile ones included. The helpers are exercised in a
# subshell that sources patrol_lib.sh (the harness does not source
# the library; the dispatcher does, and the mode bodies run under
# `"$SCRIPT" <mode>` invocations, not in this suite's shell).
je_hostile='ev"il [b](https://evil.example/x)&<i>
newline leg'
je_lib="$REPO_ROOT/scripts/patrol-modes/patrol_lib.sh"
mapfile -t je_batched < <(bash -c "set -uo pipefail; source '$je_lib'; json_escape_batch \"\$@\"" \
  _ "plain-0" "$je_hostile" "kubestellar/console-marketplace")
je_single_0="$(bash -c "set -uo pipefail; source '$je_lib'; json_escape \"\$1\"" _ "plain-0")"
je_single_1="$(bash -c "set -uo pipefail; source '$je_lib'; json_escape \"\$1\"" _ "$je_hostile")"
je_single_2="$(bash -c "set -uo pipefail; source '$je_lib'; json_escape \"\$1\"" _ "kubestellar/console-marketplace")"
if [ "${je_batched[0]}" = "$je_single_0" ] \
  && [ "${je_batched[1]}" = "$je_single_1" ] \
  && [ "${je_batched[2]}" = "$je_single_2" ]; then
  record_pass "json_escape_batch matches json_escape byte-for-byte"
else
  record_fail "json_escape_batch matches json_escape byte-for-byte" \
    "batched legs differ from single-leg escapes: [0]='${je_batched[0]}' vs '${je_single_0}'; [1]='${je_batched[1]}' vs '${je_single_1}'; [2]='${je_batched[2]}' vs '${je_single_2}'"
fi
# The multi-line hostile value must survive the line-oriented batch
# split: json.dumps maps a raw newline to the two characters \n, so
# an escaped body is newline-free and mapfile reads back exactly the
# number of legs that went in.
if [ "${#je_batched[@]}" -eq 3 ]; then
  record_pass "json_escape_batch line split keeps leg count under a newline-bearing value"
else
  record_fail "json_escape_batch line split keeps leg count under a newline-bearing value" \
    "expected 3 legs back from the batch, got ${#je_batched[@]}: ${je_batched[*]}"
fi
# The escaped hostile leg must still parse as a JSON string body
# (a dropped quote escape is exactly what the record cases exist to
# prevent; this pins the batch against the same regression).
if printf '%s' "\"${je_batched[1]}\"" | python3 -c 'import json,sys; json.loads(sys.stdin.read())' 2>/dev/null; then
  record_pass "json_escape_batch hostile leg parses as JSON"
else
  record_fail "json_escape_batch hostile leg parses as JSON" \
    "the batched hostile leg does not parse as a JSON string body (an escape was dropped): ${je_batched[1]}"
fi
