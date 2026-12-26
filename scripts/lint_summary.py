#!/usr/bin/env python3
"""Structured CI-observability summary for the lint workflows.

``actionlint.yml`` ("Lint Workflows") and ``shellcheck.yml`` ("Shellcheck")
are the two repo-local, PR-gated lint workflows, and every run of the pair
leaves a bounded, machine-readable record: the ``LINT_SUMMARY:`` line in
the summary step's log and the ``$GITHUB_STEP_SUMMARY`` entry, both emitted
by this script. The wiring landed 2026-12-15 (commit ``16c5979``, the
workflow half of issue
[#1376](https://github.com/kubestellar/console-marketplace/issues/1376),
SLO 24): each workflow carries a ``Lint observability summary`` step
(``if: always()``, feeding ``steps.lint.outcome``) that invokes this module,
so the record can never disagree with the lint step's real conclusion, and
both workflows' ``paths:`` filters name this script and its
``step_summary_io.py`` import. Before that landing a green actionlint run's
only log content was the runner's docker-build noise around the
``rhysd/actionlint`` container invocation, and on a green shellcheck run the
``ludeeus/action-shellcheck`` internal steps printed version/option setup
while the scan printed nothing per-file, so a reader could not even tell
how many files the job looked at - the same class every other repo-local
check workflow had already closed (``MARKETPLACE_QUALITY_SUMMARY:``,
``FUZZ_SUMMARY:``, ``VALIDATE_JSON_SUMMARY:``, ``PYTHON_UNIT_TESTS_SUMMARY:``
/ ``TS_UNIT_TESTS_SUMMARY:``, ``RENDER_SMOKE_SUMMARY:``,
``AUTO_QA_SUMMARY:``, ``REGISTRY_DRIFT_SUMMARY:``, and
``CARD_TEST_COVERAGE_SUMMARY:``). The shape is worse on the shellcheck
side: its job is ``continue-on-error: true`` (the Phase 1 advisory ruling),
so a failed advisory scan concludes with a green workflow run and the
record is the failure's only grep-able observable.

This module is the port of the homebrew-tap sibling's landed
``scripts/actionlint_summary.sh`` (its ``JOB_NAME``/``JOB_STATUS``/
``file_count`` contract) into this repository's Python summary-script family
(``step_summary_io`` as the shared writer, the 100% coverage gate over
``scripts/**`` Python). It takes the lint step's outcome from
``--status`` / ``JOB_STATUS`` (the same shape ``fuzz_summary.py`` uses for
``--fuzzer-status`` and ``render_smoke_summary.py`` for ``--test-status``)
and counts the input universe for the named job from the same directory the
job scans, then emits:

  - a bounded markdown table (written to ``$GITHUB_STEP_SUMMARY`` when set,
    else stdout)
  - a single-line ``LINT_SUMMARY: {...}`` JSON record with fixed keys only
    (job, status, file_count, overall_status) - the count is bounded by the
    workflow-file or shell-script list in this repository's own tree, never
    by unbounded input.

Polarity rules the record carries (the convention every sibling record in
this repo already encodes - an absent measurement must never read as a clean
window):

  - ``status`` comes from the caller-supplied step outcome only; unknown or
    absent maps to the literal ``unknown``, never ``pass`` (validated through
    ``step_summary_io.validate_status_choices`` so a typo'd env value cannot
    flow a silent pass).
  - ``file_count`` is counted at run time from the same tree the job
    scans (``.github/workflows/*.yml`` for actionlint, ``scripts/**/*.sh``
    recursively for shellcheck - the ludeeus/action-shellcheck scan walks
    nested directories, so the #1382 patrol split's
    ``scripts/patrol-modes/`` and ``scripts/patrol-suite/`` files count;
    issue #1389 records the flat-glob undercount that preceded this),
    never a pasted constant - a missing directory maps to ``0``
    with the ``status`` leg carrying the failure, never a clean
    ``0``-and-``pass`` pair (the tap's #810 ``file_count:0`` class).
  - the record is emitted BEFORE the exit status carries the verdict, so a
    failing or unmeasured step still leaves the grep-able line (the
    emit-before-exit contract ``patrol-summary`` holds).

No exporter, metrics backend, or external data flow is added: stdout /
``$GITHUB_STEP_SUMMARY`` only.

Usage:
    python3 scripts/lint_summary.py --job actionlint --status pass
    python3 scripts/lint_summary.py --job shellcheck --status fail

Exit status: 0 if status is "pass", 1 otherwise (including "unknown" - an
unmeasured leg must not read as a green step in the exit contract either;
the workflow caller always passes a real outcome, so the arm is the drift
guard).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from step_summary_io import (  # noqa: E402
    md_escape,
    validate_choices_default,
    validate_status_choices,
    write_step_summary,
)

SUMMARY_PREFIX = "LINT_SUMMARY:"

# The two lint jobs this record covers. Each entry names the directory the
# job scans and the glob the job's own tool walks. The shellcheck pattern
# must stay RECURSIVE (**/*.sh): the ludeeus/action-shellcheck scan runs
# `find "${INPUT_SCANDIR}" ... -name '*.sh'` over ./scripts, which walks
# nested directories, so the count must include scripts/patrol-modes/ and
# scripts/patrol-suite/ (the #1382 split). A flat *.sh glob here reported 6
# while the job scanned 35 - the #1389 undercount; the drift suite pins
# the recursion.
JOB_SPECS: dict[str, tuple[str, str]] = {
    "actionlint": (".github/workflows", "*.yml"),
    "shellcheck": ("scripts", "**/*.sh"),
}

JOB_LABELS = {
    "actionlint": "Lint Workflows",
    "shellcheck": "Shellcheck",
}


def count_job_files(job: str, repo_root: Path) -> int:
    """Count the input universe the named lint job scans.

    The count is derived from the tree at run time, not pasted: a directory
    that does not exist maps to ``0`` (the status leg carries any failure,
    so a ``0``-and-``pass`` pair can never stand in for a missing scan).
    The glob is the job's own walk shape - recursive for shellcheck
    (``**/*.sh``: the action's ``find`` descends into subdirectories, so
    nested files like ``scripts/patrol-modes/*.sh`` must count, issue
    #1389) and flat for actionlint (the workflows directory has no
    subdirectories).
    """
    directory, pattern = JOB_SPECS[job]
    return len(list((repo_root / directory).glob(pattern)))


def build_summary_record(job: str, status: str, file_count: int) -> dict[str, object]:
    """Return the bounded, fixed-shape summary record for one lint job."""
    return {
        "job": job,
        "status": status,
        "file_count": int(file_count),
        "overall_status": status,
    }


def format_step_summary_markdown(record: dict[str, object]) -> str:
    """Render ``record`` as the Markdown table written to $GITHUB_STEP_SUMMARY.

    Every string leg routes through ``md_escape`` (the #1178 render-boundary
    rule): the job and status legs are fixed enums today, but the writer must
    not let a future key break out of the table. The job's display label is
    looked up defensively (``JOB_LABELS.get`` with the raw job as fallback)
    so a caller-built record with an unknown job still renders rather than
    raising - the record line itself already carries the bounded enum, and
    the table is the human view of it.
    """
    job = str(record["job"])
    label = JOB_LABELS.get(job, job)
    lines = [
        f"### {md_escape(label)} Summary",
        "",
        "| Field | Value |",
        "|---|---|",
        f"| Job | {md_escape(job)} |",
        f"| Status | {md_escape(str(record['status']))} |",
        f"| Files linted | {record['file_count']} |",
        f"| Overall status | {md_escape(str(record['overall_status']))} |",
        "",
    ]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    parser = argparse.ArgumentParser(
        description="Emit the bounded LINT_SUMMARY record for one lint job."
    )
    parser.add_argument(
        "--job",
        dest="job",
        default=os.environ.get("JOB", "unknown"),
        choices=sorted(JOB_SPECS),
        help="which lint job the record describes (actionlint or shellcheck)",
    )
    parser.add_argument(
        "--status",
        dest="status",
        default=os.environ.get("JOB_STATUS", "unknown"),
        choices=["pass", "fail", "unknown"],
        help="the lint step's outcome",
    )
    parser.add_argument(
        "--repo-root",
        dest="repo_root",
        default=".",
        help="repository root to count the job's input universe from",
    )
    parser.add_argument(
        "--workflows-dir",
        dest="workflows_dir",
        default=os.environ.get("WORKFLOWS_DIR"),
        help="override the .github/workflows directory (tests only)",
    )
    parser.add_argument(
        "--scripts-dir",
        dest="scripts_dir",
        default=os.environ.get("SCRIPTS_DIR"),
        help="override the scripts directory (tests only)",
    )
    args = parser.parse_args(argv)

    # argparse applies choices only to CLI-supplied values; a default sourced
    # from an environment variable bypasses the check entirely, so the env
    # value is re-validated here (the step_summary_io guard a typo'd
    # JOB_STATUS would otherwise silently flow into the record as "pass").
    validate_status_choices(parser, "--status", args.status, "JOB_STATUS")
    # The job leg carries the same env-default shape: without this guard a
    # JOB typo (or the documented "unknown" default, with no flag and no
    # env) reached count_job_files' JOB_SPECS lookup and crashed with a
    # raw KeyError instead of argparse's clean refusal (issue #1407).
    validate_choices_default(parser, "--job", args.job, "JOB", sorted(JOB_SPECS))

    repo_root = Path(args.repo_root)
    if args.workflows_dir is not None:
        JOB_SPECS["actionlint"] = (args.workflows_dir, JOB_SPECS["actionlint"][1])
    if args.scripts_dir is not None:
        JOB_SPECS["shellcheck"] = (args.scripts_dir, JOB_SPECS["shellcheck"][1])

    file_count = count_job_files(args.job, repo_root)
    record = build_summary_record(args.job, args.status, file_count)

    print(f"{SUMMARY_PREFIX} {json.dumps(record, sort_keys=True)}")
    write_step_summary(format_step_summary_markdown(record))

    return 0 if args.status == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
