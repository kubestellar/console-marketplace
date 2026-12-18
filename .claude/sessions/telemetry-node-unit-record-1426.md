# Session notes: node-unit-summary record, script half (tracker #1426 fold)

Branch: `telemetry/node-unit-record-1426`, off `11cc699` (2026-12-18).

## The finding

Filed at 13:26 UTC via the hive relay; the relay consolidated it into the
triage tracker #1426 (reason `component:ts-unit-tests.yml`), so the full
body was re-posted as a fold comment at 16:04 UTC and the tracker claimed
(`hive/claimed-by-telemetry`, 16:07 UTC).

The gap: `python-unit-tests.yml`'s "Run node unit tests with coverage"
step runs all 43 `tests/*.test.mjs` suites (421 tests) at a hard 100%
coverage gate and leaves no `*_SUMMARY` record - verified on green run
50256932539 (one structured line total, the pytest record) and red run
50295452149 (the `# fail 1` lived only as TAP free text; the pytest step
is skipped after the node step fails, so its record never fires on the
failure path).

## What landed on this branch

- `scripts/node_unit_summary.py`: the `NODE_UNIT_TESTS_SUMMARY` record
  (job/status/tests_total/tests_passed/tests_failed/tests_skipped/
  overall_status), counts parsed from the node step's own TAP lines via
  `--tap-file`/stdin, `step_summary_io` writer for the Summary-tab table,
  the #1407 env-default guards on both `--status` (NODE_UNIT_STATUS) and
  `--job` (JOB), emit-before-exit contract.
- `tests/test_node_unit_summary.py`: 28 tests, 100% line and branch
  coverage on the script (verified with the ops venv's coverage 7.x).
- `tests/node-unit-summary-drift.test.mjs`: 14 arms, both directions -
  the unwired state (the runbook keeps the not-yet wording while
  `python-unit-tests.yml` carries no executed `node_unit_summary.py`
  line), the wired state's mirror, SLO 9, the README row, and the
  source-derived unit-test count arm (the #1405 shape).
- `runbooks/python-ts-unit-tests-ci-summary-gap.md`: the node-arm
  section (Current Status with the not-yet-wired wording, the record's
  key table, the Applying-the-Fix YAML for the workflows lane, the
  Node-arm Verification section).
- `runbooks/SLO.md` row 9 and the README row: the node arm's script half
  recorded, workflow half marked parked.
- `runbooks/auto-qa-pipeline-failure.md`: the family enumeration line
  (the #1439 contract), plus the `SCRIPT_TO_RECORD` entry in
  `tests/record-family-enumeration-drift.test.mjs` so the watch-list
  mapping knows the record once the workflow half lands.

## Verification on this branch

- node battery: 435/435 at the 100% lines/branches/functions gate
  (includes the new 14-arm drift suite).
- python battery: 1117 passed + 1 xfailed, coverage 100% (2444 stmts).
- shell suites: patrol 708/0, branch-protection 5/5.
- `validate_marketplace.py --mode static`: 104 passed, 0 errors (the
  first run reddened the jscpd ratchet at 11 clones over the baseline
  10 - the monitor_summary.py precedent's rewording fix applied to the
  shared docstring-tail span; the ratchet reads 10/10 after).
- `check_workflow_paths.py` OK, `check_workflow_inline_drift.py` OK.

## The parked workflow half

The invoking step is one `if: always()` summary step after the node step
(exact YAML in the runbook's Applying-the-Fix section): the node step
gains `id: node-tests` and a `tee node-tap.log`, the summary step reads
`steps.node-tests.outcome` and the TAP file. This lane's token cannot
push workflow files; a workflows-capable lane applies the spec and flips
the drift suite's wiring pins in the same change.
