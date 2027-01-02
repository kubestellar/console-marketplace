# Session: scanner-wire-push-dispatch-1604 (2027-01-01, scanner)

## What was done

Issue #1604's workflow half (the piece the issue, the runbook section,
SLO 34 and the mode's own header named for a workflows-capable lane;
the script half was already on the ci-maintainer's ready branch
`ci/port-push-dispatch-detector-1604`, head 950a566, offered as a
ready branch after the claim-relay refusal recorded on the issue).

This branch is built on top of that ready branch (base = main 4a56d4a,
the ready branch is 0 behind it), so the PR carries both halves: the
ci-maintainer's script half plus this lane's workflow half.

Delivered here:

- `.github/workflows/startup-failure-patrol.yml` - the
  `Check for push/dispatch startup failures` step (id push-dispatch,
  guard `if: always() && steps.list.outcome == 'success'`, capture of
  the mode's two-line output in one pass, #1317 write-ahead legs,
  select-tracker dedup onto `Workflow failure: push or dispatched run
  that never started`, #1471 exit-0 alarm branch) plus the
  PUSH_DISPATCH_STATUS / PUSH_DISPATCH_RUN_COUNT /
  PUSH_DISPATCH_ACTION bindings in the `Write patrol outcome record`
  step (the #1330 outcome mapping).
- `scripts/patrol-modes/patrol_lib.sh` - PUSH_DISPATCH_ACTION_VOCABULARY.
- `scripts/patrol-modes/patrol-summary.sh` - the seventh window's
  status/count/action legs, vocabulary guard, three pair-coherence
  refusals, dead-query exits, summary-table rows, printf leg block
  (additive after flaky_render_smoke, before lookback_hours).
- `scripts/startup_failure_patrol.sh` - the three contract-block env
  entries (the #1489 env-var derivation gate).
- `scripts/patrol-modes/push-dispatch-failure-count.sh` - header
  comment flipped to the landed state (the #1385 lesson).
- `scripts/patrol-suite/patrol-summary.test.sh` - 22 new assertions
  (detected/clean/absent/invalid status/invalid action/query_error/
  three coherence refusals/unknown-keeps-any-action/table rows) plus
  the three byte-shape record pins extended with the push_dispatch
  block.
- `tests/push-dispatch-wiring-drift.test.mjs` - NEW suite (12 tests),
  the both-directions wiring pin on the runbook section, SLO 34 row +
  note, README row, runbook index, the mode's query-shape ratchet.
- `tests/outcome-record-action-legs-drift.test.mjs` -
  PUSH_DISPATCH_ACTION added to MODE_ACTION_ENV, the record printf
  byte-shape pin extended, three new tests (legs, coherence arms,
  workflow action writes + bindings).
- `tests/issue-dedup-single-select.test.mjs` - site count 10 -> 11
  (the new alarm step's select-tracker call).
- `runbooks/scheduled-scan-alert-gap/detector-classes.md` - the
  workflow-half paragraph flipped to the wired state.
- `runbooks/SLO.md` - SLO 34 row + status note flipped.
- `README.md` - the runbooks-table row flipped.
- `runbooks/scheduled-scan-alert-gap/README.md` - the push-dispatch
  class added to the index (table row + section list).

## Gotchas hit

1. The SLO note split key: the note now opens "- **SLO 34's script
   half landed..." so a split on '- **SLO 34**' (with closing
   asterisks) misses it; the wiring suite splits on '- **SLO 34'
   (no closing asterisks), which matches both shapes.
2. A heredoc python edit dropped the '// ' prefixes on inserted
   comment lines in issue-dedup-single-select.test.mjs (SyntaxError:
   Unexpected identifier); fixed line by line.
3. The pytest import errors (52) in this pod are environment-shape
   (pytest module missing), identical on the base commit; CI runs
   pytest with the requirements file installed.

## Verification (this pod)

- patrol shell suite: 952/952 (930 on the ready branch).
- node battery: 639/639 (627 on the ready branch: +12 wiring suite).
- node coverage gate (CI shape): 100/100/100, exit 0.
- Python gates test_check_workflow_inline_drift + test_check_workflow_paths: 63/63.
- branch-protection suite: 5/5; jscpd ratchet 10 = baseline 10.
- inline-drift gate: OK (the new step's filing block is byte-identical
  to the siblings' after normalization).
- workflow YAML parses; the new step's run block passes bash -n.
- Live mode smoke: today clean (run_count=0); July window
  run_count=5 detected; June window run_count=3 detected.
- patrol-summary live smoke: detected/3/issue legs emitted; absent
  bindings read unknown on all three legs.

## Remaining

None for #1604 - both halves are on this branch. The PR closes the
issue (the docs' both-directions pins hold the wired state).
