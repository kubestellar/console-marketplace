#!/usr/bin/env python3
"""Honest-passing CI-observability summary for the vitest arm of the unit-test workflow.

``ts-unit-tests.yml``'s "TypeScript unit test observability summary" step
has emitted a zero-count ``TS_UNIT_TESTS_SUMMARY`` record on EVERY run
since the record landed (commit ``cd698b0``, PR #753, 2026-09-17) - the
count legs read the literal zero pair while ``overall_status`` reads
``pass`` - including green main runs
whose vitest output prints ``Test Files  81 passed (81)`` /
``Tests  708 passed (708)`` (verified live 2026-12-18 on runs 50295299520,
50278961148, 50278202888; and on the 2026-10-06 run 37405896806, whose
616 passing tests read the same zero pair). The step's parse greps are
line-anchored (``grep -E '^ *Test Files'`` / ``^ *Tests``) but vitest
writes ANSI-colored summary lines into the tee'd
``/tmp/vitest-output.log`` (each line begins ``ESC[2m``), so the anchor
never matches, ``TESTS_LINE`` stays empty, and the counts default to the
``|| echo 0`` fallback on every run - a clean zero-count shape standing
in for a 708-test green run, the exact absent-measurement polarity every
other ``*_SUMMARY`` record in this repo encodes against (a missing
measurement must read ``unknown``, never ``0``). The Step Summary table
carries the same damage (``Test files: N/A``), and a red vitest run would
read ``tests_failed: 0`` while failing.

This module is the script half of the fix (the family shape
``node_unit_summary.py`` established for the same workflow's node arm):
it reads the vitest step's own captured log - never re-running the suite,
so the record can never disagree with the step's real output - strips the
ANSI color codes the runner emits, then parses the same two bounded
summary lines the workflow's greps target (``Test Files`` / ``Tests``),
and emits:

  - a bounded markdown table (written to ``$GITHUB_STEP_SUMMARY`` when
    set, else stdout)
  - a single-line ``TS_UNIT_TESTS_SUMMARY: {...}`` JSON record with fixed
    keys only (job, status, tests_total, tests_passed, tests_failed,
    overall_status)

Polarity rules the record carries (the convention every sibling record
already encodes - an absent measurement must never read as a clean
window):

  - ``status`` is the caller-supplied step outcome and nothing else; the
    unset or off-vocabulary value is the literal ``unknown``, never
    ``pass`` (re-validated through ``step_summary_io.validate_status_choices``
    so a typo'd env value cannot flow a silent pass into the record).
  - each count leg comes from the vitest log's own summary lines and
    nothing else; a log that carries no such line (or an unreadable
    file) maps the leg to the literal ``unknown``, never ``0`` - the
    exact defect this script exists to close, in its honest form. The
    JSON record carries the counts as integers when measured and the
    string ``"unknown"`` when not.
  - the ANSI strip is mechanical and total (every ``ESC[...m`` run),
    applied before the line-anchored match, so a colored and an
    uncolored log parse identically; a log whose summary line survives
    only with color intact still parses, and a log with no summary line
    still reads unknown.
  - the record is emitted BEFORE the exit status carries the verdict (the
    ``patrol-summary`` emit-before-exit contract): a red or unmeasured
    step still leaves the grep-able line behind.

No exporter, metrics backend, or external data flow is added: stdout /
``$GITHUB_STEP_SUMMARY`` only.

Usage:
    python3 scripts/ts_unit_summary.py --status pass < vitest-output.log
    python3 scripts/ts_unit_summary.py --status fail --vitest-log vitest-output.log
    cat vitest-output.log | python3 scripts/ts_unit_summary.py --status unknown

Exit status: 0 only when ``--status`` recorded "pass". A "fail" verdict
exits 1, and so does the unset or off-vocabulary fallback (the workflow
caller always supplies a real vitest outcome, so the unknown arm exists
as the drift guard, never as a live path).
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
# on it; the drift suite pins its literal). Same value the workflow's
# inline echo prints today, so a grepping reader sees one record shape
# before and after the workflow half lands.
SUMMARY_PREFIX = "TS_UNIT_TESTS_SUMMARY:"

# The job leg this record describes. A closed vocabulary of one so the
# record names which arm of the workflow produced it (the family's --job
# shape) without admitting arms no workflow carries.
JOB_CHOICES = ("vitest",)

JOB_LABELS = {
    "vitest": "TypeScript Unit Tests",
}

# ANSI escape runs: the CSI-sequence class (ESC [ ... final-byte). vitest
# colors its summary lines with SGR sequences (ESC[2m dim, ESC[1m bold,
# ESC[32m green, ESC[39m default, ...); one mechanical strip makes a
# colored and an uncolored log parse identically. The class is broader
# than SGR alone (any CSI sequence) because the parse only needs the
# bytes GONE before the line-anchored match, and a narrower pattern would
# re-break the parse the day vitest adopts a sequence it misses.
ANSI_ESCAPE_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")

# The two summary lines vitest prints at the end of every run, in their
# ANSI-stripped shape. One shared body grammar covers both labels and
# every verdict shape vitest prints:
#   ``Test Files  81 passed (81)``                    (green)
#   ``Test Files  3 failed | 78 passed (81)``         (mixed)
#   ``Tests  708 passed (708)``                       (green)
#   ``Tests  42 failed | 666 passed (708)``           (mixed)
# The pattern anchors at line start (optional leading spaces, then the
# literal label) so a test NAME containing "Tests" can never pose as the
# summary line, and the body admits only the two count tokens, the
# separator pipe, and the parenthesized total - no free text.
SUMMARY_LINE_RE = re.compile(
    r"^\s*(?P<label>Test Files|Tests)\s+"
    r"(?P<first_count>\d+)\s+(?P<first_word>passed|failed)"
    r"(?:\s*\|\s*(?P<second_count>\d+)\s+(?P<second_word>passed|failed))?"
    r"(?:\s+\((?P<total>\d+)\))?\s*$"
)

# The longest decimal string the parser will convert with int(). CPython's
# default integer-string-conversion limit is 4300 digits (int() accepts
# exactly that many and refuses 4301), so a decimal run longer than this
# bound would raise ValueError from int() (crash-before-emit, the
# #1455/#1456 review's residual class on the sibling script). No real
# vitest count can approach the bound (the whole suite is hundreds of
# tests), so an over-long digit run is a corrupt or adversarial log whose
# leg must read unknown, never a crash and never a fabricated integer.
MAX_COUNT_DIGITS = 4300


def strip_ansi(text: str) -> str:
    """Remove every ANSI CSI escape run from ``text``.

    Mechanical and total: the parse never needs the color bytes, only the
    line-anchored text behind them, and a partial strip would re-create
    the exact defect this script closes (an anchor that fails on whatever
    sequence the strip missed). Plain text passes through unchanged.
    """
    return ANSI_ESCAPE_RE.sub("", text)


def _convert_count(digits: str) -> int | str:
    """Convert a captured digit run, refusing the absurd instead of crashing.

    ``isdecimal`` guards the grammar (Unicode digit lookalikes int()
    refuses) and the length bound guards CPython's own conversion limit;
    either refusal maps the leg to ``unknown`` (the honest-unmeasured
    verdict), never a crash before the record is emitted.
    """
    if digits.isdecimal() and len(digits) <= MAX_COUNT_DIGITS:
        return int(digits)
    return "unknown"


def parse_vitest_counts(log_text: str) -> dict[str, int | str]:
    """Read the two bounded summary lines out of the vitest step's log.

    The parser reads only the lines vitest prints after the final test
    file - the exact ``Test Files`` / ``Tests`` summary pair - and never
    re-runs the suite, so the counts cannot disagree with the step's real
    output. ANSI escapes are stripped first (the defect mechanism: the
    workflow's own anchored grep fails on the colored line), then the
    line-anchored match runs. A leg whose line is absent (or whose count
    the parser cannot honestly convert) maps to the literal ``unknown``,
    never ``0``: a missing measurement must not read as a measured clean
    zero.
    """
    counts: dict[str, int | str] = {
        "files_total": "unknown",
        "files_passed": "unknown",
        "tests_total": "unknown",
        "tests_passed": "unknown",
        "tests_failed": "unknown",
    }
    for line in strip_ansi(log_text).splitlines():
        match = SUMMARY_LINE_RE.match(line)
        if match is None:
            continue
        # Each label's passed/failed legs, taken from whichever count
        # token carries the word; the mixed shape writes failed first
        # ("42 failed | 666 passed"), the green shape only passed.
        words = {
            match.group("first_word"): match.group("first_count"),
        }
        if match.group("second_word") is not None:
            words[match.group("second_word")] = match.group("second_count")
        if match.group("label") == "Test Files":
            if "passed" in words:
                counts["files_passed"] = _convert_count(words["passed"])
            if match.group("total") is not None:
                counts["files_total"] = _convert_count(match.group("total"))
        else:
            if "passed" in words:
                counts["tests_passed"] = _convert_count(words["passed"])
            if "failed" in words:
                counts["tests_failed"] = _convert_count(words["failed"])
            if match.group("total") is not None:
                counts["tests_total"] = _convert_count(match.group("total"))
    return counts


def build_summary_record(
    job: str, status: str, counts: dict[str, int | str]
) -> dict[str, object]:
    """Return the bounded, fixed-shape summary record for the vitest step."""
    return {
        "job": job,
        "status": status,
        "files_total": counts["files_total"],
        "files_passed": counts["files_passed"],
        "tests_total": counts["tests_total"],
        "tests_passed": counts["tests_passed"],
        "tests_failed": counts["tests_failed"],
        "overall_status": status,
    }


def format_step_summary_markdown(record: dict[str, object]) -> str:
    """Render the vitest record as the run's Summary-tab table.

    The #1178 render-boundary rule applies to every string leg: each value
    is escaped (``md_escape``) before it enters a table cell, so a hostile
    or caller-built record cannot break out of the table even though
    ``--job``'s and ``--status``'s choices bound those legs today. The
    label lookup falls back to the raw job string, so an unknown job still
    renders rather than crashing.
    """
    job = str(record["job"])
    label = JOB_LABELS.get(job, job)
    esc = lambda value: md_escape(str(value))  # noqa: E731
    lines = [
        f"### {md_escape(label)} Summary",
        "",
        "| Field | Value |",
        "|---|---|",
        f"| Job | {esc(job)} |",
        f"| Status | {esc(record['status'])} |",
        f"| Test files passed | {esc(record['files_passed'])} |",
        f"| Tests total | {esc(record['tests_total'])} |",
        f"| Tests passed | {esc(record['tests_passed'])} |",
        f"| Tests failed | {esc(record['tests_failed'])} |",
        f"| Overall status | {esc(record['overall_status'])} |",
        "",
    ]
    return "\n".join(lines)


def main(argv: list | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    parser = argparse.ArgumentParser(
        description="Emit the bounded TS_UNIT_TESTS_SUMMARY record for the vitest step."
    )
    parser.add_argument(
        "--status",
        dest="status",
        default=os.environ.get("TS_UNIT_STATUS", "unknown"),
        choices=["pass", "fail", "unknown"],
        help="the vitest step's outcome",
    )
    parser.add_argument(
        "--job",
        dest="job",
        default=os.environ.get("JOB", "vitest"),
        choices=sorted(JOB_CHOICES),
        help="which workflow arm the record describes (vitest)",
    )
    parser.add_argument(
        "--vitest-log",
        dest="vitest_log",
        default=None,
        help="file holding the vitest step's output (default: stdin)",
    )
    args = parser.parse_args(argv)

    # argparse applies choices only to CLI-supplied values; a default sourced
    # from an environment variable bypasses the check entirely, so the env
    # value is re-validated here (the step_summary_io guard that keeps a
    # typo'd TS_UNIT_STATUS from silently flowing into the record as
    # "pass").
    validate_status_choices(parser, "--status", args.status, "TS_UNIT_STATUS")
    # The job leg carries the same env-default shape (issue #1407's class):
    # without this guard a JOB typo flows into the record's job leg as a
    # silent string, so the refusal is argparse's clean code-2 exit.
    validate_choices_default(parser, "--job", args.job, "JOB", sorted(JOB_CHOICES))

    if args.vitest_log is None:
        log_text = sys.stdin.read()
    else:
        try:
            with open(args.vitest_log, encoding="utf-8", errors="strict") as fh:
                log_text = fh.read()
        except (OSError, UnicodeDecodeError):
            # An unreadable log leaves every count unknown - the
            # honest-unreadable fallback, never a clean zero - and the
            # status leg still carries the caller-supplied outcome, so an
            # unreadable read can never pair with a pass to fake a clean
            # measured run. UnicodeDecodeError rides the same fallback:
            # the wiring spec pipes the vitest step's combined
            # stdout+stderr into the log, so a worker emitting binary
            # output to stderr (or a killed step leaving a partial
            # multibyte sequence) produces a file that is present but not
            # valid UTF-8, and the record must still be emitted rather
            # than crashing before the grep-able line (emit-before-exit).
            log_text = ""

    counts = parse_vitest_counts(log_text)
    record = build_summary_record(args.job, args.status, counts)

    # Emit-before-exit: the grep-able record line prints first, then the
    # Summary-tab table, and only then does the verdict reach the exit
    # status (a red or unmeasured vitest run still leaves the line).
    print(f"{SUMMARY_PREFIX} {json.dumps(record, sort_keys=True)}")
    write_step_summary(format_step_summary_markdown(record))

    return 0 if args.status == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
