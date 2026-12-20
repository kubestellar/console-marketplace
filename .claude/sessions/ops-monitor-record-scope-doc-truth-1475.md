# operations session: console-marketplace #1475 (monitor-summary record-scope doc truth)

Date: 2026-12-20 (~08:30-10:30Z). Branch:
ops/monitor-summary-record-scope-doc-truth, one commit on main c8fba08.

## The finding (verified, not just read)

The #1465 repair (#1468, merged 2026-12-19 05:52Z) fixed both workflow
defects but left four doc surfaces asserting the PRE-repair state or an
over-broad claim, and the postmortem's action item 4 (owner:
operations, "to file") was never filed:

1. runbooks/monitor-ci-summary-gap.md Verification section still
   taught the no-checkout watcher as CURRENT ("the wired watcher step
   runs without a checkout inside the watch job... honest
   0-with-status-carried fallback") - the exact rationalization the
   postmortem names as the defect's own cover story, contradicted by
   the workflow's own checkout step two lines into the file.
2. The same runbook's Current Status, SLO 29's row (both mechanism and
   measurement columns) and the README row all claimed "every
   completed run of both workflows" emits the record. Falsified live:
   the watcher's watch job gates on the monitor concluding
   failure/startup_failure, so every green-source watcher run skips
   the whole job (run 50601148592: single job "watch: skipped", zero
   steps). 279 of the watcher's 300 runs are this class. The if:
   always() step lives INSIDE the gated job.
3. The runbook's and the script docstring's "the watcher has never
   observed a monitor failure since landing" / "all 100 of its runs
   concluded skipped" claims - the watcher fired 21 times in the
   2026-12-19 incident window (02:12:12Z-05:23:51Z), filed #1462,
   posted 20 Still-down comments.
4. No drift arm held any of these: the wiring pins are presence-keyed
   (an executed line invokes the script), the doc arms pin wording
   that no longer matched the tree.

## The delivery

- runbooks/monitor-ci-summary-gap.md: skipped-run paragraph corrected
  (watcher's gated class + the incident window's record), Current
  Status scoped (monitor: every completed run; watcher: FIRING runs;
  green-source class is the monitor's close-on-recovery territory),
  Verification bullet rewritten to the post-repair checkout truth.
- runbooks/SLO.md row 29: measurement column scoped to the monitor's
  every-completed-run class and the watcher's firing class; mechanism
  column the same scoping.
- README.md monitor row: same scoping.
- scripts/monitor_summary.py docstring: the never-observed claim
  replaced with the gate fact and the incident window.
- runbooks/postmortems/2026-12-19-monitor-summary-wiring-loop.md:
  action item 4 updated with the filed issue number and the completed
  evaluation.
- tests/monitor-summary-drift.test.mjs: six new arms (27 total),
  keyed to the watch job's own gate, holding the corrected wording in
  both directions: the overclaim phrases are forbidden while the gate
  exists, the scoping phrases required, the pre-repair no-checkout
  teaching forbidden, the post-repair checkout truth required, the
  SLO 29 and README rows scoped, and a non-vacuity guard so a future
  gate edit forces the wording flip.

## Red-first verification (both directions)

- Pristine main docs + new arms: 4 fail (exactly the overclaim
  surfaces), 23 pass.
- Fixed docs, gate removed (simulated): 1 fail (the mirror arm
  forcing the scoping wording's drop), 26 pass.
- Fixed tree: 27/27.

## The action-item-4 evaluation (in the issue body)

Surveyed all ten wiredIn-carrying suites: the four patrol-family
suites already carry truth arms (console-guard shape, record legs,
status-note wiring state); the summary-family suites key their
wiring-state arms on invocation presence with runbook-wording
anchors. The scan-family chains are two-state but their dependencies
are unconditional single jobs (no both-skipped class reachable), so
the #1465 defect-1 shape does not reproduce there; the monitor suite
is the only one whose chain evaluates mutually exclusive gates, and
it now carries both its expression-truth pins (landed in #1468's
follow-up) and these doc-truth arms.

## Full battery

node 466/466 (baseline 460 + 6 new); python 1156 passed + 1 xfailed;
patrol shell 708/708; validate_marketplace static 0 errors / 104
passed; check_workflow_paths OK; check_workflow_inline_drift OK.
