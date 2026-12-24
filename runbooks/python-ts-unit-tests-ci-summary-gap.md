# `python-unit-tests.yml` / `ts-unit-tests.yml` CI-Observability Summary Gap

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/python-unit-tests.yml`,
`.github/workflows/ts-unit-tests.yml`

---

## Scope Note

This runbook covers the **missing structured pass/fail summary** in both unit-test
workflows — the same gap class already documented for `fuzz.yml`
([`fuzz-yml-ci-summary-gap.md`](./fuzz-yml-ci-summary-gap.md)) and `validate-json.yml`
([`validate-json-ci-summary-gap.md`](./validate-json-ci-summary-gap.md)).
`python-unit-tests.yml`'s "Run tests with coverage" and "Check coverage threshold"
steps, and `ts-unit-tests.yml`'s "Run vitest with coverage gate" step, only emit raw
pytest/coverage/vitest tool output. No step in either workflow writes to
`$GITHUB_STEP_SUMMARY`, no step uses `if: always()`, and there is no single-line
machine-readable summary record for either job. See
[issue #636](https://github.com/kubestellar/console-marketplace/issues/636) for the
original finding.

## Current Status

> **Both sides: resolved.**
>
> **Python side:** fixed via `conftest.py`, no workflow edit needed. A root-level
> `conftest.py` hooks `pytest_terminal_summary`/`pytest_sessionfinish` to emit a
> `PYTHON_UNIT_TESTS_SUMMARY: {...}` JSON line and a `$GITHUB_STEP_SUMMARY` Markdown
> table for every `pytest tests/` run — including the exact
> `python -m coverage run --branch --source=scripts -m pytest tests/ -v` invocation
> `python-unit-tests.yml`'s "Run tests with coverage" step already uses. This
> sidesteps the `workflows` permission blocker entirely: `$GITHUB_STEP_SUMMARY` is a
> runner-provided env var present in every Actions job step regardless of workflow
> wiring, and pytest auto-loads a root `conftest.py` with no workflow change
> required. See `conftest.py` and `tests/test_conftest_summary.py` (unit tests for
> the bounded record/markdown builders) and verification notes in
> [issue #636](https://github.com/kubestellar/console-marketplace/issues/636).
>
> Bounded, stdout/step-summary-only output: fixed integer fields (passed/failed/
> skipped/errors/xfailed/xpassed/total, exit_status, overall_status) — no per-test
> names, no exporter, no external data flow. The separate "Check coverage
> threshold" step (a plain `coverage report` invocation, not itself a pytest run)
> is unaffected and out of scope here. Its gate previously failed with the
> unsatisfiable `--fail-under=100` gap first described in
> [issue #631](https://github.com/kubestellar/console-marketplace/issues/631)
> (later duplicated by [issue #620](https://github.com/kubestellar/console-marketplace/issues/620),
> which reproduced the identical failure independently). The underlying gate
> itself is now **resolved**: `.coveragerc` (merged via
> [PR #632](https://github.com/kubestellar/console-marketplace/pull/632),
> closing #631) excludes the one provably-dead partial branch, and
> `python-unit-tests.yml`'s "Check coverage threshold" step has passed on every
> `main` run since (re-verified this pass: `coverage report --fail-under=100
> --include='scripts/**/*.py'` — the recursive pattern set since issue
> [#1464](https://github.com/kubestellar/console-marketplace/issues/1464)'s
> workflow half — → 100%, no misses, with the `if console_path:` partial-branch
> exclusion pinned to exactly the two cli.py guards it was filed over by
> `tests/test_coveragerc_partial_branches.py`). [Issue #620](https://github.com/kubestellar/console-marketplace/issues/620),
> [issue #631](https://github.com/kubestellar/console-marketplace/issues/631), and
> [issue #693](https://github.com/kubestellar/console-marketplace/issues/693) (the
> confirmed duplicate-PR/issue analysis) are all closed.
>
> **TypeScript side (`ts-unit-tests.yml`): also fixed.** Unlike the Python fix, a
> no-workflow-edit path wasn't available for vitest (see the prior reasoning
> below, kept for context), but the ready-to-apply diff was subsequently applied
> directly to `.github/workflows/ts-unit-tests.yml` by a differently-scoped
> automation run that carries the `workflows` GitHub App permission (commit
> `cd698b0`, "add CI summary to ts-unit-tests.yml") — not by telemetry. Confirmed
> present on `main` as of this audit pass: the "Run vitest with coverage gate"
> step has an `id`, and a final `if: always()` "TypeScript unit test observability
> summary" step writes a `$GITHUB_STEP_SUMMARY` table and a
> `TS_UNIT_TESTS_SUMMARY: {...}` line, matching the diff below.
> [Issue #636](https://github.com/kubestellar/console-marketplace/issues/636),
> [issue #545](https://github.com/kubestellar/console-marketplace/issues/545),
> [issue #573](https://github.com/kubestellar/console-marketplace/issues/573), and
> [issue #597](https://github.com/kubestellar/console-marketplace/issues/597) are
> all closed. The diff below is kept only as a historical record; do not
> re-attempt this fix or re-open any of these issues.
>
> The paragraph below describes why telemetry itself did not pursue the
> vitest-reporter path in the round the fix was originally scoped, preserved for
> context on why the ready-to-apply diff (rather than a custom reporter) was the
> path actually taken:

## When to Use This Runbook

- You want to confirm what a past `python-unit-tests.yml` or `ts-unit-tests.yml` run
  actually tested (pass/fail counts, coverage percentage) without opening the raw
  pytest/vitest log and reading tool-native output line by line.
- You are a maintainer looking to close
  [issue #636](https://github.com/kubestellar/console-marketplace/issues/636) and
  want the exact diffs to apply, without waiting on another automated attempt.

## Ready-to-Apply Diff: `python-unit-tests.yml` (optional — superseded by `conftest.py`)

**Superseded.** The `conftest.py` fix above already gives this workflow a
structured summary without any workflow edit. This diff is kept only in case a
maintainer later prefers a workflow-level implementation instead (e.g. to also
cover the separate coverage-threshold step's outcome in the same JSON record).
Validated against `.github/workflows/python-unit-tests.yml` at commit `212a551`.

<details>
<summary>Diff</summary>

```diff
diff --git a/.github/workflows/python-unit-tests.yml b/.github/workflows/python-unit-tests.yml
index 450a41d..140d716 100644
--- a/.github/workflows/python-unit-tests.yml
+++ b/.github/workflows/python-unit-tests.yml
@@ -39,9 +39,65 @@ jobs:
           pip install pytest==8.3.4 coverage==7.6.10 requests==2.32.3
 
       - name: Run tests with coverage
+        id: pytest-run
         run: |
-          python -m coverage run --branch --source=scripts -m pytest tests/ -v
+          set +e
+          python -m coverage run --branch --source=scripts -m pytest tests/ -v 2>&1 | tee /tmp/pytest-output.log
+          PYTEST_EXIT=${PIPESTATUS[0]}
+          set -e
+          # Parse pytest's own bounded final summary line (e.g. "427 passed, 1
+          # xfailed, 9 subtests passed in 6.22s", optionally "="-padded to
+          # terminal width). Strip the padding/timing suffix, then match each
+          # comma-separated field exactly against "<N> passed"/"<N> failed" so
+          # an unrelated "N subtests passed" fragment can't be picked up.
+          SUMMARY_LINE=$(grep -E 'passed|failed' /tmp/pytest-output.log | tail -1)
+          CLEAN_LINE=$(echo "$SUMMARY_LINE" | sed -E 's/^=+ *//; s/ *=+$//; s/ in [0-9.]+s.*$//')
+          PASSED=$(echo "$CLEAN_LINE" | grep -oE '(^|, )[0-9]+ passed(,|$)' | grep -oE '[0-9]+' | head -1)
+          FAILED=$(echo "$CLEAN_LINE" | grep -oE '(^|, )[0-9]+ failed(,|$)' | grep -oE '[0-9]+' | head -1)
+          echo "passed=${PASSED:-0}" >> "$GITHUB_OUTPUT"
+          echo "failed=${FAILED:-0}" >> "$GITHUB_OUTPUT"
+          exit "$PYTEST_EXIT"
 
       - name: Check coverage threshold
+        id: coverage-check
+        if: always()
         run: |
-          python -m coverage report --fail-under=100 --include='scripts/validate_marketplace.py'
+          set +e
+          python -m coverage report --fail-under=100 --include='scripts/validate_marketplace.py' | tee /tmp/coverage-output.log
+          COVERAGE_EXIT=${PIPESTATUS[0]}
+          set -e
+          COVERAGE_PCT=$(grep TOTAL /tmp/coverage-output.log | awk '{print $NF}' | tr -d '%')
+          echo "coverage_pct=${COVERAGE_PCT:-N/A}" >> "$GITHUB_OUTPUT"
+          exit "$COVERAGE_EXIT"
+
+      - name: Python unit test observability summary
+        if: always()
+        run: |
+          PYTEST_OUTCOME="${{ steps.pytest-run.outcome }}"
+          COVERAGE_OUTCOME="${{ steps.coverage-check.outcome }}"
+          PASSED="${{ steps.pytest-run.outputs.passed || 0 }}"
+          FAILED="${{ steps.pytest-run.outputs.failed || 0 }}"
+          COVERAGE_PCT="${{ steps.coverage-check.outputs.coverage_pct || 'N/A' }}"
+
+          if [ "$PYTEST_OUTCOME" = "success" ] && [ "$COVERAGE_OUTCOME" = "success" ]; then
+            OVERALL_STATUS="pass"
+          else
+            OVERALL_STATUS="fail"
+          fi
+
+          {
+            echo "### Python Unit Test Summary"
+            echo ""
+            echo "| Field | Value |"
+            echo "|---|---|"
+            echo "| Tests passed | ${PASSED} |"
+            echo "| Tests failed | ${FAILED} |"
+            echo "| Coverage % (validate_marketplace.py) | ${COVERAGE_PCT} |"
+            echo "| Overall status | ${OVERALL_STATUS} |"
+          } >> "$GITHUB_STEP_SUMMARY"
+
+          echo "PYTHON_UNIT_TESTS_SUMMARY: {\"tests_passed\":${PASSED},\"tests_failed\":${FAILED},\"coverage_pct\":\"${COVERAGE_PCT}\",\"overall_status\":\"${OVERALL_STATUS}\"}"
+
+          if [ "$OVERALL_STATUS" != "pass" ]; then
+            exit 1
+          fi
```

</details>

## Applied Diff: `ts-unit-tests.yml` (historical reference)

Validated against `.github/workflows/ts-unit-tests.yml` at commit `212a551`.

<details>
<summary>Diff</summary>

```diff
diff --git a/.github/workflows/ts-unit-tests.yml b/.github/workflows/ts-unit-tests.yml
index e54d6b4..c93fb6e 100644
--- a/.github/workflows/ts-unit-tests.yml
+++ b/.github/workflows/ts-unit-tests.yml
@@ -49,7 +49,53 @@ jobs:
         run: ln -s "${GITHUB_WORKSPACE}/console-parent/web/node_modules" "${GITHUB_WORKSPACE}/web/node_modules"
 
       - name: Run vitest with coverage gate
+        id: vitest-run
         working-directory: console-parent/web
-        run: npx vitest run --config "${GITHUB_WORKSPACE}/vitest.marketplace.config.ts" --dir "${GITHUB_WORKSPACE}/web" --coverage
+        run: |
+          set +e
+          npx vitest run --config "${GITHUB_WORKSPACE}/vitest.marketplace.config.ts" --dir "${GITHUB_WORKSPACE}/web" --coverage 2>&1 | tee /tmp/vitest-output.log
+          VITEST_EXIT=${PIPESTATUS[0]}
+          set -e
+          # Parse vitest's own bounded "Test Files"/"Tests" summary lines, e.g.
+          # "Tests  42 passed (42)" -- first number is the bounded passed count.
+          TEST_FILES_LINE=$(grep -E '^ *Test Files' /tmp/vitest-output.log | tail -1)
+          TESTS_LINE=$(grep -E '^ *Tests' /tmp/vitest-output.log | tail -1)
+          TESTS_PASSED=$(echo "$TESTS_LINE" | grep -oE '[0-9]+ passed' | grep -oE '[0-9]+' || echo 0)
+          TESTS_FAILED=$(echo "$TESTS_LINE" | grep -oE '[0-9]+ failed' | grep -oE '[0-9]+' || echo 0)
+          echo "test_files_summary=${TEST_FILES_LINE:-N/A}" >> "$GITHUB_OUTPUT"
+          echo "tests_passed=${TESTS_PASSED:-0}" >> "$GITHUB_OUTPUT"
+          echo "tests_failed=${TESTS_FAILED:-0}" >> "$GITHUB_OUTPUT"
+          exit "$VITEST_EXIT"
         env:
           NODE_OPTIONS: '--max_old_space_size=4096'
+
+      - name: TypeScript unit test observability summary
+        if: always()
+        run: |
+          VITEST_OUTCOME="${{ steps.vitest-run.outcome }}"
+          TESTS_PASSED="${{ steps.vitest-run.outputs.tests_passed || 0 }}"
+          TESTS_FAILED="${{ steps.vitest-run.outputs.tests_failed || 0 }}"
+          TEST_FILES_SUMMARY="${{ steps.vitest-run.outputs.test_files_summary || 'N/A' }}"
+
+          if [ "$VITEST_OUTCOME" = "success" ]; then
+            OVERALL_STATUS="pass"
+          else
+            OVERALL_STATUS="fail"
+          fi
+
+          {
+            echo "### TypeScript Unit Test Summary"
+            echo ""
+            echo "| Field | Value |"
+            echo "|---|---|"
+            echo "| Test files | ${TEST_FILES_SUMMARY} |"
+            echo "| Tests passed | ${TESTS_PASSED} |"
+            echo "| Tests failed | ${TESTS_FAILED} |"
+            echo "| Overall status | ${OVERALL_STATUS} |"
+          } >> "$GITHUB_STEP_SUMMARY"
+
+          echo "TS_UNIT_TESTS_SUMMARY: {\"tests_passed\":${TESTS_PASSED},\"tests_failed\":${TESTS_FAILED},\"overall_status\":\"${OVERALL_STATUS}\"}"
+
+          if [ "$OVERALL_STATUS" != "pass" ]; then
+            exit 1
+          fi
```

</details>

## Applying the Fix (both sides done — kept for reference)

- **Python side:** applied via `conftest.py`. Confirmed: `python-unit-tests.yml`'s
  "Run tests with coverage" step's log contains a `PYTHON_UNIT_TESTS_SUMMARY:
  {...}` line and the job's **Summary** tab shows the "Python Unit Tests Summary"
  table.
- **TypeScript side:** applied via commit `cd698b0` ("add CI summary to
  ts-unit-tests.yml"), landed by a differently-scoped automation run that carries
  the `workflows` GitHub App permission — not by telemetry. Confirmed on `main`:
  the run's **Summary** tab shows the "TypeScript Unit Test Summary" table, and
  the final step's log contains a `TS_UNIT_TESTS_SUMMARY: {...}` line.
- [Issue #636](https://github.com/kubestellar/console-marketplace/issues/636) is
  closed (both sides confirmed). Do not re-attempt either fix or re-open it.

## Verifying Recovery

- Each workflow's Summary tab for the applied run shows non-zero passed/failed
  counts (and, for the Python workflow, a coverage percentage) plus an explicit
  `pass`/`fail` overall status — not just the job's own green/red indicator.
- Temporarily reintroducing a failing test causes the final summary step to
  `exit 1` with `overall_status: fail` and a non-zero failed count, rather than the
  job failing silently with only raw pytest/vitest output to inspect.

## The node arm's own record (`NODE_UNIT_TESTS_SUMMARY`) - the family's last measurement surface until 2026-12-23, wired since issue #1495

The two sides above closed SLO 9 for the pytest arm (via `conftest.py`) and
the TypeScript workflow (via its summary step). The node arm of
`python-unit-tests.yml` - the "Run node unit tests with coverage" step - was
the remaining hole: it runs the repository's entire Node test suite
(43 `tests/*.test.mjs` files, 421 tests on main at the filing) at a hard
100% lines/branches/functions coverage gate, and it is the only CI step that
runs them (pytest does not collect `.mjs`, per the step's own comment).
A run of that step left no bounded, machine-readable record: no `*_SUMMARY:`
line, no `$GITHUB_STEP_SUMMARY` entry, no script behind it - only node's
TAP free text (`# tests 421` / `# pass 420` / `# fail 1`).

Verified live on 2026-12-18:

- Green main run
  [50256932539](https://github.com/kubestellar/console-marketplace/actions/runs/50256932539)
  (08:27Z): exactly one structured line in the whole run log - the pytest
  `PYTHON_UNIT_TESTS_SUMMARY` from `conftest.py`. The node step's 421
  passing tests leave zero.
- Red main run
  [50295452149](https://github.com/kubestellar/console-marketplace/actions/runs/50295452149)
  (12:29Z): the step's `# fail 1` existed only as TAP free text; the pytest
  half never ran (its step is skipped after the node step fails), so the
  run's only summary record never appeared on the exact runs where a record
  matters most - the failure path.

### Current Status

> **The script half has landed** (the telemetry finding folded into the
> triage tracker): [`scripts/node_unit_summary.py`](../scripts/node_unit_summary.py)
> computes the record, is unit-tested in
> [`tests/test_node_unit_summary.py`](../tests/test_node_unit_summary.py) at
> the repo's 100% coverage gate, and is pinned by
> [`tests/node-unit-summary-drift.test.mjs`](../tests/node-unit-summary-drift.test.mjs).
>
> **the node arm's workflow half is wired: the summary step invokes the script.**
> `python-unit-tests.yml`'s `Node unit test observability summary` step
> (issue [#1495](https://github.com/kubestellar/console-marketplace/issues/1495),
> the Applying-the-Fix step text below, landed verbatim) runs
> `python3 scripts/node_unit_summary.py` with `if: always()`, feeding the
> node step's own captured TAP output and
> `steps.node-tests.outcome`, so every run of the workflow emits the
> `NODE_UNIT_TESTS_SUMMARY:` record green and red alike (the record reads
> `fail` on a red node run rather than being skipped); the drift suite's
> wiring pins hold the wired state in both directions. The record can
> still be run by hand from any TAP capture:
>
> ```bash
> python3 scripts/node_unit_summary.py --status pass < node-tap.log
> python3 scripts/node_unit_summary.py --status fail --tap-file node-tap.log
> ```

### What the record contains

A single-line `NODE_UNIT_TESTS_SUMMARY: {...}` JSON record with fixed keys
only:

| Key | Meaning |
|---|---|
| `job` | `node-unit` - the workflow arm the record describes (the only arm this record covers; the pytest arm has its own record through `conftest.py`) |
| `status` | The step's outcome: `pass` / `fail` / `unknown` (from `--status` / `NODE_UNIT_STATUS`; absent or typo'd values never map to `pass` - the env default is re-validated the same way `lint_summary.py` re-validates `JOB_STATUS`) |
| `tests_total` | Node's own `# tests` summary count, parsed from the step's TAP text; `unknown` when the line is absent |
| `tests_passed` | Node's own `# pass` count, same terms |
| `tests_failed` | Node's own `# fail` count, same terms |
| `tests_skipped` | Node's own `# skipped` count, same terms |
| `overall_status` | Mirrors `status`: the one-word verdict for log readers |

Polarity rules the record carries (the convention every sibling record
already encodes - an absent measurement must never read as a clean window):

- `status` comes from the caller-supplied step outcome only; unknown/absent
  maps to the literal `unknown`, never `pass`.
- Each count leg comes from the step's own TAP summary lines and nothing
  else - the script never re-runs the suite, so the record can never
  disagree with the step's real output. A TAP input with no such line (or
  an unreadable file, or a count the parser cannot honestly convert - a
  non-digit remainder, a digit-lookalike, or a digit run past CPython's
  4300-digit `int()` conversion limit, the bound `MAX_COUNT_DIGITS`
  carries) maps that leg to the literal `unknown`, never `0`: a missing
  measurement must not read as a measured clean zero-count run.
- The record is emitted before the exit status carries the verdict
  (emit-before-exit, the `patrol-summary` contract), so a failing or
  unmeasured step still leaves the grep-able line.
- Exit status: 0 on `pass`, 1 on `fail` and on `unknown` (an unmeasured leg
  must not read as a green step in the exit contract either; the workflow
  caller always passes a real outcome, so the arm is the drift guard).

No exporter, metrics backend, or external data flow is added: stdout /
`$GITHUB_STEP_SUMMARY` only.

### Applying the Fix (workflow wiring - landed, issue #1495)

The wiring act is one `if: always()` step after the node step in
`.github/workflows/python-unit-tests.yml`, feeding the step's real outcome
and its own TAP output so the record can never disagree with the run. The
node step needs `id: node-tests` and a TAP capture added to its invocation
(the `tee` preserves the console output the step already prints). Landed
2026-12-23 by the workflows lane, verbatim:

```yaml
      - name: Run node unit tests with coverage
        id: node-tests
        run: |
          set +e
          node --experimental-test-coverage --test-coverage-include='scripts/**' --test-coverage-lines=100 --test-coverage-branches=100 --test-coverage-functions=100 --test 'tests/**/*.test.mjs' 2>&1 | tee node-tap.log
          NODE_EXIT=${PIPESTATUS[0]}
          set -e
          exit "$NODE_EXIT"

      - name: Node unit test observability summary
        if: always()
        run: python3 scripts/node_unit_summary.py --status "${{ steps.node-tests.outcome == 'success' && 'pass' || 'fail' }}" --tap-file node-tap.log
```

The summary step reads `steps.node-tests.outcome` (never a bare `success()`,
so a red node run records `fail` rather than being skipped) and the TAP file
the node step itself wrote, so the counts are the step's real counts. The
step needs no new permissions (`contents: read` already covers the job).

Notes for the applying lane:

- `check_workflow_paths.py` (the workflow-paths gate) holds: the workflow's
  `paths:` filters already name `scripts/**` adjacent entries for the
  summary scripts the validators read, so the new script's edit path is
  covered; verified on the landing branch's tree.
- The drift pins in `tests/node-unit-summary-drift.test.mjs` flip with the
  wiring in the same PR (this runbook's Current Status, SLO 9's mechanism
  column, and the README row go together - the both-directions shape the
  lint and monitor wiring-drift suites established).

### Node-arm Verification

- Local run against a captured TAP: `python3 scripts/node_unit_summary.py
  --status pass < node-tap.log` emits the four count legs as integers; an
  empty input emits `unknown` on every count leg (never `0`), and with no
  `--status` (the `unknown` default) exits 1 - a `--status pass` run exits
  0 whatever the count legs carry, since the exit contract carries the
  status verdict, not the counts.
- Unit tests: `tests/test_node_unit_summary.py` (30 tests, 100% line and
  branch coverage on the script), part of the repo's `--fail-under=100`
  gate.
- Drift pins: `tests/node-unit-summary-drift.test.mjs` holds the script,
  this runbook, SLO 9, the README row and the workflow's wiring state
  together in both directions, including the wired state this change
  ships in.

## The TS arm's zero-parse defect (`TS_UNIT_TESTS_SUMMARY` has read zero counts on every run)

The two sections above closed SLO 9's pytest arm (via `conftest.py`) and
landed the TS arm's record (commit `cd698b0`, PR #753, 2026-09-17, closing
issue #724). But the TS record's **count legs have read zero on every run
since the day it landed** - the record exists and its `overall_status` leg
is correct, while `tests_passed` and `tests_failed` always read the literal
`0` and the Step Summary table's "Test files" cell always reads `N/A`.

Verified live on 2026-12-18:

- Green main run
  [50295299520](https://github.com/kubestellar/console-marketplace/actions/runs/50295299520)
  (12:28Z): the summary step's env block reads `TESTS_PASSED: 0`,
  `TEST_FILES_SUMMARY: N/A`, and the emitted record is a zero-count
  shape - while the same run's vitest output prints
  `Test Files  81 passed (81)` and `Tests  708 passed (708)` three
  kilobytes earlier in the same step log.
- The same zero pair on green runs
  [50278961148](https://github.com/kubestellar/console-marketplace/actions/runs/50278961148)
  (708 tests), 50278202888, 50270611074, and on the 2026-10-06 run
  [37405896806](https://github.com/kubestellar/console-marketplace/actions/runs/37405896806)
  (616 tests) - the defect is as old as the record, not a recent
  regression.
- Red runs carry the same damage in the dangerous direction: a failing
  vitest run would read `tests_failed` `0` while the step exits non-zero.

### The zero-parse mechanism (why the greps never match)

The record the step emits on a green 708-test run reads
`TS_UNIT_TESTS_SUMMARY: {"tests_passed":0,"tests_failed":0,...}` - the
literal zero pair - while the run's own vitest output says 708 passed.

The vitest step captures its own output with
`2>&1 | tee /tmp/vitest-output.log`, then parses the log with two
line-anchored greps:

```bash
TEST_FILES_LINE=$(grep -E '^ *Test Files' /tmp/vitest-output.log | tail -1)
TESTS_LINE=$(grep -E '^ *Tests' /tmp/vitest-output.log | tail -1)
```

But vitest writes **ANSI-colored** summary lines into the piped log
(runner output is not a plain TTY, and vitest colorizes anyway): each
summary line begins with the dim escape `ESC[2m`, so the line's first
bytes are `\x1b[2m`, not spaces. The `^ *Test Files` anchor (line start,
optional spaces, then the literal label) can never match a line that
starts with an escape sequence. `TESTS_LINE` and `TEST_FILES_LINE`
therefore stay empty on every run, and the count extractions fall through
to their `|| echo 0` fallbacks - a clean zero-count record standing in
for a 708-test green run. This is the exact absent-measurement polarity
every other `*_SUMMARY` record in this repo encodes against (an unmeasured
leg must read `unknown`, never `0`), and the same defect class the node
arm's finding filed over TAP free text.

### Current Status

> **The script half has landed** (the zero-parse finding):
> [`scripts/ts_unit_summary.py`](../scripts/ts_unit_summary.py) parses the
> vitest step's own captured log - stripping the ANSI escapes first, then
> matching the two summary lines with a line-anchored grammar that covers
> the green and mixed verdict shapes - and emits an honest
> `TS_UNIT_TESTS_SUMMARY: {...}` record. It is unit-tested in
> [`tests/test_ts_unit_summary.py`](../tests/test_ts_unit_summary.py) at
> the repo's 100% coverage gate, and pinned by
> [`tests/ts-unit-summary-drift.test.mjs`](../tests/ts-unit-summary-drift.test.mjs).
>
> **the TS arm's workflow half is wired: the summary step invokes the script.**
> `ts-unit-tests.yml`'s summary step runs
> [`scripts/ts_unit_summary.py`](../scripts/ts_unit_summary.py) with the
> step's own captured vitest log, so every run of the step emits the
> real counts (the zero-parse defect's fix wired; the drift suite's
> wiring pins hold the wired state in both directions). The record can
> still be run by hand from any captured vitest log:
>
> ```bash
> python3 scripts/ts_unit_summary.py --status pass < vitest-output.log
> python3 scripts/ts_unit_summary.py --status fail --vitest-log vitest-output.log
> ```

### What the record contains

A single-line `TS_UNIT_TESTS_SUMMARY: {...}` JSON record with fixed keys
only:

| Key | Meaning |
|---|---|
| `job` | `vitest` - the workflow arm the record describes (the only arm this record covers; the pytest arm has its own record through `conftest.py`, the node arm through `node_unit_summary.py`) |
| `status` | The step's outcome: `pass` / `fail` / `unknown` (from `--status` / `TS_UNIT_STATUS`; absent or typo'd values never map to `pass` - the env default is re-validated the same way `lint_summary.py` re-validates `JOB_STATUS`) |
| `files_total` | The parenthesized total from vitest's own `Test Files` line, parsed after the ANSI strip; `unknown` when the line or its total is absent |
| `files_passed` | The passed count from the same line, same terms |
| `tests_total` | The parenthesized total from vitest's own `Tests` line, same terms |
| `tests_passed` | The passed count from the same line, same terms |
| `tests_failed` | The failed count from the same line (the mixed shape `Tests  42 failed | 666 passed (708)`); `unknown` when no failed token appears (a green run's line carries none) |
| `overall_status` | Mirrors `status`: the one-word verdict for log readers |

Polarity rules the record carries (the convention every sibling record
already encodes - an absent measurement must never read as a clean
window):

- `status` comes from the caller-supplied step outcome only; unknown/absent
  maps to the literal `unknown`, never `pass`.
- Each count leg comes from the step's own log lines and nothing else -
  the script never re-runs the suite, so the record can never disagree
  with the step's real output. ANSI escapes are stripped mechanically and
  totally (every CSI run) before the line-anchored match, so a colored
  and an uncolored log parse identically. A log with no summary line (or
  an unreadable file, or a count the parser cannot honestly convert - a
  non-decimal remainder or a digit run past CPython's 4300-digit `int()`
  conversion limit, the bound `MAX_COUNT_DIGITS` carries) maps that leg
  to the literal `unknown`, never `0`: a missing measurement must not
  read as a measured clean zero-count run. This is the exact rule the
  workflow's current inline parse violates on every run.
- The record is emitted before the exit status carries the verdict
  (emit-before-exit, the `patrol-summary` contract), so a failing or
  unmeasured step still leaves the grep-able line.
- Exit status: 0 on `pass`, 1 on `fail` and on `unknown` (an unmeasured leg
  must not read as a green step in the exit contract either; the workflow
  caller always passes a real outcome, so the arm is the drift guard).

No exporter, metrics backend, or external data flow is added: stdout /
`$GITHUB_STEP_SUMMARY` only.

### Applying the Fix (workflow wiring - pending a workflows-capable lane)

The wiring act is one replacement step in
`.github/workflows/ts-unit-tests.yml`: the existing "TypeScript unit test
observability summary" step (whose inline greps are the zero-parse
defect) is replaced by an invocation of the script, keeping the step's
`if: always()` and its re-fail behavior. The vitest step itself needs no
change - it already tees its output to `/tmp/vitest-output.log` and
publishes its outcome; the summary step reads both.

```yaml
      - name: TypeScript unit test observability summary
        if: always()
        env:
          TS_UNIT_STATUS: ${{ steps.vitest-run.outcome == 'success' && 'pass' || 'fail' }}
        run: |
          python3 scripts/ts_unit_summary.py --status "$TS_UNIT_STATUS" --vitest-log /tmp/vitest-output.log
```

The step reads `steps.vitest-run.outcome` (never a bare `success()`, so a
red vitest run records `fail` rather than being skipped) and the log file
the vitest step itself wrote, so the counts are the step's real counts.
The script exits 0 only on `pass`, so the re-fail behavior the current
step carries (`if [ "$OVERALL_STATUS" != "pass" ]; then exit 1; fi`) is
preserved by the script's own exit contract. The step needs no new
permissions (`contents: read` already covers the checkout).

(An alternative one-line patch - fixing the two greps by stripping the
escapes first, e.g. piping the log through `sed 's/\x1b\[[0-9;]*m//g'`
before the anchored grep - would repair the counts but keep the record's
zero-on-absent polarity (`|| echo 0`), so the script replacement is the
recommended shape; a workflows lane choosing the grep patch must also fix
the `|| echo 0` fallbacks to emit `unknown`.)

Notes for the applying lane:

- `check_workflow_paths.py` (the workflow-paths gate) holds: the
  workflow's `paths:` filters already name `scripts/**` adjacent entries
  for the summary scripts the validators read, so the new script's edit
  path is covered; verify the gate's run after landing.
- The drift pins in `tests/ts-unit-summary-drift.test.mjs` flip with the
  wiring in the same PR (this runbook's Current Status, SLO 9's mechanism
  column, and the README row go together - the both-directions shape the
  node-unit and lint wiring-drift suites established).
- The old `tests_passed` / `tests_failed` / `test_files_summary` step
  outputs the summary step consumed are no longer needed by the
  replacement (the script parses the log directly); the vitest step may
  keep publishing them or drop them, but the summary step must read the
  log file, not the outputs (the outputs are the defect's product).

### TS-arm Verification

- Local run against a captured log: `python3 scripts/ts_unit_summary.py
  --status pass < vitest-output.log` emits the count legs as integers when
  the log carries vitest's summary lines; an empty input emits `unknown`
  on every count leg (never `0`), and with no `--status` (the `unknown`
  default) exits 1 - a `--status pass` run exits 0 whatever the count
  legs carry, since the exit contract carries the status verdict, not the
  counts.
- Unit tests: `tests/test_ts_unit_summary.py` (34 tests, 100% line and
  branch coverage on the script), part of the repo's `--fail-under=100`
  gate. The suite's fixtures include the exact ANSI bytes from the CI run
  logs (the colored green shape), the plain shape, and the mixed
  failed|passed shape, so a re-break of the parse reddens there first.
- Drift pins: `tests/ts-unit-summary-drift.test.mjs` holds the script,
  this runbook, SLO 9, the README row and the workflow's wiring state
  together in both directions, including the zero-parse state this change
  ships in.

## The shell unit-test arm (`SHELL_UNIT_TESTS_SUMMARY`) - the family's last measurement surface, wired on landing

The three sections above closed SLO 9's pytest arm (via `conftest.py`),
its TypeScript arm (via the summary step) and the node arm in full (its
workflow half wired by issue
[#1495](https://github.com/kubestellar/console-marketplace/issues/1495)).
The shell unit-test arm was the
family's last measurement surface with no record at all - and the
largest: the three shell regression suites carried 756 assertions on a
main run (the patrol harness's 714, the branch-protection suite's 5, the
card-coverage suite's 37 - three times the pytest arm's suite) while
leaving no `*_SUMMARY:` line, no `$GITHUB_STEP_SUMMARY` entry, and no
script behind their verdicts. The counts lived only in each runner's
own free-text tail, in two different formats:
`Results: 5 passed, 0 failed` (branch-protection) and
`PASS: 714   FAIL: 0` (patrol, card-coverage).

Verified live on green main run
[51068061326](https://github.com/kubestellar/console-marketplace/actions/runs/51068061326)
(2026-12-22 13:21Z, the "Validator Unit Tests" job):

- the job's step log carries exactly one structured record - the pytest
  `PYTHON_UNIT_TESTS_SUMMARY` from `conftest.py` (`1165 passed, 1 xfailed`);
- the same log's shell step carries `Results: 5 passed, 0 failed` then
  `PASS: 714   FAIL: 0` as free text, with zero grep-able record lines;
- the card-coverage suite runs in its own workflow
  (`card-test-coverage-check.yml`), same shape;
- the failure path was the unmeasured path (the node arm's own finding,
  one arm over): a failing shell suite reds the step before the pytest
  step runs, so the workflow's one record never fires on the exact runs
  where a record matters most.

### Why no workflow edit is needed (the conftest.py shape, applied to shell)

Unlike the node arm (whose workflow half needed a workflows-capable lane
until issue #1495 landed it), this arm's fix never needed one: the
runners are already invoked by name in their workflows'
steps, and `$GITHUB_STEP_SUMMARY` is a runner-provided env var present
in every Actions step regardless of workflow wiring. The emission rides
each runner's own tail - exactly how the pytest arm's record rides
`conftest.py` - so no workflow edit is needed. Each of the three
runners gained the same tail after its verdict lines:

```bash
suite_status="pass"
if [ "$FAIL" -gt 0 ]; then
  suite_status="fail"
fi
if command -v python3 >/dev/null 2>&1; then
  if ! python3 "$REPO_ROOT/scripts/shell_unit_summary.py" \
      --job startup-failure-patrol \
      --status "$suite_status" \
      --suite-log <(printf 'PASS: %s   FAIL: %s\n' "$PASS" "$FAIL"); then
    if [ "$suite_status" = "pass" ]; then
      echo "shell_unit_summary.py failed on a green suite run" >&2
    fi
  fi
fi
```

The tail derives its status from the runner's own FAIL counter (never a
pasted `pass`), passes its own job leg (one of
`apply-branch-protection` / `startup-failure-patrol` /
`card-test-coverage` - one record per suite, never an aggregate), and
hands the script the runner's own verdict line through a process
substitution so the record can never disagree with the run. The emit
sits BEFORE the runner's exit verdict (emit-before-exit, the
`patrol-summary` contract), so a red suite still leaves the grep-able
line behind. The summary script's own exit mirrors only the
caller-supplied status; a python3-absent environment (none exists:
every job that runs these suites runs on a runner with python3 present,
and `python-unit-tests.yml` sets up Python in the same job) degrades to
the suite's own verdict lines, never a changed verdict.

### What the record contains

A single-line `SHELL_UNIT_TESTS_SUMMARY: {...}` JSON record with fixed
keys only:

| Key | Meaning |
|---|---|
| `job` | Which shell suite the record describes: `apply-branch-protection` / `startup-failure-patrol` / `card-test-coverage` (one record per suite run; the record never aggregates across runners) |
| `status` | The suite run's outcome: `pass` / `fail` / `unknown` (from `--status` / `SHELL_UNIT_STATUS`; absent or typo'd values never map to `pass` - the env default is re-validated the same way `lint_summary.py` re-validated `JOB_STATUS`) |
| `assertions_total` | The sum of the runner's own passed and failed verdict counts; `unknown` when either half is unmeasured (the total is derived, never fabricated) |
| `assertions_passed` | The runner's own passed count, parsed from its verdict line (`PASS: N   FAIL: M` or `Results: N passed, M failed`); `unknown` when the line is absent or refused |
| `assertions_failed` | The runner's own failed count, same terms; `unknown` when the line is absent or refused |
| `overall_status` | Mirrors `status`: the one-word verdict for log readers |

Polarity rules the record carries (the convention every sibling record
already encodes - an absent measurement must never read as a clean
window):

- `status` comes from the runner's own FAIL counter (the tail derives
  it); unknown/absent maps to the literal `unknown`, never `pass`.
- Each count leg comes from the runner's own verdict line and nothing
  else - the script never re-runs the suite, so the record can never
  disagree with the runner's real output. A verdict line that is absent
  (or an unreadable file, or a count the parser cannot honestly
  convert - a digit-lookalike, or a digit run past CPython's 4300-digit
  `int()` conversion limit, the bound `MAX_COUNT_DIGITS` carries)
  refuses the whole line: both legs read the literal `unknown`, never
  `0`. The verdict line is one grammar unit carrying both counts, so a
  half-measured line is refused rather than half-recorded - the line
  simply is not a verdict line.
- The record is emitted before the exit status carries the verdict
  (emit-before-exit, the `patrol-summary` contract), so a failing or
  unmeasured run still leaves the grep-able line.
- Exit status: 0 on `pass`, 1 on `fail` and on `unknown` (an unmeasured
  leg must not read as a green step in the exit contract either; the
  runner tail supplies the suite's real outcome, so the arm is the
  drift guard).

No exporter, metrics backend, or external data flow is added: stdout /
`$GITHUB_STEP_SUMMARY` only.

### Shell-arm Verification

- Local run against a captured tail: `python3
  scripts/shell_unit_summary.py --status pass < patrol-output.log`
  emits the three count legs as integers when the log carries the
  runner's verdict line; an empty input emits `unknown` on every count
  leg (never `0`), and with no `--status` (the `unknown` default) exits
  1 - a `--status pass` run exits 0 whatever the count legs carry,
  since the exit contract carries the status verdict, not the counts.
- Unit tests: `tests/test_shell_unit_summary.py` (31 tests, 100% line
  and branch coverage on the script), part of the repo's
  `--fail-under=100` gate. The suite's fixtures include both runners'
  exact verdict-line shapes (from run 51068061326's step log,
  2026-12-22), the mixed pass/fail shape, the per-assertion-line
  cannot-pose-as-the-verdict arm, and the lookalike and
  overlong-digit refusal arms, so a re-break of the parse reddens there
  first.
- Drift pins: `tests/shell-unit-summary-drift.test.mjs` holds the
  script, this runbook, SLO 9, the README row and all three runners'
  wired tails together in both directions, including the per-runner
  job-leg and status-derivation pins (a copy-paste between the three
  tails that passes another runner's job leg reddens there).
- Wired live: every run of `python-unit-tests.yml`'s "Run shell unit
  tests" step and `card-test-coverage-check.yml`'s "Run shell unit
  tests for the gate script" step emits the record from the runner's
  own tail, green and red alike (the red arm verified by injected
  failure: the record emits with `status: "fail"` and the runner's exit
  code stays 1).
