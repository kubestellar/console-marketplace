#!/usr/bin/env python3
"""Structured CI-observability summary for the `console-render-smoke.yml` workflow.

`console-render-smoke.yml`'s "Run render smoke-test" step (added with the
workflow in #1000) prints Playwright's free-text list and a final
``39 passed (1.3m)``-style line, but writes nothing to
``$GITHUB_STEP_SUMMARY`` and emits no single bounded, machine-readable
record of what the run exercised. On a green run the only artifacts are raw
step-log lines (the Playwright report artifact uploads only ``if:
failure()``), so which sample entries rendered, how many registry entries
that sample covers, and the pass/fail verdict each have to be read out of
the step log by hand. This gap mirrors the same class already closed for
``marketplace-quality.yml`` (``MARKETPLACE_QUALITY_SUMMARY:`` line),
``fuzz.yml`` (``FUZZ_SUMMARY:``), ``validate-json.yml``
(``VALIDATE_JSON_SUMMARY:``), the unit-test workflows
(``PYTHON_UNIT_TESTS_SUMMARY:`` / ``TS_UNIT_TESTS_SUMMARY:``) and
``console-registry-drift.yml`` (``REGISTRY_DRIFT_SUMMARY:`` -- not yet
wired: ``scripts/registry_drift_summary.py`` exists and is unit-tested,
but the workflow still runs its inline heredoc, so no run has emitted the
record; issue #1158's folded telemetry variant tracks the wiring, after
its previous tracker #1110 closed on the patrol half while this wiring
stayed parked).

This module computes the statically-derivable half of that record from this
repo's own committed files -- the data-driven sample
``e2e/console-render-smoke/smoke-sample.json`` the spec iterates, and the
``registry.json`` entries it selects -- and takes the run half (Playwright's
counts) from either the JSON report console's own CI reporter configuration
already writes (``test-results/results.json``, declared in console's
pinned ``web/playwright.config.ts`` under ``reporter:`` when ``CI: true``)
or an explicit ``--test-status`` / ``TEST_STATUS`` argument when the report
file is unavailable (the same shape ``scripts/fuzz_summary.py`` uses for
``--fuzzer-status``). It emits:

  - a bounded markdown table (written to ``$GITHUB_STEP_SUMMARY`` when set,
    else stdout)
  - a single-line ``RENDER_SMOKE_SUMMARY: {...}`` JSON record with fixed
    keys only (sample_dashboards, sample_card_presets, sample_themes,
    sample_total, registry_entries_total, registry_coverage_pct,
    tests_passed, tests_failed, tests_flaky, tests_skipped, test_status,
    overall_status) -- counts are bounded by the committed sample file and
    the fixed Playwright outcome set, never by unbounded input.

No exporter, metrics backend, or external data flow is added: stdout /
``$GITHUB_STEP_SUMMARY`` only.

Usage:
    python3 scripts/render_smoke_summary.py [--repo-root PATH]
        [--results-json PATH] [--test-status pass|fail|unknown]

Exit status: 0 if every sample entry resolves, the report (when read) has
no failures, and test-status is not "fail"; 1 otherwise.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass, field

# Local siblings (step_summary_io, validate_marketplace_lib) live next to
# this script, not beside the caller's CWD.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from step_summary_io import write_step_summary  # noqa: E402
from validate_marketplace_lib.checks_schema import get_registry_entries  # noqa: E402

# The data-driven sample the render-smoke spec iterates (see the workflow's
# own header comment: "add ids to e2e/console-render-smoke/smoke-sample.json
# to extend coverage"). Fixed, committed file -- never user input.
SAMPLE_RELPATH = os.path.join("e2e", "console-render-smoke", "smoke-sample.json")
REGISTRY_RELPATH = "registry.json"

# The three entry types the spec's test.describe loops iterate, in the
# order the spec declares them (dashboard, card-preset, theme).
SAMPLE_TYPES = ("dashboard", "card-preset", "theme")

# Playwright's JSON report path, relative to console-pinned/web/ where the
# workflow runs `npx playwright test` (console's CI reporter config writes
# it there). Documented for the workflow wiring; the script takes the full
# path via --results-json.
RESULTS_RELPATH = os.path.join("test-results", "results.json")

# The fixed set of Playwright statuses this script maps to failed/passed
# counts. Anything outside the set counts as neither (defensive only; the
# statuses below are the complete set Playwright 1.x reports per test
# result).
_FAILED_STATUSES = frozenset({"failed"})
_PASSED_STATUSES = frozenset({"passed", "expected"})


@dataclass
class SmokeResult:
    """Bounded record of one render-smoke run's statically-derivable facts."""

    sample_counts: dict[str, int] = field(default_factory=dict)
    sample_ids: dict[str, list[str]] = field(default_factory=dict)
    registry_entries_total: int = 0
    unresolved: list[str] = field(default_factory=list)
    tests_passed: int = 0
    tests_failed: int = 0
    tests_flaky: int = 0
    tests_skipped: int = 0
    test_status: str = "unknown"

    @property
    def sample_total(self) -> int:
        return sum(self.sample_counts.get(t, 0) for t in SAMPLE_TYPES)

    @property
    def registry_coverage_pct(self) -> float:
        """Share of registry entries the current sample exercises (1dp)."""
        total = self.registry_entries_total
        if total == 0:
            return 0.0
        return round(100.0 * self.sample_total / total, 1)

    @property
    def status(self) -> str:
        if self.unresolved or self.test_status == "fail":
            return "fail"
        return "pass"


def read_sample(repo_root: str, result: SmokeResult) -> None:
    """Fill ``result`` with the sample counts and registry cross-reference.

    Mirrors the resolution ``e2e/console-render-smoke/marketplace-render.spec.ts``
    performs: every id in ``smoke-sample.json`` must exist in ``registry.json``
    under the same type. An id that does not resolve is a finding (the spec's
    own ``resolveEntry`` throws on it), recorded bounded by the sample size.
    """
    sample_path = os.path.join(repo_root, SAMPLE_RELPATH)
    registry_path = os.path.join(repo_root, REGISTRY_RELPATH)

    try:
        with open(sample_path, encoding="utf-8") as fh:
            sample = json.load(fh)
    except (OSError, json.JSONDecodeError):
        # No sample file (or malformed) is itself the finding: the spec
        # would throw the same way at load time.
        result.unresolved.append(f"{SAMPLE_RELPATH}: missing or unreadable")
        return

    entries = []
    try:
        with open(registry_path, encoding="utf-8") as fh:
            entries = get_registry_entries(json.load(fh))
    except (OSError, json.JSONDecodeError):
        result.unresolved.append(f"{REGISTRY_RELPATH}: missing or unreadable")
        return
    result.registry_entries_total = len(entries)

    known: dict[str, set[str]] = {t: set() for t in SAMPLE_TYPES}
    for entry in entries:
        entry_type = entry.get("type")
        entry_id = entry.get("id")
        if entry_type in known and isinstance(entry_id, str):
            known[entry_type].add(entry_id)

    for entry_type in SAMPLE_TYPES:
        ids = sample.get(entry_type, [])
        if not isinstance(ids, list):
            result.unresolved.append(
                f"{SAMPLE_RELPATH}: '{entry_type}' is not a list"
            )
            ids = []
        result.sample_counts[entry_type] = len(ids)
        result.sample_ids[entry_type] = [str(i) for i in ids]
        for item_id in ids:
            if str(item_id) not in known[entry_type]:
                result.unresolved.append(
                    f"smoke-sample.json lists {entry_type} \"{item_id}\" "
                    f"but registry.json has no such entry"
                )


def read_results_json(report_path: str, result: SmokeResult) -> bool:
    """Fold Playwright's JSON report counts into ``result``.

    ``report_path`` is the full path to the report file (the workflow would
    pass ``console-pinned/web/test-results/results.json``). Returns True
    when the report was found and parsed. The suites tree shape is
    Playwright's own ``results.json`` (nested ``suites`` with ``specs``
    carrying ``tests`` leaves, each test holding one ``results`` array);
    only per-test final statuses are counted, so the record stays bounded
    by the sample-driven test count regardless of retry volume.
    """
    try:
        with open(report_path, encoding="utf-8") as fh:
            report = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return False

    def walk(suite: dict) -> None:
        for spec in suite.get("specs", []):
            for test in spec.get("tests", []):
                outcomes = test.get("results", [])
                if not outcomes:
                    continue
                final = outcomes[-1].get("status", "")
                retried_failed = any(
                    o.get("status") in _FAILED_STATUSES for o in outcomes[:-1]
                )
                if final in _FAILED_STATUSES:
                    # The final attempt failed: a blocking failure, even if
                    # earlier attempts failed too (Playwright's own "failed"
                    # list works the same way).
                    result.tests_failed += 1
                elif final in _PASSED_STATUSES:
                    if retried_failed:
                        # Passed only after a failed attempt: Playwright
                        # reports this as flaky, non-blocking.
                        result.tests_flaky += 1
                    else:
                        result.tests_passed += 1
                elif final == "skipped":
                    result.tests_skipped += 1

    def walk_suites(node: dict) -> None:
        walk(node)
        for child in node.get("suites", []):
            walk_suites(child)

    for suite in report.get("suites", []):
        walk_suites(suite)
    result.test_status = "fail" if result.tests_failed else "pass"
    return True


def render_summary_md(result: SmokeResult) -> str:
    lines = [
        "### Console Render Smoke Summary",
        "",
        "| Field | Value |",
        "|---|---|",
        f"| Sample dashboards | {result.sample_counts.get('dashboard', 0)} |",
        f"| Sample card-presets | {result.sample_counts.get('card-preset', 0)} |",
        f"| Sample themes | {result.sample_counts.get('theme', 0)} |",
        f"| Sample total | {result.sample_total} |",
        f"| Registry entries | {result.registry_entries_total} |",
        f"| Registry coverage | {result.registry_coverage_pct}% |",
        f"| Tests passed | {result.tests_passed} |",
        f"| Tests failed | {result.tests_failed} |",
        f"| Tests flaky | {result.tests_flaky} |",
        f"| Tests skipped | {result.tests_skipped} |",
        f"| Test status | {result.test_status} |",
        f"| Overall status | {result.status} |",
    ]
    if result.unresolved:
        lines.append("")
        lines.append("**Findings:**")
        for finding in result.unresolved:
            lines.append(f"- {finding}")
    return "\n".join(lines) + "\n"


def render_summary_json(result: SmokeResult) -> str:
    record = {
        "sample_dashboards": result.sample_counts.get("dashboard", 0),
        "sample_card_presets": result.sample_counts.get("card-preset", 0),
        "sample_themes": result.sample_counts.get("theme", 0),
        "sample_total": result.sample_total,
        "registry_entries_total": result.registry_entries_total,
        "registry_coverage_pct": result.registry_coverage_pct,
        "tests_passed": result.tests_passed,
        "tests_failed": result.tests_failed,
        "tests_flaky": result.tests_flaky,
        "tests_skipped": result.tests_skipped,
        "test_status": result.test_status,
        "overall_status": result.status,
    }
    return f"RENDER_SMOKE_SUMMARY: {json.dumps(record)}"


def main(argv: list[str] | None = None) -> int:
    default_root = os.path.normpath(os.path.join(os.path.dirname(__file__), ".."))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--repo-root",
        default=default_root,
        help="console-marketplace checkout root (default: parent of scripts/).",
    )
    parser.add_argument(
        "--results-json",
        default=os.environ.get("RENDER_SMOKE_RESULTS_JSON", ""),
        help=(
            "Playwright results.json path (console-pinned/web/test-results/"
            "results.json in the workflow). Optional: without it only the "
            "statically-derivable half of the record is emitted, with "
            "test_status taken from --test-status."
        ),
    )
    parser.add_argument(
        "--test-status",
        choices=("pass", "fail", "unknown"),
        default=os.environ.get("TEST_STATUS", "unknown"),
        help=(
            "Pass/fail result of the Playwright run. Only consulted when "
            "--results-json is absent or unreadable (the same shape "
            "scripts/fuzz_summary.py uses for --fuzzer-status)."
        ),
    )
    args = parser.parse_args(argv)

    # Same env-bypass guard as fuzz_summary.py: argparse applies `choices`
    # only to CLI-supplied values, so a default sourced from TEST_STATUS
    # must be re-validated or a typo'd env value flows into the record.
    if args.test_status not in ("pass", "fail", "unknown"):
        parser.error(
            f"argument --test-status: invalid choice: {args.test_status!r} "
            "(from TEST_STATUS; choose from 'pass', 'fail', 'unknown')"
        )

    result = SmokeResult()
    read_sample(args.repo_root, result)

    if args.results_json:
        if not read_results_json(args.results_json, result):
            result.test_status = args.test_status
    else:
        result.test_status = args.test_status

    write_step_summary(render_summary_md(result))
    print(render_summary_json(result))

    return 0 if result.status == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
