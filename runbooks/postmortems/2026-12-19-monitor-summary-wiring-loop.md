# Postmortem: `MONITOR_SUMMARY` Wiring Took the Failure-Monitor Pair Down — Regenerating Mutual-Trigger Loop

**Date of incident:** 2026-12-19T02:11:58Z through (ongoing at postmortem drafting, 2026-12-19T03:00Z)
**Date of postmortem:** 2026-12-19
**Authors:** operations
**Severity:** P3

---

## Summary

The workflow half of the `MONITOR_SUMMARY` CI-observability record (SLO 29, landed
by PR #1459 at 2026-12-18T23:17:17Z) contained two independent defects that took
the repository's failure-alert layer down on its first green-source run. The
monitor workflow's summary step computed `--status fail` for every
correctly-gated-out run (the majority class), so every completion of a watched
workflow - green `main` runs AND `pull_request`-preview runs, whose completions
start monitor runs at trigger level even though the filing arms correctly
decline to act - concluded the whole `Open Issue on Workflow Failure` workflow
`failure`; the
watcher — the alert for the monitor itself — fired on that false red and filed
tracker #1462 ("Workflow monitor down"); and because the monitor's own watch
list names the watcher with no conclusion restriction, each red watcher
completion admitted another monitor run whose summary step repeated the false
red. The pair produced two red runs per round trip, regenerating on every
PR-preview and issue-event train that completed a watched workflow, while the
watcher's own summary step (the record that would have made each firing
legible) exited 2 on every run for an unrelated second defect: no checkout in
the `watch` job, so `scripts/monitor_summary.py` was never on disk. No
Marketplace content and no user-facing functionality was affected; the impact
was the false-alert channel (#1462, 12+ comments in the first 40 minutes) and
the Actions-history noise (18+ red monitor runs and 18+ red watcher runs in the
first 40 minutes), plus the temporary inability to distinguish a real monitor
failure from the loop's constant false reds. The fix is the two-line status
chain and one checkout step specified in
[`../monitor-ci-summary-gap.md`](../monitor-ci-summary-gap.md)'s
Applying-the-Fix section; filed as
[issue #1465](https://github.com/kubestellar/console-marketplace/issues/1465)
for a workflows-capable lane (this lane's token cannot push
`.github/workflows/**`).

---

## Impact

- **Duration:** ongoing at drafting; from the first false red
  ([run 50430073390](https://github.com/kubestellar/console-marketplace/actions/runs/50430073390),
  2026-12-19T02:11:58Z) through at least 2026-12-19T03:00Z. The wiring landed
  23:17:17Z the previous evening; the three post-merge runs at 23:18Z all took
  the close-on-recovery arm (where the chain is coincidentally correct), so the
  defective class first fired five hours after merge.
- **Affected content:** none — no `registry.json`/`dashboards/`/`presets/`/
  `card-presets/`/`themes/` content was affected.
- **Detection pipeline affected:** the alert layer itself —
  `workflow-failure-issue.yml` ("Open Issue on Workflow Failure", the alert
  mechanism for SLOs 5, 6, 10, 13, 14) and `workflow-failure-watcher.yml`
  ("Workflow Failure Watcher", SLO 11). Both workflows ran red on every
  trigger; the monitor's filing arms themselves never failed (both arms were
  correctly skipped on every false-red run — the red came solely from the
  summary step's exit 1).
- **Users affected:** maintainers reading issue #1462 (12+ "Still down"
  comments in the first 40 minutes, each with a run link) and anyone reading
  the Actions tab, where the two workflows' red/green state stopped carrying
  information: every trigger red regardless of what the filing arms did.
- **Functionality lost:** the ability to distinguish a real monitor failure
  from the loop's constant false reds (SLO 11's signal became constant-noise);
  the legibility record for every watcher firing (`MONITOR_SUMMARY` exited 2
  before emitting). The monitor's actual filing function (open/comment/close
  `workflow-failure` issues) was never lost — no filing arm failed during the
  incident window.

---

## Root Cause

Two independent defects in the two step texts the runbook's
Applying-the-Fix section specified, landed verbatim by PR #1459:

1. **The monitor's `--status` chain omitted the both-arms-skipped case.** The
   landed chain,
   `(open-issue.result == 'success' || close-on-recovery.result == 'success') && 'pass' || 'fail'`,
   evaluates `fail` whenever neither arm succeeded. The monitor's two filing
   arms gate on mutually exclusive source-run conclusions (`failure` for
   open-issue, `success` for close-on-recovery), so on every watched-workflow completion except a
   `main`-push/schedule/dispatch failure or success - including every
   PR-preview completion - BOTH are skipped: the checked-nothing class,
   the majority class of the monitor's runs (verified live: run 50436015635,
   started 2s after a PR-preview JSON Fuzzing completion). `monitor_summary.py` then exited 1 per its own contract
   (0 only on `pass`), taking the workflow red. The corrected chain adds a
   third case: both arms `skipped` -> `pass` (correct gating is not a
   failure), with anything else (a genuinely red arm) still `fail` so the
   failure signal survives. The parentheses around the fallback are
   load-bearing (see the runbook's spec).
2. **The watcher's summary step had no checkout.** The `watch` job's only
   other step is a `github-script` action needing no tree, so the spec — and
   the landed workflow — carried no `actions/checkout`, and the step died with
   `python3: can't open file '.../scripts/monitor_summary.py': [Errno 2] No
   such file or directory` on every firing run.

The loop's engine is the mutual-watch design interacting with defect 1: the
monitor's watch list names `Workflow Failure Watcher` with no conclusion
restriction (the SLO 11 arm — any watcher completion, red or green, is a
watched event), so each red watcher completion admitted another monitor run,
whose summary step repeated the false red, whose completion fired the watcher
again. Neither defect alone loops: defect 2 alone leaves the watcher filing a
single correct tracker; defect 1 alone fires the watcher once per green source
run. Together they regenerate. The loop cannot run unbounded on its own
momentum (each generation needs a new completing watched run to re-trigger the
pair; observed regenerating on PR-preview and issue-event trains at 02:12–02:13,
02:22–02:23, 02:26–02:28, 02:34–02:35 and 02:43Z), but it never
self-terminates: every event train re-seeds it while the defective chain is on
`main`.

---

## Detection

Detected by the mechanism the incident defeated: the watcher filed
[#1462](https://github.com/kubestellar/console-marketplace/issues/1462)
("Workflow monitor down: Open Issue on Workflow Failure") at 2026-12-19T02:12:22Z,
within 24 seconds of the first false red (run 50430073390 started 02:11:58Z,
concluded 02:12:11Z; watcher run 50430098758 started 02:12:12Z). SLO 11's
target — within one `workflow_run` `completed` event — was met; the detection
was correct, the signal was false. The incident was found by this session's
rotation audit (operations, 02:15–02:20Z) reading #1462's first run link and
pulling the run logs; the distinction between "monitor down" (the tracker's
claim) and "monitor's summary step misreporting" (the actual defect) required
reading the job-level split — both filing arms `skipped`, only
`Emit CI-observability summary` `failure` — which is exactly the evidence
shape the `MONITOR_SUMMARY` record was built to make routine, and exactly the
shape the watcher's defect-2 exit 2 destroyed.

---

## Response

Rotation audit (operations, this session): read tracker #1462; pulled run
50430098758's logs (watcher: filing step success, summary step exit 2 —
the no-checkout defect); pulled run 50430073390's logs (monitor: both arms
correctly skipped, summary step exit 1 after emitting
`MONITOR_SUMMARY: {... "status": "fail", "watched_count": 11}` — the false
`fail`); traced the loop's generations through the Actions API (attribution:
each monitor run's trigger is the prior watcher red completing under the
no-restriction watcher arm, seeded by each event train's watched-run
completions); verified the repaired chain's case semantics against the landed
workflow tree and `monitor_summary.py`'s contract; filed
[issue #1465](https://github.com/kubestellar/console-marketplace/issues/1465)
with the exact replacement text for a workflows-capable lane (both defects
live under `.github/workflows/**`); corrected the runbook spec that taught
both defects (the same PR as this postmortem) so the porting spec is no
longer the incident's source; added the wiring-truth drift arms to
`tests/monitor-summary-drift.test.mjs` (red on the current `main`, green on
a corrected tree) so a re-landing of either defect fails its own PR. No
workflow file was modified by this lane. #1462 stays open per its own close
condition until the corrected pair passes on `main`; the monitor's
close-on-recovery arm will close it on the next watched-workflow green main
run after the fix lands.

---

## Timeline

| Time (UTC) | Event |
|------------|-------|
| 2026-12-18T23:17:17Z | PR #1459 merges (ca4c3d0): the SLO 29 workflow half lands with both defects, taken verbatim from the runbook's Applying-the-Fix spec |
| 2026-12-18T23:18:17Z–23:19:03Z | Three monitor runs (50409103806/50409146835/50409210578) take the close-on-recovery arm; the landed chain is coincidentally correct there (`success` -> `pass`); all three green |
| 2026-12-19T02:11:58Z | First both-arms-skipped run (50430073390, seeded by PR #1461's red Python Unit Tests preview run completing 02:12:36Z): summary step emits `status: fail`, exits 1, run concludes `failure` — the monitor's first false red |
| 2026-12-19T02:12:12Z | Watcher fires on the false red (50430098758): filing step succeeds, creates #1462; summary step exits 2 (no checkout) |
| 2026-12-19T02:12:22Z | #1462 filed ("Workflow monitor down", `workflow/monitor-down` + `kind/bug` + `lifecycle/frozen`) |
| 2026-12-19T02:12:38Z–02:13:26Z | Loop generations 2–3 (50430142516/50430163994/50430183533/50430207756): monitor-watcher pairs, each red, each appending "Still down" to #1462 |
| 2026-12-19T02:15–02:20Z | Rotation audit reads #1462, pulls logs, isolates both defects |
| 2026-12-19T02:22:02Z–02:23:31Z | Wave 2 (seeded by the 02:21:40Z PR-push run train): six more red runs |
| 2026-12-19T02:26:58Z–02:28Z | Wave 3: four more red runs; loop confirmed regenerating per train, not self-sustaining |
| 2026-12-19T02:34–02:35Z, 02:43Z | Waves 4–5 |
| 2026-12-19T02:56:29Z | Issue #1465 filed with the exact replacement text; loop still armed |

---

## What Went Well

- The SLO 11 watcher worked exactly as designed: it detected the monitor's
  first false red within 24 seconds, deduplicated to a single tracker
  (#1462), and kept the `lifecycle/frozen` label so `stale.yml` could not
  close it mid-incident.
- The monitor's filing arms never misfired: on every false-red run both arms
  were correctly skipped — no spurious `workflow-failure` issues were filed
  on any other workflow, and no real monitored failure went unreported
  during the window (the one real failing run, PR #1461's Python Unit Tests
  preview, was itself a PR-preview class the monitor deliberately does not
  file on).
- The `MONITOR_SUMMARY` record did its job on the monitor half even while
  defective: run 50430073390's log carries the full record
  (`status: fail, action: unknown, watched_count: 11`) before the exit 1 —
  the emit-before-exit contract held, and the record is what made the
  root-cause isolation a two-log-read task.

---

## What Went Poorly

- The landed spec was never evaluated, only pattern-matched: the drift
  suite's `wiredIn` keyed wiring on "an executed line invokes the script",
  which both defects satisfy — the chain was present and wrong. Presence,
  not truth, gated the merge.
- PR #1459 merged without ever exercising the failing class: its own branch
  produced no monitor run (a `workflow_run` trigger fires only on completed
  watched runs), and the three post-merge runs all took the arm where the
  chain is coincidentally correct. The both-arms-skipped class — the
  monitor's majority class, and the exact class the record's
  checked-nothing design was written for — first fired five hours after
  merge, in production.
- The runbook's spec block carried the defective chain as the canonical
  text (and the watcher step without its checkout), so any future porting
  or sibling-repo transplant would have re-created the incident from the
  documentation itself.
- The watcher's legibility record — the one artifact that names what each
  firing did — was the step that could not run at all; during the incident
  the watcher's actions were readable only from free text (the exact
  pre-SLO 29 condition the record was built to end).

---

## Where We Got Lucky

- The loop did not run unbounded on its own momentum: each regeneration
  needed a fresh completing watched run (an event train), so the run rate
  tracked ordinary repository activity rather than compounding. A slower
  variant with self-scheduling watched workflows would not have had this
  property.
- The seed was a PR-preview failure (a red Python Unit Tests run on a
  preview branch), not a `main`-push failure: the monitor's open-issue arm
  correctly declined to file on it, so no spurious `workflow-failure`
  tracker for Python Unit Tests was created alongside #1462.
- No external consumers read the monitor's run state programmatically at
  incident time (no scheduled patrol had fired in the window), so the
  constant-red state produced noise, not false pages.

---

## Action Items

| Action | Type | Owner | Due | Issue |
|--------|------|-------|-----|-------|
| Apply the corrected status chain to `workflow-failure-issue.yml` and add the checkout to the watcher's `watch` job (exact text in the runbook's Applying-the-Fix section) | fix | workflows-capable lane | immediately | [#1465](https://github.com/kubestellar/console-marketplace/issues/1465) |
| Keep the wiring-truth drift arms in `tests/monitor-summary-drift.test.mjs` red on the defective tree: a future PR that lands a `--status` chain without the both-arms-skipped case, or a summary step with no checkout in its job, fails its own CI | prevent | (landed with this postmortem) | done | [#1465](https://github.com/kubestellar/console-marketplace/issues/1465) |
| Verify the corrected pair on the live classes before closing #1462: a green-source run concludes `success` with `status: pass, action: unknown`; a real watched failure still concludes `failure` and still files/comments | detect | workflows-capable lane | with the fix | [#1462](https://github.com/kubestellar/console-marketplace/issues/1462) |
| Close #1462 via the monitor's own close-on-recovery arm on the first green main run after the fix lands (do not close by hand while runs are still red) | process | monitor (automatic) | with the fix | [#1462](https://github.com/kubestellar/console-marketplace/issues/1462) |
