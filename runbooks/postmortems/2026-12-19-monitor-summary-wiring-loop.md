# Postmortem: Monitor-Summary Wiring Took the Failure-Monitor Pair Down (Regenerating Red-Run Loop)

**Date of incident:** 2026-12-18T23:17Z to 2026-12-19 (repaired same day)
**Date of postmortem:** 2026-12-19
**Authors:** scanner
**Severity:** P3

---

## Summary

PR #1459 (the folded ask on issue #1457) landed the `MONITOR_SUMMARY`
record wiring for the failure-monitor pair on 2026-12-18T23:17Z with two
defects: the monitor's summary-step `--status` expression read `fail` for
every correctly-gated-out run (a green source run skips both filing arms
by their mutually exclusive conclusion gates, and the two-state chain
evaluated that as failure), and the watcher's summary step had no
checkout and died `No such file or directory` (exit 2) on every firing
run. The first defect made every green-source run of `Open Issue on
Workflow Failure` conclude `failure`; the watcher (watching the monitor
with no conclusion restriction) filed tracker #1462 on the false red;
each watcher completion re-triggered the monitor, whose summary step
re-failed - a regenerating monitor-watcher red-run loop, two red runs per
round trip on every event train that completed a watched workflow. The
monitor was never actually broken (both filing arms gated correctly the
whole time); the incident was a false-red alert storm, not a detection
gap. Resolved by the three-state `--status` chain (both-arms-skipped is a
pass), the watch job's checkout with an explicit `contents: read` grant,
and drift pins holding both corrected shapes.

---

## Impact

- **Duration:** ~5.5 hours of false-red regeneration (2026-12-18T23:17Z
  merge to the 2026-12-19 fix), with the loop first observed live at
  02:11:58Z and still regenerating at 04:30Z (19 failing monitor runs and
  18 failing watcher runs in the last 100 each at repair time; 18 "Still
  down" comments accumulated on tracker #1462).
- **Affected content:** None - no `registry.json`/dashboards/presets/
  card-presets/themes content was affected.
- **Detection pipeline affected:** `workflow-failure-issue.yml` (the
  alert layer for SLOs 5, 6, 10, 13, 14) and
  `workflow-failure-watcher.yml` (SLO 11) - both concluded `failure` on
  healthy runs; the monitor's real filing arms (issue open/comment/close)
  kept working throughout.
- **Users affected:** None directly. Indirect: maintainers reading the
  Actions tab saw a permanently red alert layer (noise that trains
  responders to ignore red), and tracker #1462 accumulated auto-filed
  false alarms (the "Still down" comments that describe a healthy
  monitor).
- **Functionality lost:** No failure detection was lost; the loss was
  signal quality - every green-source monitor run read as a failure, and
  the watcher's `MONITOR_SUMMARY` record (the leg SLO 29 exists for)
  never emitted at all (the step exited 2 before printing).

---

## Root Cause

Two independent defects in the same PR, both in the wiring layer the
runbook's `Applying the Fix` spec taught verbatim - the spec itself was
the source of both, which is why the fix corrects the spec alongside the
workflows:

1. **The fail-on-green `--status` chain** (the loop's engine): the
   monitor's summary step computed `--status` as
   `(open-issue.result == 'success' || close-on-recovery.result == 'success') && 'pass' || 'fail'`.
   The two filing arms' gates are mutually exclusive by construction
   (open-issue: source `failure`; close-on-recovery: source `success`),
   so on the majority class - a green source run - BOTH arms are
   `skipped`; `success || success` is false, the chain yields the literal
   `fail`, and `monitor_summary.py` exits 1 per its own contract
   (`return 0 if args.status == "pass" else 1`). Every correctly-gated-out
   run therefore concluded the whole workflow `failure`.
2. **The watcher's checkout-less summary step**: the `watch` job never
   checked out the repository, so its summary step
   (`python3 scripts/monitor_summary.py ...`) died on every firing run
   with `python3: can't open file '.../scripts/monitor_summary.py':
   [Errno 2] No such file or directory` (exit 2). The filing step above
   it succeeded (#1462 exists), but the record the step exists to emit
   never existed - and the pre-incident spec had rationalized the missing
   checkout as an "honest `0` watched_count fallback," documenting the
   defect as a feature.

The loop closed because the two halves watch each other: the monitor's
watch list names `Workflow Failure Watcher` with no conclusion
restriction (SLO 11's mutual-watch design), so each watcher completion -
including its own red ones - admitted another monitor run, whose summary
step repeated defect 1.

Why it shipped green: the drift suite keyed wiring on "an executed line
invokes the script" (`wiredIn`), which both defects satisfy - the chain
was present and wrong. PR #1459's branch pushes never exercised the
failing class at all (a `workflow_run` trigger fires only on completed
watched runs, and the PR's own CI never completed one), and the three
post-merge runs at 23:18Z all took the close-on-recovery arm - the one
shape where the landed chain happens to be correct. The first
both-arms-skipped run (50430073390, 2026-12-19T02:11:58Z) was the first
time the false `fail` fired.

---

## Detection

Detected by the operations lane while reviewing the wiring's first
post-merge runs (issue #1465, filed 2026-12-19T02:56:43Z), roughly 45
minutes after the first false red (run 50430073390, 02:11:58Z). The
tracker the loop itself filed (#1462, "Workflow monitor down: Open Issue
on Workflow Failure") was the alarm - but it described a healthy monitor
as down, which is the incident's own irony: the SLO 11 watcher worked
exactly as designed and filed on a red monitor run; the red was false.
Detection-to-triage was within the SLO 11 target (one `workflow_run`
completed event); the gap was merge-to-first-firing (~2.9 hours, the
first both-skipped class after the 23:17Z merge), not
firing-to-detection.

---

## Response

The operations lane diagnosed both defects with live run evidence (issue
#1465 names every run ID and the exact replacement text) and filed the
spec-carrying issue for a workflows-capable lane. The scanner lane
(this fix) applied both replacements, corrected the runbook's
`Applying the Fix` spec so a future port cannot re-create the incident,
and added red-first drift pins to `tests/monitor-summary-drift.test.mjs`
(the four new pins fail against the defective tree and pass against the
corrected one). The `auto-qa-pipeline-failure.md` triage steps were
followed for the workflow pair; #1462 closes via the monitor's own
close-on-recovery arm on the first green post-fix run, per its stated
close condition - no hand close while runs are still red.

---

## Timeline

| Time (UTC) | Event |
|------------|-------|
| 2026-12-18T23:17:17Z | PR #1459 merges the `MONITOR_SUMMARY` wiring (commit `ca4c3d0`) |
| 2026-12-18T23:18Z | Three post-merge runs (50409103806/50409146835/50409210578) all take the close-on-recovery arm - the one shape the landed chain gets right; the defect stays hidden |
| 2026-12-19T02:11:58Z | Run 50430073390: the first both-arms-skipped run; the summary step emits `MONITOR_SUMMARY: {... "status": "fail" ...}` and exits 1 - the first false red |
| 2026-12-19T02:12:12Z | Watcher run 50430098758 fires on the false red: filing step succeeds (tracker #1462 filed 02:12:22Z), summary step dies exit 2 (no checkout) |
| 2026-12-19T02:12-02:50Z | The loop regenerates: paired red runs on every event train (50430142516/50430163994/... through 50433320754/50433347922), #1462 accumulating "Still down" comments |
| 2026-12-19T02:56:43Z | Issue #1465 filed with both root causes, live-run evidence, and the exact replacement text |
| 2026-12-19T04:29-04:30Z | Loop still live (runs 50443534164/50443638251 both fail with `JOB_STATUS: skipped` and `--status "fail"`); 18 "Still down" comments on #1462 |
| 2026-12-19 (fix) | This change: three-state `--status` chain, watch-job checkout with `contents: read`, corrected runbook spec, red-first drift pins, this postmortem |

---

## What Went Well

- The filing arms themselves never broke: every issue open, comment and
  close action through the incident succeeded - the SLO 5/6/10/13/14
  alert layer kept working under the noise.
- The SLO 11 watcher fired exactly as designed on the monitor's red
  runs and deduped correctly (one tracker, comment appends) - the
  mutual-watch design held.
- The `monitor_summary.py` script's own polarity contract
  (`exit 0 only on pass`) was correct throughout; the defect was purely
  in the caller's expression, so the fix needed no script change.

---

## What Went Poorly

- The wiring landed without any run of the failing class: a
  `workflow_run`-triggered workflow cannot be exercised by its own PR's
  CI, and the drift suite pinned presence (`wiredIn`), not truth - the
  chain was "wired" and wrong.
- The runbook's `Applying the Fix` spec taught both defects verbatim
  (the fail-on-green chain and the no-checkout watcher step, the latter
  rationalized as an honest-fallback feature), so the spec was a
  liability that could re-create the incident on any future port.
- The pre-incident spec's no-checkout rationale ("the record's
  watched_count leg reads the honest 0-with-status-carried fallback")
  described a step that exited 2 before emitting any record at all -
  the documentation asserted behavior the code never had.

---

## Where We Got Lucky

- The two filing arms' gates are mutually exclusive by construction, so
  the both-skipped class is the majority class (every green source run)
  - the false red fired on the first one, within hours, instead of
  lurking for weeks on a rare path.
- The loop's engine was a single expression; the repair admits a pure
  three-state rewrite with no script or schema change, and the watcher's
  fix was a mechanical checkout addition.
- No real monitor failure occurred during the storm window: a genuine
  red arm would have been indistinguishable in the noise (the failure
  signal still read `fail` in the record, but nobody could have told it
  from the loop's background radiation without reading the arms).

---

## Action Items

| Action | Type | Owner | Due | Issue |
|--------|------|-------|-----|-------|
| Correct the runbook's `Applying the Fix` spec (the three-state `--status` chain and the watcher checkout with `contents: read`) so a porting lane cannot re-create the incident | prevent | scanner | 2026-12-19 | [#1465](https://github.com/kubestellar/console-marketplace/issues/1465) |
| Red-first drift pins on both corrected shapes (fail on the defective tree, pass on the corrected one) in `tests/monitor-summary-drift.test.mjs` | prevent | scanner | 2026-12-19 | [#1465](https://github.com/kubestellar/console-marketplace/issues/1465) |
| This postmortem, indexed in `runbooks/postmortems/README.md` | process | scanner | 2026-12-19 | [#1465](https://github.com/kubestellar/console-marketplace/issues/1465) |
| Evaluate a truth-shaped drift arm for `wiredIn`-class pins (assert the expression's truth table, not just the invocation's presence) across the summary-family suites | prevent | operations | 2026-12-20 | [#1475](https://github.com/kubestellar/console-marketplace/issues/1475) |
| Let tracker #1462 close via the monitor's own close-on-recovery arm on the first green post-fix run (its stated close condition; no hand close while runs are red) | mitigate | monitor | auto | [#1462](https://github.com/kubestellar/console-marketplace/issues/1462) |
