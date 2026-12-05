#!/usr/bin/env python3
"""Structured CI-observability summary for the `console-registry-drift.yml` workflow.

`console-registry-drift.yml`'s "Compare pinned vs. live registry parse results"
step (added with the workflow in #974) prints three bare
``parse_card_registry: pinned=333 live=333``-style lines and exits 1 on a
shrink, but writes nothing to ``$GITHUB_STEP_SUMMARY`` and emits no single
bounded, machine-readable record of the comparison. On a green run the only
usable artifact is three lines of raw log output; the pinned/live counts,
the exact parse functions exercised, and the pass/fail verdict each have to
be read out of the step log by hand. This gap mirrors the same class already
closed for ``fuzz.yml`` (``FUZZ_SUMMARY:`` line, runbooks/fuzz-yml-ci-summary-gap.md)
and ``validate-json.yml`` (``VALIDATE_JSON_SUMMARY:`` line).

This module re-implements that step's comparison as a standalone,
unit-testable script. It reads the same parse-function counts the workflow's
inline heredoc computed -- via
:func:`~validate_marketplace_lib.ts_parsing.parse_card_registry`,
:func:`~validate_marketplace_lib.ts_parsing.parse_sub_registry_categories`,
and :func:`~validate_marketplace_lib.ts_parsing.parse_card_descriptors` --
against two console checkouts (pinned and live-main), applies the same
"live went empty or shrank below pinned" shrink rule, and emits:

  - a bounded markdown table (written to ``$GITHUB_STEP_SUMMARY`` when set,
    else stdout)
  - a single-line ``REGISTRY_DRIFT_SUMMARY: {...}`` JSON record with fixed
    keys only (pinned_root, live_root, checks, shrank, empty, overall_status)
    -- counts are bounded by the three fixed parse functions, never by
    unbounded input.

Not yet wired: as of this writing the workflow's step still runs its own
inline heredoc (the pre-extraction copy of this comparison) and does not call
this module, so nothing on ``main`` invokes ``run_summary_heredoc()`` outside
the unit tests -- the summary gap this module was written to close is still
open in CI (issue #1112 is the landing tracker for the one-step workflow
edit; #1089 closed on the script half alone). The drift test
``tests/registry-drift-summary-wiring-drift.test.mjs`` pins that
not-yet-wired state and this docstring, so the two can only change together.
No exporter, metrics backend, or external data flow is added:
stdout / ``$GITHUB_STEP_SUMMARY`` only.

Usage:
    python3 scripts/registry_drift_summary.py \
        --pinned-root PATH --live-root PATH

Exit status: 0 if no parse count shrank or went empty, 1 otherwise.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass, field

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from step_summary_io import write_step_summary  # noqa: E402
from validate_marketplace_lib import ts_parsing as tp  # noqa: E402

# The three parse functions console-registry-drift.yml's comparison step
# already exercises, with the repo-relative cards directory they run against.
# A fixed, ordered list -- the workflow's inline loop iterates exactly these
# three and nothing else.
CARDS_SUBDIR = os.path.join("web", "src", "components", "cards")

PARSE_CHECKS = (
    ("parse_card_registry", tp.parse_card_registry),
    ("parse_sub_registry_categories", tp.parse_sub_registry_categories),
    ("parse_card_descriptors", tp.parse_card_descriptors),
)


def _cards_dir(console_root: str) -> str:
    """Return the cards directory the workflow's counts() runs against."""
    return os.path.join(console_root, CARDS_SUBDIR)


def _parse_counts(console_root: str) -> dict[str, int]:
    """Compute the same three counts the workflow's inline heredoc computes.

    Mirrors the ``counts(cards_dir)`` closure in
    ``.github/workflows/console-registry-drift.yml``: parse_card_registry and
    parse_card_descriptors are handed the registry/descriptors file paths
    (``.ts`` suffix), while parse_sub_registry_categories is handed the cards
    directory itself. Reuses the exact functions the quality gate itself uses
    (``validate_marketplace_lib.ts_parsing``, extracted in #670) instead of
    re-deriving a third parser, so this summary cannot drift from the check
    it reports on.
    """
    cards_dir = _cards_dir(console_root)
    registry_ts = os.path.join(cards_dir, "cardRegistry.ts")
    descriptors_ts = os.path.join(cards_dir, "cardDescriptors.registry.ts")
    return {
        "parse_card_registry": len(tp.parse_card_registry(registry_ts)),
        "parse_sub_registry_categories": len(tp.parse_sub_registry_categories(cards_dir)),
        "parse_card_descriptors": len(tp.parse_card_descriptors(descriptors_ts)),
    }


@dataclass
class DriftResult:
    """Bounded record of one pinned-vs-live parse-count comparison."""

    pinned_root: str = ""
    live_root: str = ""
    pinned: dict[str, int] = field(default_factory=dict)
    live: dict[str, int] = field(default_factory=dict)
    findings: list[str] = field(default_factory=list)

    @property
    def shrank(self) -> bool:
        """True when any live count fell below its pinned count."""
        return any(
            self.live.get(name, 0) < self.pinned.get(name, 0) for name, _ in PARSE_CHECKS
        )

    @property
    def empty(self) -> bool:
        """True when any live count went to zero (parser matched nothing)."""
        return any(self.live.get(name, 0) == 0 for name, _ in PARSE_CHECKS)

    @property
    def status(self) -> str:
        """Overall verdict under the workflow's existing shrink rule."""
        return "fail" if (self.shrank or self.empty) else "pass"


def compare(pinned_root: str, live_root: str) -> DriftResult:
    """Run the pinned vs. live comparison and collect bounded findings."""
    result = DriftResult(
        pinned_root=pinned_root,
        live_root=live_root,
        pinned=_parse_counts(pinned_root),
        live=_parse_counts(live_root),
    )
    for name, _fn in PARSE_CHECKS:
        pinned_count = result.pinned.get(name, 0)
        live_count = result.live.get(name, 0)
        if live_count == 0 or live_count < pinned_count:
            result.findings.append(
                f"{name}: pinned={pinned_count} live={live_count} — "
                f"ts_parsing.py regex may be out of sync with console's "
                f"current cardRegistry/cardDescriptors source"
            )
    return result


def render_summary_md(result: DriftResult) -> str:
    """Render the bounded markdown table for ``$GITHUB_STEP_SUMMARY``."""
    lines = [
        "### Console Registry Drift Summary",
        "",
        "| Parse check | Pinned | Live |",
        "|---|---|---|",
    ]
    for name, _fn in PARSE_CHECKS:
        lines.append(
            f"| `{name}` | {result.pinned.get(name, 0)} | {result.live.get(name, 0)} |"
        )
    lines.extend(
        [
            "",
            f"| Overall status | {result.status} |",
        ]
    )
    if result.findings:
        lines.append("")
        lines.append("**Findings:**")
        for finding in result.findings:
            lines.append(f"- {finding}")
    return "\n".join(lines) + "\n"


def render_summary_json(result: DriftResult) -> str:
    """Render the single-line ``REGISTRY_DRIFT_SUMMARY: {...}`` record."""
    record = {
        "pinned_root": result.pinned_root,
        "live_root": result.live_root,
        "checks": {
            name: {
                "pinned": result.pinned.get(name, 0),
                "live": result.live.get(name, 0),
            }
            for name, _fn in PARSE_CHECKS
        },
        "shrank": result.shrank,
        "empty": result.empty,
        "overall_status": result.status,
    }
    return f"REGISTRY_DRIFT_SUMMARY: {json.dumps(record)}"


def run_summary_heredoc(pinned_root: str, live_root: str) -> int:
    """Entry point for the workflow step's comparison, not yet called by it.

    Prints the same three ``<check>: pinned=N live=N`` lines the step always
    printed (so the log format is unchanged), then writes the markdown table
    to ``$GITHUB_STEP_SUMMARY`` (when set) and the single-line
    ``REGISTRY_DRIFT_SUMMARY: {...}`` record to stdout, and exits non-zero
    exactly when the step's existing shrink rule fails.

    The workflow does not call this yet: ``console-registry-drift.yml``'s
    step still carries its own inline heredoc (the pre-extraction copy of
    this comparison), and either way of invoking this module -- replacing
    the heredoc body with a call, or calling this function from inside a
    rewritten heredoc -- is an edit to the same file under
    ``.github/workflows/``, which needs the ``workflows`` permission to
    land (issue #1112 tracks the landing; the direct-call form is the
    one specified there).
    """
    result = compare(pinned_root, live_root)
    for name, _fn in PARSE_CHECKS:
        print(
            f"{name}: pinned={result.pinned.get(name, 0)} "
            f"live={result.live.get(name, 0)}"
        )
    for finding in result.findings:
        print(f"::error::{finding}")
    write_step_summary(render_summary_md(result))
    print(render_summary_json(result))
    return 0 if result.status == "pass" else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--pinned-root",
        required=True,
        help="Root of the pinned kubestellar/console checkout (console-pinned).",
    )
    parser.add_argument(
        "--live-root",
        required=True,
        help="Root of the live-main kubestellar/console checkout (console-main).",
    )
    args = parser.parse_args(argv)
    return run_summary_heredoc(args.pinned_root, args.live_root)


if __name__ == "__main__":
    sys.exit(main())
