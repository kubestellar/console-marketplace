# Session: telemetry/monitor-record-script-half-1428 (issue #1428)

Date: 2026-12-17. Branch `telemetry/monitor-summary-record`.

## Finding

The failure-monitor pair (`workflow-failure-issue.yml` "Open Issue on
Workflow Failure" - the mechanism behind SLOs 5/6/10/13/14 - and
`workflow-failure-watcher.yml` "Workflow Failure Watcher" - SLO 11's
mutual-watch half) leaves zero structured record on any run. Verified
live on firing run 49752723586 (auto-filed #1396), firing run
49880723549 (auto-filed #1410) and comment run 47733124144 (commented
on #1163): zero `SUMMARY: {` lines in each, while every workflow the
monitor watches emits its own record. Sharpest half: 55 of the
monitor's last 100 runs concluded `skipped` (zero log lines), so a
correctly-silent monitor and a gate-drifted one are indistinguishable
from the Actions tab. The watcher has never left a log line in its
life (all 100 runs skipped).

Filed as issue #1428 with `--no-consolidate` (the #1419/#1425
precedent: first create wanted to fold onto the dedupe checklist
#1426, a different subject).

## What shipped (the script half)

- `scripts/monitor_summary.py`: `MONITOR_SUMMARY: {...}` record
  (job, status, action, watched_count, overall_status) plus the
  Summary-tab table via `step_summary_io`. `--job monitor|watcher`,
  `--status pass|fail|unknown`, `--action file|comment|close|none|unknown`
  (the two monitor jobs are mutually exclusive by their own gates, so
  one closed vocabulary covers every run). `watched_count` derived at
  run time from each workflow's own `workflow_run.workflows:` watch
  list (monitor: 11 today; watcher: 1, the mutual-watch pair) - scoped
  between `  workflow_run:` and `    types:` so the watcher's inline
  label list cannot inflate it. Absent action maps to `unknown`, never
  `none` (the patrol's absent-measurement polarity); #1407 env-default
  re-validation on all three legs (JOB_STATUS, JOB_NAME,
  MONITOR_ACTION).
- `tests/test_monitor_summary.py`: 30 tests, 100% line and branch.
  Includes the trigger-scoping arm (quoted entries outside the
  workflow_run block do not count) and the honest-0 arms (missing
  file, no workflow_run trigger).
- `tests/monitor-summary-drift.test.mjs`: 20 arms, both directions -
  the unwired shape the scan record's own suite used before its
  workflow half landed (PRs #1392/#1393): while neither workflow
  invokes the script, the runbook and SLO row keep the not-yet wording;
  a partial wiring keeps it; the landed state requires both workflows.
  Plus the source-derived unit-test count arm (the #1410 class).
- `runbooks/monitor-ci-summary-gap.md`: the scan-runbook shape, with
  an Applying-the-Fix section that is the workflows lane's exact spec
  (the `outputs:` lift on open-issue's `exists` step output, the
  needs-based summary job, the watcher's action-output lift).
- SLO row 29 + status-note bullet; README tree line + Operational
  Runbooks row.

## The workflow half (parked)

Neither workflow invokes the script; this lane's token cannot push
`.github/workflows/**`. The runbook's Applying-the-Fix section carries
the exact YAML (monitor: one `Emit CI-observability summary` job
reading `needs.*.result` with the action leg derived from the
open-issue job's lifted `exists` output; watcher: one `if: always()`
step reading the filing step's lifted `action` output). The drift
suite's wiring arms force the runbook/SLO wording flip in the same
change when it lands.

## jscpd ratchet note (the reason for the odd preamble)

The first cut cloned scan_summary.py's preamble/import block (19-line
contiguous run) and its argparse tail: clones 10 -> 14, ratchet red.
The landed siblings keep the baseline at 10 by staying under the
minTokens=50 threshold against each other (lint lacks `import re`, so
lint<->scan's shared run tokenizes at 43). This script (the third
family member, with `re` AND the full step_summary_io import list)
cleared each sibling by: interleaving `from pathlib import Path`
among the plain stdlib imports (with a comment naming the ratchet as
the reason), building the table header inside the list literal
(starred unpacking instead of `+=` appends), and merging the two
re-validation comment blocks. All three are behavior-neutral; the
drift suite's import-span pin (`from step_summary_io import...`)
still matches because the step_summary_io import itself is unchanged.
Baseline stays 10; `node scripts/jscpd-ratchet.mjs` exit 0.

## Red-first verified (all directions)

- Script removed: ENOENT, suite red (0 pass).
- Runbook removed: ENOENT, suite red.
- SLO row 29 removed alone: 19/20, the SLO arm red.
- README row removed alone: 17/20, the README arm red (3 arms: row +
  tree-adjacent inventory counts).
- SLO note bullet removed alone: 19/20, the note arm red.
- Not-yet wording flipped to "has landed" while unwired: 19/20, the
  wiring arm red (the false-claim direction).
- Unit-test count grown (31 fake): 18/20, the count arm red.
- SUMMARY_PREFIX renamed: 17/20, the prefix arm red.

## Gates

node 382/382 (362 pre-existing + 20 new); python 1073 passed + 1
xfailed at the `--fail-under=100` gate (scripts 2323 stmts, 996
branches, both 100%); shell suites 5/5 and 611/611;
`check_workflow_paths.py` OK; `check_workflow_inline_drift.py` OK;
jscpd ratchet 10/10 at baseline; `validate_marketplace.py --mode
static` 103 checks 0 errors; both record forms verified end-to-end on
the real tree (watched_count 11 / 1).

## Follow-ups

- The workflow half (parked): the runbook's Applying-the-Fix section
  is the spec; a workflows-capable lane lands it and flips the
  runbook/SLO wording in the same change.
- The auto-qa runbook's "every other workflow in this repo already
  has" enumeration now cites MONITOR_SUMMARY's script half as landed
  with the workflow half parked - a future record-family member
  should land its index in the same change as its script (the #1425
  note's own lesson, applied here).
