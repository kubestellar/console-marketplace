# `workflow-failure-issue.yml` / `workflow-failure-watcher.yml` CI-Observability Summary Gap

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/workflow-failure-issue.yml`, `.github/workflows/workflow-failure-watcher.yml`, `scripts/monitor_summary.py`

---

## Scope Note

This runbook covers the same gap class as
[`fuzz-yml-ci-summary-gap.md`](./fuzz-yml-ci-summary-gap.md) (SLI/SLO 7),
[`validate-json-ci-summary-gap.md`](./validate-json-ci-summary-gap.md) (SLI/SLO 8),
[`python-ts-unit-tests-ci-summary-gap.md`](./python-ts-unit-tests-ci-summary-gap.md)
(SLI/SLO 9), [`render-smoke-ci-summary-gap.md`](./render-smoke-ci-summary-gap.md)
(SLI/SLO 15), the auto-qa record (SLO 16), the registry-drift record (SLO 17),
[`lint-workflows-ci-summary-gap.md`](./lint-workflows-ci-summary-gap.md) (SLO 24)
and [`scan-workflows-ci-summary-gap.md`](./scan-workflows-ci-summary-gap.md)
(SLO 25), applied to the alert layer itself (this runbook's record is SLO 29):
`workflow-failure-issue.yml` ("Open Issue on Workflow Failure") and
`workflow-failure-watcher.yml` ("Workflow Failure Watcher") are the workflows
behind SLOs 5, 6, 10, 11, 13 and 14 - and the last workflows in the repo's
alerting layer whose runs leave no bounded, machine-readable record: no
`*_SUMMARY:` line in any step log, no `$GITHUB_STEP_SUMMARY` entry, and no
script behind them. See
[issue #1428](https://github.com/kubestellar/console-marketplace/issues/1428)
for the finding.

Verified live on the three newest record-bearing runs at the time of filing
(2026-12-17):

- Firing run
  [49752723586](https://github.com/kubestellar/console-marketplace/actions/runs/49752723586)
  (2026-12-16T08:23Z, the run that auto-filed issue #1396 on the patrol's red
  funnel job): zero `SUMMARY: {` lines in the whole run log. The `open-issue`
  job executed its four steps and the only evidence of what it did is free
  text: the echoed `gh issue create` command block and the resulting issue URL.
- Firing run
  [49880723549](https://github.com/kubestellar/console-marketplace/actions/runs/49880723549)
  (2026-12-16T19:09Z, auto-filed #1410): same shape, zero records.
- Comment run
  [47733124144](https://github.com/kubestellar/console-marketplace/actions/runs/47733124144)
  (2026-12-07T02:04Z, commented on #1163): zero records; the action is
  readable only from `Found existing issue #1163` and the comment URL.

The shape is sharpest on the skipped-run side: of the monitor's last 100 runs,
55 concluded `skipped` (both jobs gated out - a green or PR-preview source
run) and 45 `success`. A `skipped` run produces zero log lines at all, so
"the monitor saw a green run and correctly did nothing" and "the monitor's
gate broke and stopped firing" are indistinguishable from the Actions tab;
only reading the source run's conclusion tells them apart. The watcher is
worse: all 100 of its runs concluded `skipped` (it has never observed a
monitor failure since landing, per SLO 11's not-yet-observed note), so when
it fires for the first time its filing action would be readable only from
the same free-text shape.

Every workflow the monitor watches now emits a record (`FUZZ_SUMMARY` from
JSON Fuzzing - SLO 7, `SCAN_SUMMARY` for codeql/scorecard/stale - SLO 25,
`AUTO_QA_SUMMARY` - SLO 16, plus the nightly scan's own
`MARKETPLACE_QUALITY_SUMMARY` - SLO 28, `PYTHON_UNIT_TESTS_SUMMARY` /
`TS_UNIT_TESTS_SUMMARY` - SLO 9, `RENDER_SMOKE_SUMMARY` - SLO 15,
`REGISTRY_DRIFT_SUMMARY` - SLO 17,
`STARTUP_FAILURE_PATROL_SUMMARY` from the patrol it watches, and the
monitor's own `MONITOR_SUMMARY` since its summary job landed - SLO 29); the monitor
pair itself was the last alert-layer surface with nothing,
and its record closed the set. (The watched set
named here is derived from `workflow-failure-issue.yml`'s own
`workflow_run.workflows:` list and held to it in both directions by
[`tests/record-family-enumeration-drift.test.mjs`](../tests/record-family-enumeration-drift.test.mjs),
issue
[#1439](https://github.com/kubestellar/console-marketplace/issues/1439):
the sentence previously named `LINT_SUMMARY`, whose workflows -
`actionlint.yml` / `shellcheck.yml` - are `pull_request`-gated and so
cannot appear on a `workflow_run` watch list at all, while omitting
`FUZZ_SUMMARY` and `REGISTRY_DRIFT_SUMMARY`, both watched. The one
watched workflow with no record of its own is the watcher
(`Workflow Failure Watcher`, SLO 11's mutual-watch half), which is this
runbook's own subject.)

## Current Status

> **The record is fully wired.** The script half
> ([issue #1428](https://github.com/kubestellar/console-marketplace/issues/1428)):
> [`scripts/monitor_summary.py`](../scripts/monitor_summary.py) computes
> the record, is unit-tested in
> [`tests/test_monitor_summary.py`](../tests/test_monitor_summary.py) at the
> repo's 100% coverage gate, and is pinned by
> [`tests/monitor-summary-drift.test.mjs`](../tests/monitor-summary-drift.test.mjs).
>
> **The workflow half has landed but is miswired** (the folded ask on
> [issue #1457](https://github.com/kubestellar/console-marketplace/issues/1457),
> landed by PR #1459; the two defects filed as
> [issue #1465](https://github.com/kubestellar/console-marketplace/issues/1465)):
> `workflow-failure-issue.yml` carries an `if: always()` `summary` job
> (`Emit CI-observability summary`) that reads `needs.<job>.result` and the
> `open-issue` job's `exists` output, and `workflow-failure-watcher.yml`
> carries an `if: always()` `Emit CI-observability summary` step inside the
> `watch` job. The landed `--status` chain, however, reads `fail` for every
> correctly-gated-out monitor run (the both-arms-skipped checked-nothing
> class - the majority class: every watched-workflow completion other than a
> `main`-push/schedule/dispatch failure or success, including every
> PR-preview completion, starts a monitor run at trigger level whose filing
> arms are gated out), which takes the whole workflow red, fires the
> watcher on the false red, and puts the mutual-watch pair in a regenerating
> loop (tracker
> [#1462](https://github.com/kubestellar/console-marketplace/issues/1462));
> and the watcher's summary step has no checkout, so it exits 2 on every
> firing run. The Applying-the-Fix section below now carries the corrected
> step text (the spec as landed taught both defects verbatim); until the
> workflows lane applies it, every green-source monitor run is red and
> #1462 keeps accumulating. The record can still be run by hand:
>
> ```bash
> python3 scripts/monitor_summary.py --job monitor --status pass --action none
> python3 scripts/monitor_summary.py --job watcher --status pass --action unknown
> ```

## When to Use This Runbook

- You want to know what a past monitor or watcher run actually did (filed a
  new issue / commented on the open one / closed the recovered one / nothing)
  without opening the raw step log and grepping `gh issue create`.
- You are re-wiring or porting the summary steps and want the exact step text
  as specified (the Applying the Fix section is the record of what a
  workflows-capable lane must apply).
- You are triaging a `skipped` monitor run and need to distinguish "the
  monitor saw a green run and correctly did nothing" from "the monitor's gate
  broke" - the record's `status`/`action` pair is that evidence once wired.

## What the record contains

A single-line `MONITOR_SUMMARY: {...}` JSON record with fixed keys only:

| Key | Meaning |
|---|---|
| `job` | `monitor` or `watcher` - which half of the pair the record describes |
| `status` | The job's outcome: `pass` / `fail` / `unknown` (from `--status` / `JOB_STATUS`; absent or typo'd values never map to `pass` - the env default is re-validated the same way `lint_summary.py` re-validates `JOB_STATUS`) |
| `action` | What the job's filing arm did: `file` / `comment` / `close` / `none` / `unknown` (from `--action` / `MONITOR_ACTION`; absent or typo'd values never map to `none` - the absent-measurement word is `unknown`, so a gated-out arm and a measured did-nothing stay distinguishable) |
| `watched_count` | The `workflow_run.workflows:` watch-list entries the named workflow carries, counted at run time from the tree (the monitor's eleven watched workflows, the watcher's one - never a pasted constant, so a watch-list edit flows into the record with no paired script edit; an unreadable workflow file maps to `0` with the status leg carrying any failure) |
| `overall_status` | Mirrors `status`: the one-word verdict for log readers |

The one-leg-per-run shape is why a single `action` vocabulary covers every
run: the monitor's two jobs gate on mutually exclusive source-run conclusions
(`failure` for open-issue, `success` for close-on-recovery), and the watcher's
single job fires only on a monitor failure, so a run admits at most one
filing arm.

Counts are bounded by this repository's own workflow tree, never by
unbounded input. No per-file names, no free-text findings, no exporter, no
external data flow: stdout / `$GITHUB_STEP_SUMMARY` only.

Polarity rules the record carries (the convention every sibling record
already encodes - an absent measurement must never read as a clean window):

- `status` comes from the caller-supplied job outcome only; unknown/absent
  maps to the literal `unknown`, never `pass`.
- `action` comes from the caller-supplied filing action only; unknown/absent
  maps to the literal `unknown`, never `none` - the checked-nothing class
  (a `skipped` run) must not read as a measured did-nothing.
- `watched_count` is derived from the tree at run time; an unreadable
  workflow file maps to `0` with the status leg carrying any failure, never
  a clean-looking 0-and-pass pair.
- The record is emitted before the exit status carries the verdict
  (emit-before-exit, the `patrol-summary` contract), so a failing or
  unmeasured step still leaves the grep-able line.
- Exit status: 0 on `pass`, 1 on `fail` and on `unknown` (an unmeasured leg
  must not read as a green step in the exit contract either; the workflow
  caller always passes a real outcome, so the arm is the drift guard).

Run it by hand from any checkout (the record and its table print to
stdout):

```bash
python3 scripts/monitor_summary.py --job monitor --status pass --action none
python3 scripts/monitor_summary.py --job watcher --status pass --action unknown
```

Grep it from the log to get the verdict without reading the raw step log:

```bash
gh run view <run-id> --repo kubestellar/console-marketplace --log | grep 'MONITOR_SUMMARY:'
```

## Applying the Fix (workflow wiring - landed, kept as the porting spec)

The wiring act is one `if: always()` job on the monitor and one `if:
always()` step on the watcher, each feeding the filing arms' real action so
the record can never disagree with what the run did.

For `.github/workflows/workflow-failure-issue.yml`, after the two existing
jobs (the job-outputs lift that publishes `exists` is part of the same
edit; `needs.open-issue.outputs.exists` and the close job's result are
the action feed - the landed wiring reads the output through `needs`,
which is how a sibling job addresses it):

```yaml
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
      - name: Emit CI-observability summary
        env:
          JOB_STATUS: ${{ needs.open-issue.result == 'skipped' && needs.close-on-recovery.result || needs.open-issue.result }}
        run: python3 scripts/monitor_summary.py --job monitor --status "${{ (needs.open-issue.result == 'success' || needs.close-on-recovery.result == 'success') && 'pass' || (needs.open-issue.result == 'skipped' && needs.close-on-recovery.result == 'skipped' && 'pass' || 'fail') }}" --action "${{ needs.open-issue.result == 'success' && (needs.open-issue.outputs.exists == 'true' && 'comment' || 'file') || needs.close-on-recovery.result == 'success' && 'close' || 'unknown' }}"
```

The `--status` chain's third arm is the one PR #1459 landed without, and
its absence is
[issue #1465](https://github.com/kubestellar/console-marketplace/issues/1465)'s
defect 1: the two filing arms gate on mutually exclusive source-run
conclusions, so on every green source run BOTH are `skipped`, the landed
`'pass' || 'fail'` chain yields `fail`, and the script's own exit contract
(0 only on `pass`) takes the whole workflow red on the majority class -
which fires the watcher on the false red, and the mutual-watch pair loops.
Read as cases: any arm `success` -> `pass`; both arms `skipped` -> `pass`
(the checked-nothing class - correct gating, not a failure; the record's
`action` leg still reads `unknown`, never `none`, so nothing is masked);
anything else (a real red arm) -> `fail`, which preserves the failure
signal the watcher exists to catch. The parentheses around the fallback
are load-bearing: `&& 'pass' || ('A' && 'B' && 'pass' || 'fail')`, written
without them, binds the outer `|| 'fail'` to the inner comparison and
evaluates wrong.

The `open-issue` job needs `outputs: exists: ${{ steps.check.outputs.exists }}`
added for the action feed above to read its dedup branch (file vs comment).

For `.github/workflows/workflow-failure-watcher.yml`, after the existing
github-script step inside the `watch` job:

```yaml
      - name: Checkout repository
        # The summary step reads scripts/monitor_summary.py from the tree;
        # without a checkout it exits 2 on every firing run (issue #1465's
        # defect 2). Shallow and credential-less: the script only reads.
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Emit CI-observability summary
        if: always()
        run: python3 scripts/monitor_summary.py --job watcher --status "${{ steps.file-or-update.outcome == 'success' && 'pass' || 'fail' }}" --action "${{ steps.file-or-update.outcome == 'success' && 'file' || 'unknown' }}"
```

with `id: file-or-update` added to the existing `File or update the
monitor-down issue` step (its script files on the no-dedup-hit branch and
comments on the dedup-hit branch; the step-level outcome cannot
distinguish the two, so the wiring may bind `--action` from a step output
the script writes instead - any binding that names the real branch
satisfies the record's contract).

The checkout is not optional and its absence is
[issue #1465](https://github.com/kubestellar/console-marketplace/issues/1465)'s
defect 2: the `watch` job's only other step is a `github-script` action
that needs no tree, so the spec as landed had no checkout, and the summary
step died with `python3: can't open file '.../scripts/monitor_summary.py':
[Errno 2] No such file or directory` on every firing run. With the
checkout, the record's `watched_count` leg reads 1 (the watcher's own
watch list names the monitor back) instead of the honest-`0` unreadable
fallback the no-checkout design documented - the derivation was built for
exactly this.

Notes for the applying lane:

- A skipped source run records `status` from the job-level result mapping
  (both jobs skipped is the checked-nothing class; the record's `action`
  reads `unknown`, never `none`, exactly as the polarity rules above
  state). `if: always()` keeps the record on skipped and red runs alike.
- The steps need no new permissions (`contents: read` covers the checkout
  the script reads).
- `check_workflow_paths.py` (the workflow-paths gate) holds: the monitor
  and watcher have no `pull_request`/`push` `paths:` filters today
  (workflow_run-triggered), so no filter edit is required for them.
- The drift pins in `tests/monitor-summary-drift.test.mjs` flip with the
  wiring in the same PR (the runbook's Current Status, SLO 29's mechanism
  column, and the README row go together - the both-directions shape the
  lint and scan wiring-drift suites established). The wiring is complete
  only when BOTH workflows invoke the script; a partial landing is not a
  landed state. A landing is only CORRECT when the two step texts match
  this section exactly: the drift suite's wiring-truth arms
  (`tests/monitor-summary-drift.test.mjs`) re-derive the status chain's
  case semantics and the watcher's checkout requirement from the workflow
  tree, so the both-arms-skipped regression of issue #1465 fails the
  landing PR, not the next nightly's watchers. Presence alone wired the
  defective #1459 landing green - the suite keyed on "an executed line
  invokes the script" and never evaluated the chain.
- The applying lane should verify the corrected chain with the live
  classes before merging: a green-source run must conclude `success` with
  `status: pass, action: unknown` (both arms skipped); a red watched
  workflow must still conclude `failure` with the filing action leg
  (`file`/`comment`) and still fire the watcher. #1459 verified only the
  close-on-recovery arm (its three post-merge runs 50409103806/50409146835/
  50409210578 all took that arm); the both-arms-skipped class first fired
  at run 50430073390, five hours after merge.

## Verification

- Local run against `main`: `python3 scripts/monitor_summary.py --job
  monitor --status pass --action none` emits `watched_count` 11 (the
  monitor's eleven watched workflows, including the watcher itself - the
  mutual-watch pair); `--job watcher` emits `watched_count` 1 (the monitor)
  when run from a checkout that has the workflow tree on disk. The wired
  watcher step runs WITH a checkout inside the `watch` job (issue #1465's
  defect 2 fix), so on the workflow path that leg reads the derived count,
  not the honest-`0` unreadable fallback the no-checkout design produced.
  Both counts are derived at run time - they drift as the watch lists
  change, which is the point of the derivation.
- Unit tests: `tests/test_monitor_summary.py` (30 tests, 100% line and
  branch coverage on the script), part of the repo's `--fail-under=100`
  gate.
- Drift pins: `tests/monitor-summary-drift.test.mjs` holds the script, the
  runbook, SLO 29, the README row and the two workflows' wiring state
  together in both directions, including the partial-landing case.
