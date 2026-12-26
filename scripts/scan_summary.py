#!/usr/bin/env python3
"""Structured CI-observability summary for the security-scan and stale-triage workflows.

``codeql.yml`` ("CodeQL Analysis"), ``scorecard.yml`` ("OpenSSF Scorecard")
and ``stale.yml`` ("Stale Issues") serve SLO rows (SLOs 5, 6 and 10), and
every run of the three leaves a bounded, machine-readable record: the
``SCAN_SUMMARY:`` line in each workflow's summary-step log and the
``$GITHUB_STEP_SUMMARY`` table, both emitted by this script. The wiring
landed 2026-12-16 (commit ``c05d515``, the workflow half of issue
[#1391](https://github.com/kubestellar/console-marketplace/issues/1391)):
each of the three workflows carries an ``Emit CI-observability summary``
job that invokes this module with its own job's outcome, so the record can
never disagree with the run's real conclusion. Before that landing no run
of the three emitted any structured line (verified live 2026-12-16 on runs
49721711328 / 49721711626 / 49680483995: zero structured lines in each,
while the same grep on the patrol's 2026-12-15 run 49497507828 returns
five record lines); the gap was the last of the same class every other
SLO-served workflow had already closed (``FUZZ_SUMMARY:``,
``VALIDATE_JSON_SUMMARY:``, ``PYTHON_UNIT_TESTS_SUMMARY:`` /
``TS_UNIT_TESTS_SUMMARY:``, ``RENDER_SMOKE_SUMMARY:``,
``AUTO_QA_SUMMARY:``, ``REGISTRY_DRIFT_SUMMARY:`` and
``LINT_SUMMARY:``).

The shape is sharpest on the stale side: ``stale.yml`` delegates to
``kubestellar/infra``'s ``reusable-stale.yml``, whose ``actions/stale`` step
is ``continue-on-error: true``, so a failed stale sweep concludes with a
GREEN workflow run. The SLO 6 alert arm (``workflow-failure-issue.yml``)
fires only on ``conclusion == 'failure'``, so a red sweep is invisible
everywhere else: no alert (the run is green). This record, whose ``status``
leg carries the job outcome, is that failure's only grep-able observable -
the same shape the homebrew-tap sibling filed over and closed (its
``scripts/scan_summary.sh``, wired by
kubestellar/homebrew-tap#1060).

This module is the Python-family port of that sibling's script into this
repository's summary-script family (``step_summary_io`` as the shared
writer, the 100% coverage gate over ``scripts/**`` Python). It takes the
job's outcome from ``--status`` / ``JOB_STATUS`` (the same shape
``lint_summary.py`` uses for the lint step's outcome) and the job name from
``--job``, then emits:

  - a bounded markdown table (written to ``$GITHUB_STEP_SUMMARY`` when set,
    else stdout)
  - a single-line ``SCAN_SUMMARY: {...}`` JSON record with fixed keys only
    (job, status, language_count, overall_status) - the count is bounded by
    ``codeql.yml``'s own matrix list in this repository's tree, never by
    unbounded input.

Polarity rules the record carries (the convention every sibling record in
this repo already encodes - an absent measurement must never read as a
clean window):

  - ``status`` comes from the caller-supplied job outcome only; unknown or
    absent maps to the literal ``unknown``, never ``pass`` (validated
    through ``step_summary_io.validate_status_choices`` so a typo'd env
    value cannot flow a silent pass).
  - ``language_count`` is counted at run time from ``codeql.yml``'s own
    matrix (the sibling's #810 lesson: a pasted constant reports a stale
    count forever; a workflow edit that adds or drops a matrix language
    flows into the record with no paired script edit). The scorecard and
    stale arms have no count leg: their jobs call reusable workflows whose
    internals are not readable from the caller, and a constant that cannot
    be derived is the defect, not the record - those arms read a fixed
    ``0`` with the ``status`` leg carrying the outcome, never a
    clean-looking 0-and-pass pair.
  - the record is emitted BEFORE the exit status carries the verdict, so a
    failing or unmeasured step still leaves the grep-able line (the
    emit-before-exit contract ``patrol-summary`` holds).

No exporter, metrics backend, or external data flow is added: stdout /
``$GITHUB_STEP_SUMMARY`` only.

Usage:
    JOB_STATUS=success JOB_NAME=codeql python3 scripts/scan_summary.py
    python3 scripts/scan_summary.py --job stale --status fail
    python3 scripts/scan_summary.py --job codeql --status pass

Exit status: 0 only when the recorded status is "pass". "fail" and the
unset/unknown fallback both exit 1 (the workflow caller always passes a
real outcome, so the unknown arm is the drift guard, never a live path).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from step_summary_io import (  # noqa: E402
    md_escape,
    validate_choices_default,
    validate_status_choices,
    write_step_summary,
)

SUMMARY_PREFIX = "SCAN_SUMMARY:"

# The three jobs this record covers. The codeql arm derives its count leg
# from the workflow's own matrix; the other two arms have no derivable
# count (their jobs delegate to kubestellar/infra reusable workflows whose
# internals the caller cannot read), so their count is the fixed 0 with the
# status leg carrying the outcome - never a pasted non-zero constant.
JOB_SPECS: dict[str, bool] = {
    "codeql": True,   # language_count derived from codeql.yml's matrix
    "scorecard": False,
    "stale": False,
}

JOB_LABELS = {
    "codeql": "CodeQL Analysis",
    "scorecard": "OpenSSF Scorecard",
    "stale": "Stale Issues",
}

# The matrix line shape in codeql.yml:
#   `        language: [javascript-typescript, python, actions]`
# (the bracketed inline list; a future expansion to per-entry blocks stops
# matching and the count falls back to the honest 0 below, with the status
# leg still carrying the outcome).
MATRIX_LINE_RE = re.compile(
    r"^\s*language:\s*\[(?P<entries>[^\]]*)\]\s*$", re.MULTILINE
)


def count_matrix_languages(workflows_dir: Path) -> int:
    """Count ``codeql.yml``'s matrix language entries at run time.

    The count is derived from the tree, not pasted: a workflow edit that
    adds or drops a matrix language flows into the record with no paired
    script edit (the #810 lesson). An unreadable matrix (a rename, a
    reformat to per-entry blocks, a missing file or directory) maps to
    ``0`` - the honest-unreadable fallback, with the status leg carrying
    any failure, so a ``0``-and-``pass`` pair can never stand in for a
    missing scan.
    """
    codeql_yml = workflows_dir / "codeql.yml"
    if not codeql_yml.is_file():
        return 0
    match = MATRIX_LINE_RE.search(codeql_yml.read_text(encoding="utf-8"))
    if match is None:
        return 0
    entries = match.group("entries")
    if not entries.strip():
        return 0
    # Count entries as commas-plus-one over the comma/space-separated
    # list: "ruby, python, actions" -> 3. A single entry with no comma
    # counts 1; an empty bracket pair is excluded by the strip guard above.
    return len([entry for entry in entries.split(",") if entry.strip()])


def build_summary_record(job: str, status: str, language_count: int) -> dict[str, object]:
    """Return the bounded, fixed-shape summary record for one scan job."""
    return {
        "job": job,
        "status": status,
        "language_count": int(language_count),
        "overall_status": status,
    }


def format_step_summary_markdown(record: dict[str, object]) -> str:
    """Render the scan job's record as its Summary-tab table.

    Every string leg routes through ``md_escape`` (the #1178
    render-boundary rule) so a hostile job value cannot break out of the
    table even though ``--job``'s choices bound it today; the label lookup
    falls back to the raw job so a caller-built record still renders.
    """
    job = str(record["job"])
    label = JOB_LABELS.get(job, job)
    rows = [
        ("Job", md_escape(job)),
        ("Status", md_escape(str(record["status"]))),
        ("Matrix languages (codeql)", str(record["language_count"])),
        ("Overall status", md_escape(str(record["overall_status"]))),
    ]
    table = ["### " + md_escape(label) + " Summary", ""]
    table += ["| Field | Value |", "|---|---|"]
    table += [f"| {field} | {value} |" for field, value in rows]
    table.append("")
    return "\n".join(table)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="scan_summary.py",
        description="Emit the bounded SCAN_SUMMARY record for one scan or triage job.",
    )
    parser.add_argument(
        "--job",
        dest="job",
        default=os.environ.get("JOB_NAME", "unknown"),
        choices=sorted(JOB_SPECS),
        help="which job the record describes (codeql, scorecard or stale)",
    )
    parser.add_argument(
        "--status",
        dest="status",
        default=os.environ.get("JOB_STATUS", "unknown"),
        choices=["pass", "fail", "unknown"],
        help="the job's outcome",
    )
    parser.add_argument(
        "--repo-root",
        dest="repo_root",
        default=".",
        help="repository root to read codeql.yml's matrix from",
    )
    parser.add_argument(
        "--workflows-dir",
        dest="workflows_dir",
        default=os.environ.get("WORKFLOWS_DIR"),
        help="override the .github/workflows directory (tests only)",
    )
    args = parser.parse_args(argv)

    # argparse applies choices only to CLI-supplied values; a default sourced
    # from an environment variable bypasses the check entirely, so the env
    # value is re-validated here (the step_summary_io guard a typo'd
    # JOB_STATUS would otherwise silently flow into the record as "pass").
    validate_status_choices(parser, "--status", args.status, "JOB_STATUS")
    # The job leg carries the same env-default shape: without this guard a
    # JOB_NAME typo (or the documented "unknown" default, with no flag and
    # no env) reached the JOB_SPECS lookup below and crashed with a raw
    # KeyError instead of argparse's clean refusal (issue #1407).
    validate_choices_default(parser, "--job", args.job, "JOB_NAME", sorted(JOB_SPECS))

    workflows_dir = (
        Path(args.workflows_dir)
        if args.workflows_dir is not None
        else Path(args.repo_root) / ".github" / "workflows"
    )

    # The count leg is derived only for the arm whose workflow carries a
    # readable matrix; the arms that delegate to reusable workflows keep
    # the fixed 0 (their status leg carries the outcome).
    language_count = (
        count_matrix_languages(workflows_dir) if JOB_SPECS[args.job] else 0
    )
    record = build_summary_record(args.job, args.status, language_count)

    print(f"{SUMMARY_PREFIX} {json.dumps(record, sort_keys=True)}")
    write_step_summary(format_step_summary_markdown(record))

    return 0 if args.status == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
