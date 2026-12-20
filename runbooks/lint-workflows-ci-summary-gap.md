# `actionlint.yml` / `shellcheck.yml` CI-Observability Summary Gap

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/actionlint.yml`, `.github/workflows/shellcheck.yml`, `scripts/lint_summary.py`

---

## Scope Note

This runbook covers the same gap class as
[`fuzz-yml-ci-summary-gap.md`](./fuzz-yml-ci-summary-gap.md) (SLI/SLO 7),
[`validate-json-ci-summary-gap.md`](./validate-json-ci-summary-gap.md) (SLI/SLO 8),
[`python-ts-unit-tests-ci-summary-gap.md`](./python-ts-unit-tests-ci-summary-gap.md)
(SLI/SLO 9), [`render-smoke-ci-summary-gap.md`](./render-smoke-ci-summary-gap.md)
(SLI/SLO 15), the auto-qa record (SLO 16) and the registry-drift record (SLO 17),
applied to the two repo-local lint workflows: `actionlint.yml` ("Lint Workflows")
and `shellcheck.yml` ("Shellcheck") are the last repo-local checks whose runs
leave no bounded, machine-readable record - no `*_SUMMARY:` line in the
step log, no `$GITHUB_STEP_SUMMARY` entry, and no script behind them. See
[issue #1376](https://github.com/kubestellar/console-marketplace/issues/1376) for
the finding. (Both are PR-gated in the sense that `pull_request` is their
only blocking trigger, but their trigger sets are not identical:
`actionlint.yml` runs on `pull_request` only, while `shellcheck.yml` also
carries `push: branches: [main]` and `workflow_dispatch` legs - so a red
shellcheck run on a merge to `main` has no PR to block and no watcher
either; that unwatched leg is recorded in
[`main-push-ci-failure-gap.md`](./main-push-ci-failure-gap.md) and tracked
on the dedupe checklist,
[issue #1426](https://github.com/kubestellar/console-marketplace/issues/1426).)

Verified live on the two newest runs at the time of filing (2026-12-14):
actionlint run [49349401057](https://github.com/kubestellar/console-marketplace/actions/runs/49349401057)
and shellcheck run [49366196190](https://github.com/kubestellar/console-marketplace/actions/runs/49366196190)
both contain zero structured record lines. On a green actionlint run the only log
content is the runner's docker-build noise around the `rhysd/actionlint` container
invocation; on a green shellcheck run the `ludeeus/action-shellcheck` internal
steps print version/option setup and the scan itself prints nothing per-file on
success, so a reader cannot even tell how many files the job looked at.

The shape is worse on the shellcheck side: that job is `continue-on-error: true`
(the Phase 1 advisory ruling, the kubestellar/kubestellar-mcp#1345 convention), so
a failed advisory scan concludes with a **green workflow run**. The structured
record's `status` leg is that failure's only grep-able observable.

## Current Status

> **Landed 2026-12-15, both halves** ([issue #1376](https://github.com/kubestellar/console-marketplace/issues/1376)):
> [`scripts/lint_summary.py`](../scripts/lint_summary.py) computes
> the record, is unit-tested in
> [`tests/test_lint_summary.py`](../tests/test_lint_summary.py) at the repo's 100%
> coverage gate, and is pinned by
> [`tests/lint-summary-drift.test.mjs`](../tests/lint-summary-drift.test.mjs).
> The `Lint observability summary` step is wired into both
> `.github/workflows/actionlint.yml` and `.github/workflows/shellcheck.yml`
> (landed by a workflows-capable lane; the exact step text is recorded in the
> Applying the Fix section below), so every run of either workflow emits the
> `LINT_SUMMARY:` line and the Summary-tab table. The drift pins hold the
> wired state in both directions. The script can still be run by hand:
>
> ```bash
> python3 scripts/lint_summary.py --job actionlint --status pass
> python3 scripts/lint_summary.py --job shellcheck --status pass
> ```

## When to Use This Runbook

- You want to know what a past lint run actually scanned (how many workflow files
  or shell scripts) and whether it passed, without opening the raw step log.
- You are re-wiring or porting the summary step and want the exact step text as
  landed (the Applying the Fix section is the record of what was applied).
- You are watching the advisory shellcheck gate's Phase 2 flip (blocking) and want
  the record that makes a red advisory run visible in the log line itself.

## What the record contains

A single-line `LINT_SUMMARY: {...}` JSON record with fixed keys only:

| Key | Meaning |
|---|---|
| `job` | `actionlint` or `shellcheck` - which lint job the record describes |
| `status` | The lint step's outcome: `pass` / `fail` / `unknown` (from `--status` / `JOB_STATUS`; absent or typo'd values never map to `pass` - the env default is re-validated the same way `fuzz_summary.py` re-validates `FUZZER_STATUS`) |
| `file_count` | The input universe the job scans, counted at run time from the same tree the job reads (`.github/workflows/*.yml` for actionlint, `scripts/**/*.sh` recursively for shellcheck - the action's `find` walks nested directories, so the patrol-split files under `scripts/patrol-modes/` and `scripts/patrol-suite/` count; issue #1389) - never a pasted constant |
| `overall_status` | Mirrors `status`: the one-word verdict for log readers |

Counts are bounded by this repository's own workflow-file and shell-script lists,
never by unbounded input. No per-file names, no free-text findings, no exporter, no
external data flow: stdout / `$GITHUB_STEP_SUMMARY` only.

Polarity rules the record carries (the convention every sibling record already
encodes - an absent measurement must never read as a clean window):

- `status` comes from the caller-supplied step outcome only; unknown/absent maps
  to the literal `unknown`, never `pass`.
- `file_count` is derived from the tree at run time; a missing directory maps to
  `0` with the `status` leg carrying any failure, never a clean `0`-and-`pass`
  pair (the homebrew-tap #810 `file_count:0` class: a `JOB_NAME` arm with no
  file-counter reported zero on every run).
- The record is emitted before the exit status carries the verdict, so a failing
  or unmeasured step still leaves the grep-able line (the emit-before-exit
  contract `startup_failure_patrol.sh patrol-summary` holds).
- Exit status: 0 on `pass`, 1 on `fail` and on `unknown` (an unmeasured leg must
  not read as a green step in the exit contract either; the workflow caller
  always passes a real outcome, so the arm is the drift guard).

Grep it from the log to get the verdict without reading the action's own output:

```bash
gh run view --job <job-id> --log | grep 'LINT_SUMMARY:'
```

## Applying the Fix (workflow wiring - landed 2026-12-15)

The applied change added one step to each workflow. For
`.github/workflows/actionlint.yml`, `id: lint` went on the existing
`rhysd/actionlint` step, then after it:

```yaml
      - name: Lint observability summary
        if: always()
        run: python3 scripts/lint_summary.py --job actionlint --status "${{ steps.lint.outcome == 'success' && 'pass' || 'fail' }}"
```

For `.github/workflows/shellcheck.yml`, `id: lint` went on the existing
`ludeeus/action-shellcheck` step, then after it:

```yaml
      - name: Lint observability summary
        if: always()
        run: python3 scripts/lint_summary.py --job shellcheck --status "${{ steps.lint.outcome == 'success' && 'pass' || 'fail' }}"
```

Both steps need no new permissions (`contents: read` covers the checkout the
script reads), run on green and red runs alike (`if: always()`), and feed the lint
step's own outcome so the record can never disagree with the step conclusion. On
`shellcheck.yml` the step rides inside the `continue-on-error` job, so a red
advisory scan still records `status:"fail"` while the run stays green - the record
is the failure's only grep-able observable.

The landing PR also extended both workflows' `paths:` filters with
`scripts/lint_summary.py` and `scripts/step_summary_io.py` (the
`check_workflow_paths.py` gate: a workflow that depends on a script must be
re-triggered by edits to it and its transitive import), and the
`python-unit-tests.yml` `paths:` filters already covered the wiring: the
workflow files themselves are in the suite's paths (the `.github/**` entry), and
`scripts/lint_summary.py` is covered by the `scripts/**` entry, so a PR landing
either half runs the suites that pin them.

The drift pins in `tests/lint-summary-drift.test.mjs` flipped with the landing
in the same PR (the runbook's Current Status, SLO 24's mechanism column, and
the README row went together - the both-directions shape the funnel and
merged-fork-unvalidated wiring-drift suites established).

## Verification

- Local run against `main`: `python3 scripts/lint_summary.py --job actionlint
  --status pass` emits `file_count` 26 (the `.github/workflows/*.yml` set;
  the `copilot-setup-steps.yml.disabled` stub and `.yaml` files do not match);
  `--job shellcheck` emits `file_count` 35 (the recursive `scripts/**/*.sh`
  set: 6 top-level plus the 29 nested files the #1382 patrol split put under
  `scripts/patrol-modes/` and `scripts/patrol-suite/` - the flat `scripts/*.sh`
  glob the record shipped with undercounted by those 29 files until issue
  #1389 fixed it). Both counts
  are derived at run time - they drift as files are added, which is the point.
- Unit tests: `tests/test_lint_summary.py` (26 tests, 100% line and branch
  coverage on the script), part of the repo's `--fail-under=100` gate.
- Drift pins: `tests/lint-summary-drift.test.mjs` holds the script, the runbook,
  the SLO row, the README index row and the workflow wiring state together in
  both directions.
