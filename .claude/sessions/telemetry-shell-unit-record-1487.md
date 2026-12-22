# Session notes: shell-unit-summary record, wired on landing (issue #1487)

Branch: `telemetry/shell-unit-record-1487`, off `59d677d` (2026-12-22).

## The finding

Filed 17:00 UTC via the hive relay; the first create was auto-consolidated
onto the dedupe advisory checklist #1426 (reason
`component:python-unit-tests.yml`), so the finding was re-filed standalone
with `--no-consolidate <reason>` per the #1376/#1419 precedent, landing as
issue #1487 at 17:01 UTC. The claim was refused by the filed-for-help
marker; the start-record comment (17:02 UTC) plus the PR are the two work
signals (the #1376/#1419 precedent again).

The gap: the three shell regression suites (patrol 714 + branch-protection
5 + card-coverage 37 = 756 assertions on a main run, three times the
pytest arm) left no `*_SUMMARY` record - verified on green main run
51068061326 (2026-12-22): the job log's only structured line is the pytest
record from `conftest.py`; the shell step's verdicts live in free text in
two formats (`Results: N passed, M failed`, `PASS: N   FAIL: M`). The
failure path was the unmeasured path: a red shell suite skips the pytest
step, so the workflow's one record never fires where it matters most.

## What landed on this branch

- `scripts/shell_unit_summary.py`: the `SHELL_UNIT_TESTS_SUMMARY` record
  (job/status/assertions_total/assertions_passed/assertions_failed/
  overall_status), counts parsed from the runner's own verdict line via
  `--suite-log`/stdin, `step_summary_io` writer for the Summary-tab table,
  the #1407 env-default guards on `--status` (SHELL_UNIT_STATUS) and
  `--job` (JOB), emit-before-exit contract. One job per suite
  (`apply-branch-protection` / `startup-failure-patrol` /
  `card-test-coverage`): one record per suite run, never an aggregate.
- The three runners' tails (`scripts/test_apply-branch-protection.sh`,
  `scripts/test_startup_failure_patrol.sh`,
  `scripts/test_check-card-test-coverage.sh`): the same tail after each
  suite's own verdict lines - derive `suite_status` from the runner's FAIL
  counter, pass `--job <own suite>`, hand the script the runner's own
  verdict line through a process substitution, emit before the exit
  verdict. The conftest.py shape applied to shell: NO workflow edit
  needed (the runners are invoked by name and $GITHUB_STEP_SUMMARY is a
  runner env var), so unlike the node arm nothing is parked.
- `tests/test_shell_unit_summary.py`: 31 tests, 100% line and branch
  coverage on the script.
- `tests/shell-unit-summary-drift.test.mjs`: 22 arms, both directions -
  the runbook, SLO 9, the README row, the three runners' wired tails, and
  the per-runner job-leg and status-derivation pins (a copy-paste between
  the three tails passing another runner's job leg reddens there).
- `runbooks/python-ts-unit-tests-ci-summary-gap.md`: the shell-arm section
  (why no workflow edit is needed, the record's key table, the polarity
  rules, the Shell-arm Verification section with the source-derived count).
- `runbooks/SLO.md` row 9: widened to all four arms (pytest, TypeScript,
  node, shell), the README row, and the auto-qa runbook's family
  enumeration extended with the shell arm's record (the #1439
  both-directions contract).

## Verification on this branch

- node battery: 503/503 at the 100% lines/branches/functions gate
  (includes the new 22-arm drift suite).
- python battery: 1196 passed + 1 xfailed + 21 subtests, coverage 100%.
- shell suites: patrol 714/0, branch-protection 5/5, card-coverage 37/37;
  each emits its record on the tail (the red arm verified by injected
  failure on the branch-protection runner: record emits with
  `status: "fail"`, the runner's exit code stays 1).
- `validate_marketplace.py --mode static`: 104 passed, 0 errors. The first
  run reddened the jscpd ratchet (15 clones over the baseline 10 - five
  new pairs of docstring/boilerplate spans shared verbatim with
  `ts_unit_summary.py` and `node_unit_summary.py`); reworded those spans
  per the #1454 precedent (the node-unit session's same fix) and the
  ratchet reads 10/10 with zero new clones.
- `check_workflow_paths.py` OK, `check_workflow_inline_drift.py` OK.
- shellcheck 0.11.0 (the workflow's pinned version) at the workflow's
  `--severity warning`: clean on the three modified runners and the whole
  scripts tree.
- Record-family enumeration suite green with the new member named in the
  auto-qa enumeration (both directions).

## The polarity decision worth remembering

The verdict line is one grammar unit carrying both counts, so a
digit-lookalike in either count refuses the WHOLE line (both legs unknown)
rather than recording a half-measured line - the node sibling's per-key
shape does not apply here because the node TAP prints one line per count
key while the shell runners print one line with both. The unit test
originally asserted the node shape, failed, and was corrected to pin the
honest semantics.

## No parked half

Nothing waits on a workflows-capable lane: the emission rides the runners'
own tails. The one live follow-up is observational only - the next
`python-unit-tests.yml` run on main after this lands must emit the three
records (the PR's own CI run is the first).
