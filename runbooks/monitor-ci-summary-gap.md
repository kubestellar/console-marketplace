# `workflow-failure-issue.yml` / `workflow-failure-watcher.yml` CI-Observability Summary Gap

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/workflow-failure-issue.yml`,
`.github/workflows/workflow-failure-watcher.yml`, `scripts/monitor_summary.py`

---

## Scope Note

This runbook covers the same gap class as
[`fuzz-yml-ci-summary-gap.md`](./fuzz-yml-ci-summary-gap.md) (SLI/SLO 7),
[`validate-json-ci-summary-gap.md`](./validate-json-ci-summary-gap.md) (SLI/SLO 8),
[`python-ts-unit-tests-ci-summary-gap.md`](./python-ts-unit-tests-ci-summary-gap.md)
(SLI/SLO 9), [`render-smoke-ci-summary-gap.md`](./render-smoke-ci-summary-gap.md)
(SLI/SLO 15), the auto-qa record (SLO 16), the registry-drift record (SLO 17),
[`lint-workflows-ci-summary-gap.md`](./lint-workflows-ci-summary-gap.md)
(SLO 24), [`scan-workflows-ci-summary-gap.md`](./scan-workflows-ci-summary-gap.md)
(SLO 25), [`card-test-coverage-ci-summary-gap.md`](./card-test-coverage-ci-summary-gap.md)
(SLO 27) and
[`marketplace-quality-ci-summary-gap.md`](./marketplace-quality-ci-summary-gap.md)
(SLO 28) - applied to the alert layer itself: `workflow-failure-issue.yml`
("Open Issue on Workflow Failure", the monitor behind SLOs 5, 6, 10, 13 and
14) and `workflow-failure-watcher.yml` ("Workflow Failure Watcher", the
monitor's own failure detector, SLO 11's mutual-watch half). This runbook's
record is SLO 29. See
[issue #1428](https://github.com/kubestellar/console-marketplace/issues/1428)
for the finding.

Verified live on three runs at the time of filing (2026-12-17): firing run
[49752723586](https://github.com/kubestellar/console-marketplace/actions/runs/49752723586)
(the run that auto-filed issue
[#1396](https://github.com/kubestellar/console-marketplace/issues/1396) on
the patrol's red funnel job), firing run
[49880723549](https://github.com/kubestellar/console-marketplace/actions/runs/49880723549)
(auto-filed
[#1410](https://github.com/kubestellar/console-marketplace/issues/1410)) and
comment run
[47733124144](https://github.com/kubestellar/console-marketplace/actions/runs/47733124144)
(commented on
[#1163](https://github.com/kubestellar/console-marketplace/issues/1163)) all
contain zero structured record lines, while every workflow the monitor
watches emits its own record (`SCAN_SUMMARY`, `LINT_SUMMARY`,
`AUTO_QA_SUMMARY`, `PYTHON_UNIT_TESTS_SUMMARY` / `TS_UNIT_TESTS_SUMMARY`,
`RENDER_SMOKE_SUMMARY`, `STARTUP_FAILURE_PATROL_SUMMARY`).

The shape is sharpest on the skipped-run side: of the monitor's last 100
runs, 55 concluded `skipped` (both jobs gated out - a green or PR-preview
source run), and a skipped run produces zero log lines at all, so "the
monitor saw a green run and correctly did nothing" and "the monitor's gate
broke and stopped firing" are indistinguishable from the Actions tab. The
record's `action` leg is that observable once the workflow half lands. The
watcher has never left a log line in its life (all 100 of its runs
concluded `skipped`; it has never observed a monitor failure since
landing, per SLO 11's "not yet observed firing" note) - so when it does
fire for the first time, its filing action would be readable only from
free text today.

The one-leg-per-run shape: the monitor's two jobs are mutually exclusive
by their own gates (`open-issue` fires on the source run's `failure`
conclusion, `close-on-recovery` on its `success` conclusion), so one
closed action vocabulary covers every run: `file` (a new tracker was
opened), `comment` (the open tracker was commented on), `close` (the
recovered tracker was closed), `none` (the clean window - both jobs gated
out), `unknown` (the leg was never measured or bound).

## Current Status

> **The script half has landed; the workflow half is not yet wired.**
> [`scripts/monitor_summary.py`](../scripts/monitor_summary.py) computes
> the record, is unit-tested in
> [`tests/test_monitor_summary.py`](../tests/test_monitor_summary.py) at
> the repo's 100% coverage gate, and is pinned by
> [`tests/monitor-summary-drift.test.mjs`](../tests/monitor-summary-drift.test.mjs).
> Neither `.github/workflows/workflow-failure-issue.yml` nor
> `.github/workflows/workflow-failure-watcher.yml` invokes it yet: no
> executed workflow line calls the script, so **no run of either workflow
> emits the record today**. The manual command below reproduces the same
> record from any checkout, between runs. The workflow half needs a
> workflows-capable lane (this lane's token cannot push
> `.github/workflows/**`); the [Applying the Fix](#applying-the-fix-workflow-wiring---parked)
> section is that lane's spec, and the drift suite's wiring arms force
> this wording to flip in the same change that lands it.

## When to Use This Runbook

- You want to know what a past monitor or watcher run actually did
  (filed, commented, closed, nothing) without opening the raw step log
  and grepping `gh issue create` / `Found existing issue #N` / `No open
  issue titled` by hand. Today only the manual command below can answer
  this; once the workflow half lands, the record line answers it per run.
- You are auditing the alert layer's behavior on a specific incident
  (which runs fired, which commented, which closed the tracker) and need
  a bounded, grep-able answer rather than step-log archaeology.
- You are re-wiring or porting the summary jobs and want the exact step
  text to apply: the Applying the Fix section is the spec.
- You are watching the SLO 11 "not yet observed firing" note and want the
  record that will make the watcher's first firing observable when it
  happens.

## What the record contains

A single-line `MONITOR_SUMMARY: {...}` JSON record with fixed keys only:

| Key | Meaning |
|---|---|
| `job` | `monitor` or `watcher` - which alert-layer job the record describes |
| `status` | The job's outcome: `pass` / `fail` / `unknown` (from `--status` / `JOB_STATUS`; absent or typo'd values never map to `pass` - the env default is re-validated the same way `lint_summary.py` re-validates `JOB_STATUS`) |
| `action` | The filing arm's action: `file` / `comment` / `close` / `none` / `unknown` (from `--action` / `MONITOR_ACTION`; absent or typo'd values never map to `none` - an unwired binding must not read as a measured did-nothing, the absent-measurement polarity the patrol's record established) |
| `watched_count` | The size of the named workflow's own `workflow_run` `workflows:` watch list, counted at run time from the trigger in this repository's tree (the monitor's eleven watched names; the watcher's one - the mutual-watch pair, by design) - never a pasted constant, so a watch-list edit flows into the record with no paired script edit (the homebrew-tap #810 lesson) |
| `overall_status` | Mirrors `status`: the one-word verdict for log readers |

Counts are bounded by this repository's own workflow tree, never by
unbounded input. No per-file names, no issue numbers, no free-text
findings, no exporter, no external data flow: stdout /
`$GITHUB_STEP_SUMMARY` only. (The record deliberately carries no issue
number: a number is an unbounded, run-specific identifier, and the
`action` vocabulary plus the run's own issue-search link is the bounded
answer to "what did it do".)

Polarity rules the record carries (the convention every sibling record
already encodes - an absent measurement must never read as a clean
window):

- `status` comes from the caller-supplied job outcome only; unknown/absent
  maps to the literal `unknown`, never `pass`.
- `action` comes from the caller-supplied filing arm only; unknown/absent
  maps to the literal `unknown`, never `none`. A bound value outside the
  vocabulary is refused at parse time (exit 2), the same #1407 guard the
  status leg carries.
- `watched_count` is derived from the tree at run time; an unreadable
  watch list (a rename, a reformat, a missing file) maps to `0` with the
  status leg carrying any failure, never a clean-looking 0-and-pass pair.
- The record is emitted before the exit status carries the verdict
  (emit-before-exit, the `patrol-summary` contract), so a failing or
  unmeasured step still leaves the grep-able line.
- Exit status: 0 on `pass`, 1 on `fail` and on `unknown` (an unmeasured
  leg must not read as a green step in the exit contract either; the
  workflow caller always passes a real outcome, so the arm is the drift
  guard).

Run it by hand from any checkout (the record and its table print to
stdout):

```bash
python3 scripts/monitor_summary.py --job monitor --status pass --action none
python3 scripts/monitor_summary.py --job monitor --status pass --action file
python3 scripts/monitor_summary.py --job watcher --status pass --action unknown
```

Grep it from the log to get the verdict without reading the action's own
output (once the workflow half lands; today only the by-hand form
exists):

```bash
gh run view <run-id> --repo kubestellar/console-marketplace --log | grep 'MONITOR_SUMMARY:'
```

## Applying the Fix (workflow wiring - parked)

The workflow half needs a workflows-permission lane; the steps below are
the spec that lane applies. Until then, the Current Status above stays in
the not-yet-wired state and the drift suite holds it there.

For `.github/workflows/workflow-failure-issue.yml`, the summary job reads
both existing jobs' results, so it fires on every exit path and its
action leg derives from the two jobs' published outputs (the
`open-issue` job must lift `steps.check.outputs.exists` to a job output
first - one `outputs:` block, no step changes):

```yaml
  open-issue:
    outputs:
      exists: ${{ steps.check.outputs.exists }}
    # ... existing job body unchanged ...

  summary:
    name: Emit CI-observability summary
    needs: [open-issue, close-on-recovery]
    if: always()
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
    steps:
      - name: Checkout repository
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Emit CI-observability summary
        env:
          JOB_STATUS: ${{ contains(needs.*.result, 'failure') && 'fail' || 'pass' }}
          MONITOR_ACTION: >-
            ${{ needs.open-issue.outputs.exists == 'true' && 'comment' ||
                needs.open-issue.result == 'success' && 'file' ||
                needs.close-on-recovery.result == 'success' && 'close' ||
                'none' }}
        run: python3 scripts/monitor_summary.py --job monitor --status "${{ contains(needs.*.result, 'failure') && 'fail' || 'pass' }}" --action "${{ env.MONITOR_ACTION }}"
```

(The `file` / `comment` split keys on the dedup step's own `exists`
output - the same signal the workflow's own step gates read; the
`close` arm keys on the close job's success; everything else is the
`none` clean window. A job that failed before publishing reads `fail`
through the status leg with the action leg's `none`/`unknown` default -
never a silent pass.)

For `.github/workflows/workflow-failure-watcher.yml`, one step after the
filing step's job (the watcher's single job means the step can read the
job outcome directly through `if: always()` on the job, or a dedicated
summary step reading `steps.<id>.outcome`):

```yaml
      - name: Emit CI-observability summary
        if: always()
        env:
          JOB_STATUS: ${{ job.status == 'success' && 'pass' || 'fail' }}
        run: python3 scripts/monitor_summary.py --job watcher --status "${{ job.status == 'success' && 'pass' || 'fail' }}" --action "${{ steps.file.outputs.action || 'unknown' }}"
```

(The watcher's filing step must publish its own `action` output - `file`
or `comment` - for the action leg to read a measured value; without that
lift the leg stays `unknown`, which is the honest absent-measurement
reading, never a silent `none`.)

Notes for the applying lane:

- The `--action` vocabulary is closed: `file`, `comment`, `close`,
  `none`, `unknown`. A workflow arm that introduces a new filing action
  must extend `ACTION_CHOICES` in the script and this runbook's key table
  in the same change (the drift suite pins the vocabulary's presence,
  not its members; the unit suite pins the refusal arm).
- `watched_count` needs no wiring: it is derived from the workflow's own
  trigger at run time, so the applying lane does not touch it.
- Neither workflow carries a `paths:` filter (both are
  `workflow_run`-triggered), so the `check_workflow_paths.py` gate adds
  no requirement here; but any future `paths:` filter added to a
  PR-triggered workflow that invokes the script must name
  `scripts/monitor_summary.py` and `scripts/step_summary_io.py`.
- The drift suite (`tests/monitor-summary-drift.test.mjs`) holds this
  runbook's Current Status to whichever state the tree is in: landing
  the workflow half without flipping the wording fails the suite, and so
  does flipping the wording without the workflow half. The wiring is
  complete only when BOTH workflows invoke the script; a partial landing
  keeps the not-yet wording.

## Verification

- Local run against `main`: `python3 scripts/monitor_summary.py --job
  monitor --status pass --action none` emits `watched_count` 11 (the
  monitor's `workflow_run` watch list today; the count drifts as the
  watch list changes, which is the point of the derivation).
  `--job watcher` emits `watched_count` 1 (the mutual-watch pair's own
  single entry).
- Unit tests: `tests/test_monitor_summary.py` (30 tests, 100% line and
  branch coverage on the script), part of the repo's `--fail-under=100`
  gate.
- Drift pins: `tests/monitor-summary-drift.test.mjs` holds the script,
  the runbook, SLO 29, the README row and the two workflows' wiring
  state together in both directions, including the partial-landing case.
