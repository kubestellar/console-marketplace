# `card-test-coverage-check.yml` CI-Observability Summary Gap

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/card-test-coverage-check.yml`, `scripts/check-card-test-coverage.sh`

---

## Scope Note

This runbook covers the same gap class as
[`fuzz-yml-ci-summary-gap.md`](./fuzz-yml-ci-summary-gap.md) (SLI/SLO 7),
[`validate-json-ci-summary-gap.md`](./validate-json-ci-summary-gap.md) (SLI/SLO 8),
[`python-ts-unit-tests-ci-summary-gap.md`](./python-ts-unit-tests-ci-summary-gap.md)
(SLI/SLO 9), [`render-smoke-ci-summary-gap.md`](./render-smoke-ci-summary-gap.md)
(SLI/SLO 15), the auto-qa record (SLO 16), the registry-drift record (SLO 17),
[`lint-workflows-ci-summary-gap.md`](./lint-workflows-ci-summary-gap.md)
(SLI/SLO 24) and
[`scan-workflows-ci-summary-gap.md`](./scan-workflows-ci-summary-gap.md)
(SLI/SLO 25) - but inverted: for this workflow the record itself is the
oldest in the family (PR
[#600](https://github.com/kubestellar/console-marketplace/pull/600),
2026-09-06, the repo's second summary record after
`MARKETPLACE_QUALITY_SUMMARY`), and the gap was that **no documentation
surface named it**: no runbook, no SLO row, no README Operational Runbooks
row, no drift pin (issue
[#1419](https://github.com/kubestellar/console-marketplace/issues/1419)).
Every sibling record was indexed on at least the SLO table and the README
table with a drift suite holding it there.

Why the record matters here more than most: the card-test-coverage gate is
**informational-only** - `scripts/check-card-test-coverage.sh` always exits
0 (`Exit code: 0 always — informational only, never blocks CI`, the script's
own header), so a run whose diff added untested card components concludes
**green** at both the step and the run level. No alert layer keyed on
conclusions can see a gap; the record's `gap_count` leg is that gap's only
grep-able observable - the same green-run blindness shape SLO 24 was filed
over for shellcheck's advisory `continue-on-error` gate and SLO 25 for
stale's green-behind-continue-on-error sweep.

No workflow half is pending and none ever was: the workflow's existing
`Detect untested card components` step runs the script and echoes its
stdout, so the record lands in the step log by construction. The wiring
this runbook documents is the documentation-and-pin half this gap was.

## Current Status

> **Wired since 2026-09-06** (PR
> [#600](https://github.com/kubestellar/console-marketplace/pull/600)):
> `scripts/check-card-test-coverage.sh` emits the record on every run, and
> the workflow's `Detect untested card components` step echoes it into the
> step log. Verified live on run
> [49147756542](https://github.com/kubestellar/console-marketplace/actions/runs/49147756542)
> (PR #1357, 2026-12-13): the step log carries
> `CARD_TEST_COVERAGE_SUMMARY: {"changed_card_count":0,"gap_count":0,"exit_code":0}`.
> The documentation half - this runbook, SLO row 27, the README
> Operational Runbooks row and the
> [`tests/card-test-coverage-summary-drift.test.mjs`](../tests/card-test-coverage-summary-drift.test.mjs)
> drift suite - landed 2026-12-17 with issue
> [#1419](https://github.com/kubestellar/console-marketplace/issues/1419),
> three months after the record itself.

## When to Use This Runbook

- You want a past card-coverage run's verdict (how many card components
  the diff changed, how many had no test file) without opening the PR
  comment the workflow posts: grep the record line.
- You are auditing history - which PRs added card components without
  tests before a card broke in production? - and need a machine-readable
  answer per run.
- You are watching a merge that added untested cards: the run stays
  green (the gate never blocks), so the record's `gap_count` leg is the
  only observable that distinguishes checked-and-clean from
  checked-and-found-gaps.

## What the record contains

A single-line `CARD_TEST_COVERAGE_SUMMARY: {...}` JSON record with fixed
keys only:

| Key | Meaning |
|---|---|
| `changed_card_count` | Card-component files the diff added or renamed (`web/src/components/cards/<name>/index.tsx` plus the per-file helpers), counted by the script's own `git diff --diff-filter=AR` walk at run time - passing and gapped cards both count |
| `gap_count` | Of those, how many lack a direct test file (a card directory with no `__tests__/` or co-located `*.test.*`, a helper with no `<base>.test.*`). **This is the only grep-able observable of a gap**: the gate is informational-only, so the run and the step stay green on any value |
| `exit_code` | Always `0` - the informational-only contract. `tests/scripts/test_check_card_test_coverage_branches.py`'s `test_summary_exit_code_is_zero_even_when_gaps_reported` pins that the record advertises `0` even on a run with gaps |

Counts are bounded by the PR's own diff, never by unbounded input. No
per-file names, no free-text findings, no exporter, no external data
flow: stdout only.

Polarity rules the record carries (the convention every sibling record
in this repo already encodes - an absent measurement must never read as
a clean window):

- A green run with a missing record line is itself a signal: the script
  crashed mid-step (the auto-qa runbook's
  "a missing line on a green run is itself a signal" rule). The step
  concludes red in that case (`set -euo pipefail`), so a green run
  without the line means the workflow stopped calling the script - the
  drift suite's workflow-invocation arm fails first.
- `gap_count` is a real count or the line is absent; there is no
  unknown arm because the count is computed before any network or
  repository access that could fail mid-measurement (the walk is over
  `git diff` output).

Read it from the log to get the verdict without reading the markdown
report the workflow posts to the PR:

```bash
gh run view RUN_ID --repo kubestellar/console-marketplace --log | grep 'CARD_TEST_COVERAGE_SUMMARY:'
```

Re-derive it by hand from any checkout (the record prints to stdout; the
first argument is the base ref, defaulting to `origin/main`):

```bash
./scripts/check-card-test-coverage.sh origin/main
```

## Applying the Fix (documentation half - landed)

The record and its workflow invocation predate this runbook (PR #600
added both: the script's record line and the workflow's existing step,
which echoes the script's stdout). What this gap's fix carried - the
documentation-and-pin half, issue #1419 - was:

- this runbook (the `scan-workflows-ci-summary-gap.md` shape);
- SLO row 27 in `runbooks/SLO.md` (the SLO 24 form);
- one row in the README's Operational Runbooks table;
- the drift suite `tests/card-test-coverage-summary-drift.test.mjs`
  holding all four surfaces together in both directions;
- the record's name added to the enumeration in
  `runbooks/auto-qa-pipeline-failure.md`'s What-the-record-contains
  section, whose "every other workflow in this repo already has"
  completeness claim had omitted it.

No workflow file changes. If the workflow ever stops invoking
`scripts/check-card-test-coverage.sh`, the drift suite's workflow arm
fails while this runbook says the record is wired - restore the
invocation or flip this Current Status back in the same change.

## Verification

- Local run against a checkout: `./scripts/check-card-test-coverage.sh
  origin/main` prints the report, the `gap_count=N` line and the
  `CARD_TEST_COVERAGE_SUMMARY:` record.
- Live runs: every run of `card-test-coverage-check.yml` since 2026-09-06
  carries the line in its `Detect untested card components` step log
  (newest verified at this runbook's filing: run
  [49147756542](https://github.com/kubestellar/console-marketplace/actions/runs/49147756542),
  2026-12-13).
- Unit tests: `tests/scripts/test_check_card_test_coverage.py` and
  `tests/scripts/test_check_card_test_coverage_branches.py` (19 tests
  total, both files carrying unittest classes), part of the repo's
  `--fail-under=100` gate; the record's own shape is asserted by
  `test_summary_line_present_with_no_changes`,
  `test_summary_line_counts_changed_cards_including_passing_ones` and
  the exit-code-polarity arm
  `test_summary_exit_code_is_zero_even_when_gaps_reported`.
- Drift pins: `tests/card-test-coverage-summary-drift.test.mjs` holds
  the script, this runbook, SLO row 27, the README row, the workflow
  invocation and the auto-qa enumeration together in both directions.
