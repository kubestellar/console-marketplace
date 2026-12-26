#!/usr/bin/env python3
"""Structured CI-observability summary for the node-test arm of the unit-test workflow.

``python-unit-tests.yml``'s "Run node unit tests with coverage" step runs the
repository's entire Node test suite (43 ``tests/*.test.mjs`` files at the
filing, 421 tests on main) at a hard 100% lines/branches/functions coverage
gate, and it is the only CI step that runs them (pytest does not collect
``.mjs``, per the step's own comment). Until this script's wiring landed
(commit ``3f0843a``, 2026-12-23, issue #1495's workflow half) that step left
no bounded, machine-readable record of what it ran: no ``*_SUMMARY:`` line
in the step log, no ``$GITHUB_STEP_SUMMARY`` entry. The counts lived only in
node's TAP free text (``# tests 421`` / ``# pass 420`` / ``# fail 1``). The
pytest half of the same workflow emits ``PYTHON_UNIT_TESTS_SUMMARY`` through
the root ``conftest.py`` hook (SLO 9's Python arm), so the gap was sharpest
on the failure path: when the node step fails, the pytest step is skipped,
``conftest.py`` never fires, and the run's step log carried no record of
which half failed or by how much (verified live 2026-12-18: green run
50256932539 carried exactly one structured line - the pytest record - and
the node step's 421 passing tests left zero; red run 50295452149 carried
``# fail 1`` only as TAP free text with the pytest record never appearing;
folded into the triage tracker as the telemetry component finding, the
record family's last measurement surface). This script is that record: the
workflow's "Node unit test observability summary" step (``if: always()``)
invokes it with the node step's own captured TAP output and outcome, so
every run of the workflow emits the ``NODE_UNIT_TESTS_SUMMARY:`` record
green and red alike.

This module follows the summary-script family (``lint_summary.py``,
``monitor_summary.py``, ``scan_summary.py``: ``step_summary_io`` as the shared
writer, the 100% coverage gate over ``scripts/**`` Python). It reads the
node step's own TAP summary lines from a file or stdin - never re-running
the suite, so the record can never disagree with the step's real output -
and takes the step's outcome from ``--status`` / ``NODE_UNIT_STATUS``, then emits:

  - a bounded markdown table (written to ``$GITHUB_STEP_SUMMARY`` when set,
    else stdout)
  - a single-line ``NODE_UNIT_TESTS_SUMMARY: {...}`` JSON record with fixed
    keys only (job, status, tests_total, tests_passed, tests_failed,
    tests_skipped, overall_status) - the count legs parsed from the TAP
    ``# tests`` / ``# pass`` / ``# fail`` / ``# skipped`` lines node itself
    prints at the end of every ``--test`` run.

Absent-measurement polarity (the family convention: what a leg did not
measure must never read as a clean result):

  - ``status`` is the caller-supplied step outcome and nothing else; the
    unset or off-vocabulary value is the literal ``unknown``, never ``pass``
    (re-validated through ``step_summary_io.validate_status_choices`` so a
    typo'd env value cannot flow a silent pass into the record).
  - each count leg comes from the TAP text and nothing else; a TAP input
    that carries no such line (or an unreadable file) maps the leg to the
    literal ``unknown``, never ``0`` - a missing measurement must not read
    as a clean zero-count run. The JSON record carries the counts as
    integers when measured and the string ``"unknown"`` when not.
  - the record is emitted BEFORE the exit status carries the verdict (the
    ``patrol-summary`` emit-before-exit contract): a red or unmeasured step
    still leaves the grep-able line behind.

No exporter, metrics backend, or external data flow is added: stdout /
``$GITHUB_STEP_SUMMARY`` only.

Usage:
    python3 scripts/node_unit_summary.py --status pass < node-tap.log
    python3 scripts/node_unit_summary.py --status fail --tap-file node-tap.log
    cat node-tap.log | python3 scripts/node_unit_summary.py --status unknown

Exit status: 0 only on a recorded "pass"; a "fail" verdict and the
unset/unknown fallback both leave exit 1 (the workflow caller always
supplies a real outcome, so the unknown arm is the drift guard, never a
live path).
"""
from __future__ import annotations

import argparse
import json
import os
import sys

# Make the sibling summary module importable when run as a plain script
# (the family's scripts/ directory self-path insertion).
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# The shared writer/escaper/env-default guards every summary script in the
# family imports (scripts/step_summary_io.py); one import, no private
# copies (the render-smoke drift suite's regression case).
from step_summary_io import (  # noqa: E402
    md_escape,
    validate_choices_default,
    validate_status_choices,
    write_step_summary,
)

# The single-line record's stdout prefix (the runbook's grep command keys
# on it; the drift suite pins its literal).
SUMMARY_PREFIX = "NODE_UNIT_TESTS_SUMMARY:"

# The TAP summary lines node's own test runner prints at the end of every
# run (``# tests 421`` / ``# pass 420`` / ``# fail 1`` / ``# skipped 0``).
# Each key maps to the count leg of the same name; a line node did not
# print leaves that leg unknown, never zero (the absent-measurement rule).
TAP_COUNT_KEYS = {
    "tests": "tests_total",
    "pass": "tests_passed",
    "fail": "tests_failed",
    "skipped": "tests_skipped",
}

# The longest decimal string the parser will convert with int(). CPython's
# default integer-string-conversion limit is 4300 digits (int() accepts
# exactly that many and refuses 4301), so an isdecimal-true remainder
# longer than this bound would raise ValueError from int()
# (crash-before-emit, the #1455 review's residual case). The bound is a
# sanity ceiling, not a meaningful count: node's own summary counts are
# three digits, so any remainder anywhere near the bound is a corrupt or
# adversarial log whose leg must read unknown, never a crash and never a
# fabricated integer.
MAX_COUNT_DIGITS = 4300

# The job leg this record describes. Kept a closed vocabulary of one so the
# record names which arm of the workflow produced it (the family's --job
# shape) without admitting arms no workflow carries.
JOB_CHOICES = ("node-unit",)

JOB_LABELS = {
    "node-unit": "Node Unit Tests",
}


def parse_tap_counts(tap_text: str) -> dict[str, int | str]:
    """Read the TAP ``# <key> <N>`` summary lines out of the step's output.

    The parser reads only the lines node's test runner prints after the
    final test - the exact ``# pass``-style summary block - and never
    re-runs the suite, so the counts cannot disagree with the step's real
    output. A key whose line is absent (or whose count is not an integer)
    maps to the literal ``unknown``, never ``0``: a missing measurement
    must not read as a measured clean zero (the family's polarity rule).
    """
    counts: dict[str, int | str] = {leg: "unknown" for leg in TAP_COUNT_KEYS.values()}
    for line in tap_text.splitlines():
        stripped = line.strip()
        # TAP directives and node's per-test "ok N"/"not ok N" lines never
        # start with "# <key> <digits>" in the exact summary shape, so the
        # anchored match cannot pick a count out of a test name.
        for tap_key, leg in TAP_COUNT_KEYS.items():
            prefix = f"# {tap_key} "
            if stripped.startswith(prefix):
                value = stripped[len(prefix):].strip()
                # isdecimal, not isdigit: the isdigit grammar admits
                # Unicode digit lookalikes int() refuses (a superscript
                # two), which would crash the parse before the record is
                # emitted; isdecimal's grammar is exactly int()'s decimal
                # digits, so a lookalike leaves the leg at its unknown
                # default like any other non-count remainder (a comment,
                # not a summary line).
                #
                # The length bound is the same class of guard: CPython
                # caps int() string conversion at 4300 digits by default
                # (sys.set_int_max_str_digits), so an isdecimal-true
                # remainder longer than that still raises ValueError from
                # int() - the third crash-before-emit shape, found by the
                # #1455 review. No real node count can approach the bound
                # (the whole suite is hundreds of tests), so an over-long
                # digit run is a corrupt or adversarial log, and the leg
                # reads unknown - the same honest-unmeasured verdict as
                # every other non-count remainder.
                if value.isdecimal() and len(value) <= MAX_COUNT_DIGITS:
                    counts[leg] = int(value)
    return counts


def build_summary_record(
    job: str, status: str, counts: dict[str, int | str]
) -> dict[str, object]:
    """Return the bounded, fixed-shape summary record for the node-test step."""
    return {
        "job": job,
        "status": status,
        "tests_total": counts["tests_total"],
        "tests_passed": counts["tests_passed"],
        "tests_failed": counts["tests_failed"],
        "tests_skipped": counts["tests_skipped"],
        "overall_status": status,
    }


def format_step_summary_markdown(record: dict[str, object]) -> str:
    """Render the node-test step's record as its Summary-tab table.

    Every string leg routes through ``md_escape`` (the #1178
    render-boundary rule) so a future key cannot break out of the table
    even though ``--job``'s and ``--status``'s choices bound them today;
    the label lookup falls back to the raw job so a caller-built record
    still renders.
    """
    job = str(record["job"])
    label = JOB_LABELS.get(job, job)
    esc = lambda value: md_escape(str(value))  # noqa: E731
    rows = [
        ("Job", esc(job)),
        ("Status", esc(record["status"])),
        ("Tests total", esc(record["tests_total"])),
        ("Tests passed", esc(record["tests_passed"])),
        ("Tests failed", esc(record["tests_failed"])),
        ("Tests skipped", esc(record["tests_skipped"])),
        ("Overall status", esc(record["overall_status"])),
    ]
    cells = [f"| {field} | {value} |" for field, value in rows]
    lines = [f"### {md_escape(label)} Summary", "", "| Field | Value |", "|---|---|", *cells, ""]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    parser = argparse.ArgumentParser(
        description="Emit the bounded NODE_UNIT_TESTS_SUMMARY record for the node-test step."
    )
    parser.add_argument(
        "--status",
        dest="status",
        default=os.environ.get("NODE_UNIT_STATUS", "unknown"),
        choices=["pass", "fail", "unknown"],
        help="the node-test step's outcome",
    )
    parser.add_argument(
        "--job",
        dest="job",
        default=os.environ.get("JOB", "node-unit"),
        choices=sorted(JOB_CHOICES),
        help="which workflow arm the record describes (node-unit)",
    )
    parser.add_argument(
        "--tap-file",
        dest="tap_file",
        default=None,
        help="file holding the node step's TAP output (default: stdin)",
    )
    args = parser.parse_args(argv)

    # argparse applies choices only to CLI-supplied values; a default sourced
    # from an environment variable bypasses the check entirely, so the env
    # value is re-validated here (the step_summary_io guard that keeps a
    # typo'd NODE_UNIT_STATUS from silently flowing into the record as
    # "pass").
    validate_status_choices(parser, "--status", args.status, "NODE_UNIT_STATUS")
    # The job leg carries the same env-default shape (issue #1407's class):
    # without this guard a JOB typo flows into the record's job leg as a
    # silent string, so the refusal is argparse's clean code-2 exit.
    validate_choices_default(parser, "--job", args.job, "JOB", sorted(JOB_CHOICES))

    if args.tap_file is None:
        tap_text = sys.stdin.read()
    else:
        try:
            with open(args.tap_file, encoding="utf-8") as fh:
                tap_text = fh.read()
        except (OSError, UnicodeDecodeError):
            # An unreadable TAP file leaves every count unknown - the
            # honest-unreadable fallback, never a clean zero - and the
            # status leg still carries the caller-supplied outcome, so an
            # unreadable read can never pair with a pass to fake a clean
            # measured run. UnicodeDecodeError rides the same fallback:
            # the parked wiring spec pipes the node step's combined
            # stdout+stderr into the TAP file, so a test process emitting
            # binary output to stderr (or a killed step leaving a partial
            # multibyte sequence) produces a file that is present but not
            # valid UTF-8, and the record must still be emitted rather
            # than crashing before the grep-able line (emit-before-exit).
            tap_text = ""

    counts = parse_tap_counts(tap_text)
    record = build_summary_record(args.job, args.status, counts)

    print(f"{SUMMARY_PREFIX} {json.dumps(record, sort_keys=True)}")
    write_step_summary(format_step_summary_markdown(record))

    return 0 if args.status == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
