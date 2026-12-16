# `codeql.yml` / `scorecard.yml` / `stale.yml` CI-Observability Summary Gap

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/codeql.yml`, `.github/workflows/scorecard.yml`, `.github/workflows/stale.yml`, `scripts/scan_summary.py`

---

## Scope Note

This runbook covers the same gap class as
[`fuzz-yml-ci-summary-gap.md`](./fuzz-yml-ci-summary-gap.md) (SLI/SLO 7),
[`validate-json-ci-summary-gap.md`](./validate-json-ci-summary-gap.md) (SLI/SLO 8),
[`python-ts-unit-tests-ci-summary-gap.md`](./python-ts-unit-tests-ci-summary-gap.md)
(SLI/SLO 9), [`render-smoke-ci-summary-gap.md`](./render-smoke-ci-summary-gap.md)
(SLI/SLO 15), the auto-qa record (SLO 16), the registry-drift record (SLO 17)
and [`lint-workflows-ci-summary-gap.md`](./lint-workflows-ci-summary-gap.md)
(SLO 24), applied to the three remaining SLO-served workflows (this
runbook's record is SLO 25):
`codeql.yml` ("CodeQL Analysis"), `scorecard.yml` ("OpenSSF Scorecard") and
`stale.yml` ("Stale Issues") - the workflows behind SLOs 5 and 10 (weekly
security scans and their push-to-main legs) and SLO 6 (daily stale-issue/PR
triage). See
[issue #1391](https://github.com/kubestellar/console-marketplace/issues/1391)
for the finding.

Verified live on the three newest runs at the time of filing (2026-12-16):
CodeQL run
[49721711328](https://github.com/kubestellar/console-marketplace/actions/runs/49721711328),
Scorecard run
[49721711626](https://github.com/kubestellar/console-marketplace/actions/runs/49721711626)
and Stale run
[49680483995](https://github.com/kubestellar/console-marketplace/actions/runs/49680483995)
all contain zero structured record lines, while the same grep on the patrol's
2026-12-15 run
[49497507828](https://github.com/kubestellar/console-marketplace/actions/runs/49497507828)
returns five record lines and the newest fuzz run
[49714841397](https://github.com/kubestellar/console-marketplace/actions/runs/49714841397)
returns its `FUZZ_SUMMARY:` line.

The shape is sharpest on the stale side: `stale.yml` delegates to
`kubestellar/infra`'s `reusable-stale.yml`, whose `actions/stale` step is
`continue-on-error: true`, so a failed stale sweep concludes with a **green
workflow run**. The SLO 6 alert layer (`workflow-failure-issue.yml`) fires
only on `conclusion == 'failure'`, so a red sweep is invisible everywhere:
no alert (the run is green) and no record (nothing greps). A per-run record
whose `status` leg carries the job outcome is that failure's only grep-able
observable - the same shape the homebrew-tap sibling filed over and closed
(its `scripts/scan_summary.sh`, wired by
[kubestellar/homebrew-tap#1060](https://github.com/kubestellar/homebrew-tap/pull/1060));
this runbook's script is the Python-family port of that sibling's into this
repository's summary-script family.

The scorecard workflow delegates entirely to
`kubestellar/infra/.github/workflows/reusable-scorecard.yml`, so its
caller-side log is the only console-marketplace-owned surface; a record step
in the caller is the only place one can live.

## Current Status

> **Both halves have landed** ([issue #1391](https://github.com/kubestellar/console-marketplace/issues/1391)):
> [`scripts/scan_summary.py`](../scripts/scan_summary.py) computes
> the record, is unit-tested in
> [`tests/test_scan_summary.py`](../tests/test_scan_summary.py) at the repo's
> 100% coverage gate, and is pinned by
> [`tests/scan-summary-wiring-drift.test.mjs`](../tests/scan-summary-wiring-drift.test.mjs).
>
> **The workflow half is wired.** Each of the three workflows
> (`.github/workflows/codeql.yml`, `scorecard.yml` and `stale.yml`) carries
> an `Emit CI-observability summary` job that reads `needs.<job>.result`
> and invokes the script with `--job <codeql|scorecard|stale> --status
> pass|fail`, so every scheduled, push and dispatch run of the three
> workflows emits the `SCAN_SUMMARY:` record. The drift suite
> (`tests/scan-summary-wiring-drift.test.mjs`) holds the wired state in
> both directions: a workflow that drops its step goes red there while this
> runbook says the record is wired.

## When to Use This Runbook

- You want a past CodeQL / Scorecard / Stale run's verdict without opening
  the raw step log: grep the record line (every run of the three workflows
  emits it); the manual command below reproduces the same record from any
  checkout, between runs.
- You are re-wiring or porting the summary jobs and want the exact step text
  as landed: the Applying the Fix section is the record of what was applied,
  and the drift suite's both-directions pins name the doc flips that must
  ride in the same PR.
- You are watching a failed stale sweep whose run stayed green: the record's
  `status` leg is that failure's only grep-able observable (see Scope Note).

## What the record contains

A single-line `SCAN_SUMMARY: {...}` JSON record with fixed keys only:

| Key | Meaning |
|---|---|
| `job` | `codeql`, `scorecard` or `stale` - which job the record describes |
| `status` | The job's outcome: `pass` / `fail` / `unknown` (from `--status` / `JOB_STATUS`; absent or typo'd values never map to `pass` - the env default is re-validated the same way `lint_summary.py` re-validates `JOB_STATUS`) |
| `language_count` | The codeql arm's matrix-language count, derived at run time from `codeql.yml`'s own `language: [...]` matrix line (never a pasted constant - a workflow edit that adds or drops a matrix language flows into the record with no paired script edit, the homebrew-tap #810 lesson). The scorecard and stale arms read the fixed `0`: their jobs delegate to reusable workflows whose internals the caller cannot read, and a constant that cannot be derived is the defect, not the record |
| `overall_status` | Mirrors `status`: the one-word verdict for log readers |

Counts are bounded by this repository's own workflow tree, never by
unbounded input. No per-file names, no free-text findings, no exporter, no
external data flow: stdout / `$GITHUB_STEP_SUMMARY` only.

Polarity rules the record carries (the convention every sibling record
already encodes - an absent measurement must never read as a clean window):

- `status` comes from the caller-supplied job outcome only; unknown/absent
  maps to the literal `unknown`, never `pass`.
- `language_count` is derived from the tree at run time; an unreadable
  matrix (a rename, a reformat, a missing file) maps to `0` with the status
  leg carrying any failure, never a clean-looking 0-and-pass pair.
- The record is emitted before the exit status carries the verdict
  (emit-before-exit, the `patrol-summary` contract), so a failing or
  unmeasured step still leaves the grep-able line.
- Exit status: 0 on `pass`, 1 on `fail` and on `unknown` (an unmeasured leg
  must not read as a green step in the exit contract either; the workflow
  caller always passes a real outcome, so the arm is the drift guard).

Run it by hand from any checkout (the record and its table print to
stdout):

```bash
python3 scripts/scan_summary.py --job codeql --status pass
python3 scripts/scan_summary.py --job scorecard --status pass
python3 scripts/scan_summary.py --job stale --status pass
```

Grep it from the log to get the verdict without reading the action's own
output:

```bash
gh run view <run-id> --repo kubestellar/console-marketplace --log | grep 'SCAN_SUMMARY:'
```

## Applying the Fix (workflow wiring - landed)

The wiring act is one summary job per workflow, reading
`needs.<job>.result` so the record can never disagree with the job
conclusion (the `steps.lint.outcome` feed shape issue #1376's LINT_SUMMARY
wiring established, carried to the job level because these jobs delegate or
matrix). For `.github/workflows/codeql.yml`, after the existing `analyze`
job:

```yaml
  summary:
    name: Emit CI-observability summary
    needs: analyze
    if: always()
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
    steps:
      - name: Checkout repository
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - name: Emit CI-observability summary
        env:
          JOB_STATUS: ${{ needs.analyze.result }}
        run: python3 scripts/scan_summary.py --job codeql --status "${{ needs.analyze.result == 'success' && 'pass' || 'fail' }}"
```

The same shape for `.github/workflows/scorecard.yml` (`needs: analysis`,
`--job scorecard`) and `.github/workflows/stale.yml` (`needs: stale`,
`--job stale`).

Notes for the re-wiring or porting lane (the steps have landed; these are
the contracts a re-landing must keep):

- The `JOB_STATUS` env binding is redundant with the `--status` expression
  but keeps the sibling's invocation shape (the tap's steps bind it); either
  carrier alone satisfies the script's contract.
- A cancelled or skipped upstream job records `fail`, which is honest: the
  run did not complete. `if: always()` keeps the record on red runs.
- Each workflow's `paths:` filter (where present) must name
  `scripts/scan_summary.py` and `scripts/step_summary_io.py` in the same PR
  (the `check_workflow_paths.py` gate: a workflow that depends on a script
  must be re-triggered by edits to it). `stale.yml` and `scorecard.yml`
  carry no `paths:` filter today (schedule/push-triggered), so only
  `codeql.yml`'s `pull_request`/`push` filters apply.
- The steps have landed; the drift suite
  (`tests/scan-summary-wiring-drift.test.mjs`) holds the wired state in
  both directions. If a workflow ever drops its step, the suite goes red
  while this runbook says the record is wired - restore the step or flip
  the Current Status back in the same change. The wiring is complete only
  when all three workflows invoke the script; a partial landing is not a
  landed state.
- The by-hand form works from any checkout between runs:
  `python3 scripts/scan_summary.py --job codeql --status pass`

## Verification

- Local run against `main`: `python3 scripts/scan_summary.py --job codeql
  --status pass` emits `language_count` 3 (codeql.yml's
  `javascript-typescript, python, actions` matrix today; the count drifts
  as the matrix changes, which is the point of the derivation).
  `--job scorecard` and `--job stale` emit `language_count` 0 (no derivable
  count: both delegate to reusable workflows).
- Unit tests: `tests/test_scan_summary.py` (23 tests, 100% line and branch
  coverage on the script), part of the repo's `--fail-under=100` gate.
- Drift pins: `tests/scan-summary-wiring-drift.test.mjs` holds the script,
  the runbook and the three workflows' wiring state together in both
  directions, including the partial-landing case.
