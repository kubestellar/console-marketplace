# check-liveness mode - one arm of the startup-failure patrol, split from the
# monolith's `case "$mode"` dispatch by issue #1382 (the #1379 Option A
# follow-up). The body below moved VERBATIM: same queries, same exit
# contracts, same stdout records. The dispatcher
# (scripts/startup_failure_patrol.sh) sources scripts/patrol-modes/patrol_lib.sh
# and then this file; a mode must never be executed standalone without
# that prelude, and must not redeclare what the library already sets.
# The never-started-class leg (issue #1169). The watch table is
# workflow-file:display-name:period_hours:grace_hours, one
# scheduled workflow per line.
# Periods are the cron intervals of the eight scheduled workflows
# (verified on main at the time this landed: stale 00:00,
# auto-qa 06:00, registry-drift 07:00, render-smoke 08:00, patrol
# 08:13 daily; fuzz Mon 03:00, codeql Mon 04:00, scorecard Mon
# 06:00 weekly). The grace (36h on a 24h period, 36h on a 168h
# period, the kubestellar-mcp#1432 constants) absorbs a single
# missed, delayed or skipped run: a daily workflow pages only once
# its newest run is >60h old, a weekly one once >204h old.
# Workflows triggered only by push/pull_request (Python Unit
# Tests, TypeScript Unit Tests, the validators) are deliberately
# absent: they have no cron period to be late against.
# NOTE: this patrol watches ITSELF here. A workflow_run arm could
# never do that for itself (the #970/#981 self-reference lesson),
# but a scheduled query against the Actions API has no such
# constraint - if the patrol stops running, its own entry in this
# table goes late from whatever run DOES execute (the liveness job
# rides the same workflow, so this row is the belt to that job's
# braces; the runbook names the manual command as the final
# fallback).
# shellcheck shell=bash
# shellcheck disable=SC2154  # now/lookback_hours/REPOSITORY and the helper
# functions come from scripts/patrol-modes/patrol_lib.sh, sourced by the
# dispatcher before this file; a mode body cannot be linted standalone.
require REPOSITORY
gh_bin="${GH:-gh}"
# The watch table is workflow-file:display-name:period:grace. The
# runs API's workflow endpoint takes a workflow ID or FILE NAME,
# not the display name (a name-based path 404s, verified live), so
# the file is the key and the display name is what the output
# shows a human - the name is what the Actions tab, the watch
# lists and the runbook all use.
WATCHED_SCHED='stale.yml:Stale Issues:24:36
marketplace-auto-qa.yml:Marketplace Auto-QA:24:36
console-registry-drift.yml:Console Registry Drift Check:24:36
console-render-smoke.yml:Console Render Smoke Test:24:36
startup-failure-patrol.yml:Startup Failure Patrol:24:36
fuzz.yml:JSON Fuzzing:168:36
codeql.yml:CodeQL Analysis:168:36
scorecard.yml:OpenSSF Scorecard:168:36'
now_epoch="$(date -u -d "${NOW:-$(date -u '+%Y-%m-%dT%H:%M:%SZ')}" +%s 2>/dev/null)" \
  || now_epoch="$(date -u +%s)"
late_count=0
while IFS=':' read -r wf_file wf_name period_h grace_h; do
  [ -n "$wf_file" ] || continue
  # One query per watched workflow, newest-first, one run needed:
  # the newest run's created_at is the liveness signal. A failed
  # query is fatal (exit 1) for the same reason list-runs treats
  # it as fatal: a dead patrol must never report a false
  # all-clear, and here the all-clear IS the output.
  if ! newest_json="$("$gh_bin" api \
    "repos/${REPOSITORY}/actions/workflows/${wf_file}/runs?per_page=1" \
    --jq '.workflow_runs[0].created_at // empty' 2>&1)"; then
    echo "startup_failure_patrol.sh: check-liveness: gh api failed for workflow=${wf_file}: ${newest_json}" >&2
    exit 1
  fi
  # A workflow with zero runs ever is late by definition: it has
  # never executed, so nothing about it is live (the patrol itself
  # sat in this state between its landing and its first cron).
  if [ -z "$newest_json" ]; then
    if [ "$late_count" -eq 0 ]; then
      print_liveness_header
    fi
    printf -- '- `%s` (`%s`): **no runs found** (never executed; expected only between its landing and its first cron)\n' "$wf_name" "$wf_file"
    late_count=$((late_count + 1))
    continue
  fi
  newest_epoch="$(date -u -d "$newest_json" +%s 2>/dev/null)" || continue
  age_h=$(( (now_epoch - newest_epoch) / 3600 ))
  limit_h=$(( period_h + grace_h ))
  if [ "$age_h" -ge "$limit_h" ]; then
    if [ "$late_count" -eq 0 ]; then
      print_liveness_header
    fi
    printf -- '- `%s` (`%s`): newest run %s is %sh old (limit %sh = %sh period + %sh grace)\n' \
      "$wf_name" "$wf_file" "$newest_json" "$age_h" "$limit_h" "$period_h" "$grace_h"
    late_count=$((late_count + 1))
  fi
done <<EOF3
$WATCHED_SCHED
EOF3
