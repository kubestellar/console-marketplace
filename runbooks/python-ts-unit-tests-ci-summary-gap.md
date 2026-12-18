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
> --include='scripts/*.py,scripts/validate_marketplace_lib/*.py'` → 100%, no
> misses). [Issue #620](https://github.com/kubestellar/console-marketplace/issues/620),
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

## The node arm's own record (`NODE_UNIT_TESTS_SUMMARY`) - the last measurement surface with no record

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
> **the node arm's workflow half is not yet wired.**
> `python-unit-tests.yml` does not invoke the script yet (a
> workflows-capable lane must land the Applying-the-Fix step text below),
> so no run of the node step emits the `NODE_UNIT_TESTS_SUMMARY:` record;
> the manual command below is the only way to get one, and the drift
> suite's wiring pins keep this wording anchored until the step lands. The
> record can still be run by hand from any TAP capture:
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

### Applying the Fix (workflow wiring - pending a workflows-capable lane)

The wiring act is one `if: always()` step after the node step in
`.github/workflows/python-unit-tests.yml`, feeding the step's real outcome
and its own TAP output so the record can never disagree with the run. The
node step needs `id: node-tests` and a TAP capture added to its invocation
(the `tee` preserves the console output the step already prints):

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
  covered; verify the gate's run after landing.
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
  together in both directions, including the unwired state this change
  ships in.
