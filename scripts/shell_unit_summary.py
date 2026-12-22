#!/usr/bin/env python3
"""Structured CI-observability summary for the shell unit-test arms.

The repository's three shell regression suites run by name in CI and leave
no bounded, machine-readable record of their verdicts:

- ``scripts/test_apply-branch-protection.sh`` (5 assertions) and
  ``scripts/test_startup_failure_patrol.sh`` (714 assertions at the
  filing) run in ``python-unit-tests.yml``'s "Run shell unit tests" step;
- ``scripts/test_check-card-test-coverage.sh`` (37 assertions at the
  filing) runs in ``card-test-coverage-check.yml``'s "Run shell unit tests
  for the gate script" step.

Together that is 756 assertions on a main run - three times the pytest
arm's suite - and every one of them concluded with free text only: the
runners print their verdict lines in two different formats
(``Results: 5 passed, 0 failed`` and ``PASS: 714   FAIL: 0``) and no
``*_SUMMARY:`` line, no ``$GITHUB_STEP_SUMMARY`` entry, and no script
behind the verdict exists (verified live on green main run 51068061326,
2026-12-22: the job's log carries exactly one structured record, the
pytest ``PYTHON_UNIT_TESTS_SUMMARY`` from ``conftest.py``, while the
shell step's 719 assertions leave zero). The failure path is the
unmeasured path - the node arm's own finding: a failing shell suite reds
the step before the pytest step runs, so the workflow's one record never
fires on the exact runs where a record matters most.

Unlike the node arm, no workflow edit is needed: the runners are already
invoked by name, and ``$GITHUB_STEP_SUMMARY`` is a runner-provided env
var present in every step, so each runner's own tail emits this record
(the ``conftest.py`` shape, applied to shell). This module follows the
summary-script family (``ts_unit_summary.py`` / ``lint_summary.py`` /
``node_unit_summary.py``: ``step_summary_io`` as the shared writer, the
100% coverage gate over ``scripts/**`` Python). It reads the suite's own
captured output - never re-running the suite, so the record can never
disagree with the runner's real verdict - takes the run's outcome from
``--status`` / ``SHELL_UNIT_STATUS``, and emits:

  - a bounded markdown table (written to ``$GITHUB_STEP_SUMMARY`` when
    set, else stdout)
  - a single-line ``SHELL_UNIT_TESTS_SUMMARY: {...}`` JSON record with
    fixed keys only (job, status, assertions_total, assertions_passed,
    assertions_failed, overall_status)

Polarity rules this record inherits from the family convention (what
was not measured must never read as a clean result):

  - ``status`` is the caller-supplied step outcome and nothing else; the
    unset or off-vocabulary value is the literal ``unknown``, never
    ``pass`` (re-validated through ``step_summary_io.validate_status_choices``
    so a typo'd env value cannot flow a silent pass into the record).
  - each count leg comes from the suite's own verdict line and nothing
    else; an output that carries no verdict line (or an unreadable file)
    maps the leg to the literal ``unknown``, never ``0`` - a missing
    measurement must not read as a clean zero-count run. The JSON record
    carries the counts as integers when measured and the string
    ``"unknown"`` when not.
  - the record is emitted BEFORE the exit status carries the verdict (the
    ``patrol-summary`` emit-before-exit contract): a red or unmeasured
    run still leaves the grep-able line behind.

No exporter, metrics backend, or external data flow is added: stdout /
``$GITHUB_STEP_SUMMARY`` only.

Usage:
    python3 scripts/shell_unit_summary.py --status pass < suite-output.log
    python3 scripts/shell_unit_summary.py --status fail --suite-log suite-output.log
    cat suite-output.log | python3 scripts/shell_unit_summary.py --status unknown

Exit status: 0 only on a recorded "pass"; a "fail" verdict and the
unset/unknown fallback both leave exit 1 (the runner calling this script
in its tail supplies the suite's real outcome, so the unknown arm is the
drift guard, never a live path).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys

# Make the sibling summary module importable when run as a plain script
# (the family's scripts/ directory self-path insertion).
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# The shared writer/escaper/env-default guards the summary-script family
# shares (scripts/step_summary_io.py) - imported once here, with no
# private copy (the render-smoke drift suite's regression case).
from step_summary_io import (  # noqa: E402
    md_escape,
    validate_choices_default,
    validate_status_choices,
    write_step_summary,
)

# The single-line record's stdout prefix (the runbook's grep command keys
# on it; the drift suite pins its literal).
SUMMARY_PREFIX = "SHELL_UNIT_TESTS_SUMMARY:"

# The job leg this record describes. A closed vocabulary naming which
# suite the record describes (the family's --job shape) without admitting
# arms no runner carries. The legs are one record per suite: each runner's
# tail invokes this script once with its own captured output, so a job's
# counts describe that suite alone and the record never aggregates across
# runners (aggregation would need a second writer that can disagree with
# the runners' own verdicts).
JOB_CHOICES = (
    "apply-branch-protection",
    "startup-failure-patrol",
    "card-test-coverage",
)

JOB_LABELS = {
    "apply-branch-protection": "Apply Branch Protection Shell Unit Tests",
    "startup-failure-patrol": "Startup Failure Patrol Shell Unit Tests",
    "card-test-coverage": "Card Test Coverage Shell Unit Tests",
}

# The two verdict-line shapes the repository's shell runners print at the
# end of every run:
#   PASS: 714   FAIL: 0                      (patrol, card-coverage)
#   Results: 5 passed, 0 failed             (branch-protection)
# Both are anchored on their literal label so a test NAME containing
# "PASS" or "Results" can never pose as the verdict line, and the PASS
# shape binds its two runs of spaces exactly (the runner's literal
# formatting) so a progress line cannot match the grammar.
PASS_LINE_RE = re.compile(r"^PASS:\s*(\d+)\s+FAIL:\s*(\d+)\s*$")
RESULTS_LINE_RE = re.compile(r"^Results:\s*(\d+)\s+passed,\s*(\d+)\s+failed\s*$")

# The longest decimal string the parser will convert with int(). CPython's
# default integer-string-conversion limit is 4300 digits (int() accepts
# exactly that many and refuses 4301), so a decimal run longer than this
# bound would raise ValueError from int() (crash-before-emit, the
# #1455/#1456 review's residual class on the sibling scripts). No real
# suite count can approach the bound (the whole battery is hundreds of
# assertions), so an over-long digit run is a corrupt or adversarial log
# whose leg must read unknown, never a crash and never a fabricated
# integer.
MAX_COUNT_DIGITS = 4300


def _convert_count(digits: str) -> int | str:
    """Convert one captured digit run, or refuse it honestly.

    Two guards: ``isdecimal`` (whose grammar is exactly int()'s decimal
    digits, so a Unicode lookalike int() refuses never reaches the
    conversion) and the length bound (CPython's own 4300-digit
    conversion limit). Either refusal maps the leg to ``unknown`` - the
    honest-unmeasured verdict - rather than crashing before the record
    is emitted.
    """
    if digits.isdecimal() and len(digits) <= MAX_COUNT_DIGITS:
        return int(digits)
    return "unknown"


def parse_suite_counts(log_text: str) -> dict[str, int | str]:
    """Read the runner's own verdict line out of the suite's captured output.

    The parser reads only the two anchored verdict-line grammars the
    runners print after their last assertion and never re-runs the suite,
    so the counts cannot disagree with the runner's real output. A leg
    whose line is absent (or whose count the parser cannot honestly
    convert) maps to the literal ``unknown``, never ``0``: a missing
    measurement must not read as a measured clean zero. The last matching
    verdict line wins (a runner that prints its totals twice keeps the
    final, authoritative one - the duplicate-summary-block-last-wins arm
    the node sibling pins).
    """
    counts: dict[str, int | str] = {
        "assertions_passed": "unknown",
        "assertions_failed": "unknown",
    }
    for line in log_text.splitlines():
        stripped = line.strip()
        match = PASS_LINE_RE.match(stripped)
        if match is not None:
            counts["assertions_passed"] = _convert_count(match.group(1))
            counts["assertions_failed"] = _convert_count(match.group(2))
            continue
        match = RESULTS_LINE_RE.match(stripped)
        if match is not None:
            counts["assertions_passed"] = _convert_count(match.group(1))
            counts["assertions_failed"] = _convert_count(match.group(2))
    total: int | str
    if isinstance(counts["assertions_passed"], int) and isinstance(
        counts["assertions_failed"], int
    ):
        total = counts["assertions_passed"] + counts["assertions_failed"]
    else:
        # The total leg is derived, never fabricated: an unmeasured half
        # leaves the total unknown too (a measured half alone cannot
        # honestly stand in for the whole suite's assertion count).
        total = "unknown"
    counts["assertions_total"] = total
    return counts


def build_summary_record(
    job: str, status: str, counts: dict[str, int | str]
) -> dict[str, object]:
    """Return the bounded, fixed-shape summary record for one shell suite."""
    return {
        "job": job,
        "status": status,
        "assertions_total": counts["assertions_total"],
        "assertions_passed": counts["assertions_passed"],
        "assertions_failed": counts["assertions_failed"],
        "overall_status": status,
    }


def format_step_summary_markdown(record: dict[str, object]) -> str:
    """Render the suite's record as its Summary-tab table.

    Each string leg is escaped with ``md_escape`` before it enters a
    table cell (the #1178 render-boundary rule), so a hostile or
    caller-built record cannot break out of the table even though
    ``--job``'s and ``--status``'s choices bound those legs today; the
    label lookup falls back to the raw job string, so an unknown job
    still renders rather than crashing.
    """
    job = str(record["job"])
    label = JOB_LABELS.get(job, job)
    esc = lambda value: md_escape(str(value))  # noqa: E731
    rows = [
        ("Job", esc(job)),
        ("Status", esc(record["status"])),
        ("Assertions total", esc(record["assertions_total"])),
        ("Assertions passed", esc(record["assertions_passed"])),
        ("Assertions failed", esc(record["assertions_failed"])),
        ("Overall status", esc(record["overall_status"])),
    ]
    cells = [f"| {field} | {value} |" for field, value in rows]
    lines = [f"### {md_escape(label)} Summary", "", "| Field | Value |", "|---|---|", *cells, ""]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    # The runner tail calls this with the suite's real outcome and its own
    # captured verdict line; by-hand callers get the unknown-status drift
    # guard documented in the module docstring.
    argv = sys.argv[1:] if argv is None else argv
    parser = argparse.ArgumentParser(
        description="Emit the SHELL_UNIT_TESTS_SUMMARY record for one shell suite run."
    )
    parser.add_argument(
        "--status",
        dest="status",
        default=os.environ.get("SHELL_UNIT_STATUS", "unknown"),
        choices=["pass", "fail", "unknown"],
        help="the suite run's outcome",
    )
    parser.add_argument(
        "--job",
        dest="job",
        default=os.environ.get("JOB", "startup-failure-patrol"),
        choices=sorted(JOB_CHOICES),
        help="which shell suite the record describes",
    )
    parser.add_argument(
        "--suite-log",
        dest="suite_log",
        default=None,
        help="file holding the suite's captured output (default: stdin)",
    )
    args = parser.parse_args(argv)

    # argparse applies choices only to CLI-supplied values; a default sourced
    # from an environment variable bypasses the check entirely, so the env
    # value is re-validated here (the step_summary_io guard that keeps a
    # typo'd SHELL_UNIT_STATUS from silently flowing into the record as
    # "pass").
    validate_status_choices(parser, "--status", args.status, "SHELL_UNIT_STATUS")
    # The job leg carries the same env-default shape (issue #1407's class):
    # without this guard a JOB typo flows into the record's job leg as a
    # silent string, so the refusal is argparse's clean code-2 exit.
    validate_choices_default(parser, "--job", args.job, "JOB", sorted(JOB_CHOICES))

    if args.suite_log is None:
        log_text = sys.stdin.read()
    else:
        try:
            with open(args.suite_log, encoding="utf-8") as fh:
                log_text = fh.read()
        except (OSError, UnicodeDecodeError):
            # An unreadable log leaves every count unknown - the
            # honest-unreadable fallback, never a clean zero - and the
            # status leg still carries the caller-supplied outcome, so an
            # unreadable read can never pair with a pass to fake a clean
            # measured run. UnicodeDecodeError rides the same fallback:
            # the runner tail pipes the suite's combined stdout+stderr
            # into the log, so a test emitting binary output to stderr
            # (or a killed run leaving a partial multibyte sequence)
            # produces a file that is present but not valid UTF-8, and
            # the record must still be emitted rather than crashing
            # before the grep-able line (emit-before-exit).
            log_text = ""

    counts = parse_suite_counts(log_text)
    record = build_summary_record(args.job, args.status, counts)

    # Emit-before-exit: the grep-able record line prints first, then the
    # Summary-tab table, and only then does the verdict reach the exit
    # status (a red or unmeasured suite still leaves the line).
    print(f"{SUMMARY_PREFIX} {json.dumps(record, sort_keys=True)}")
    write_step_summary(format_step_summary_markdown(record))

    return 0 if args.status == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
