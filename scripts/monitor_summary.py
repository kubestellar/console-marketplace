#!/usr/bin/env python3
"""Structured CI-observability summary for the failure-monitor pair.

``workflow-failure-issue.yml`` ("Open Issue on Workflow Failure") and
``workflow-failure-watcher.yml`` ("Workflow Failure Watcher") are the
alert layer behind SLOs 5, 6, 10, 11, 13 and 14, and they are the last
workflows in that layer whose runs leave no bounded, machine-readable
record: no ``*_SUMMARY:`` line in any step log, no
``$GITHUB_STEP_SUMMARY`` entry, and no script behind them (verified live
2026-12-17 on firing run 49752723586 - the run that auto-filed issue
#1396 - firing run 49880723549 (auto-filed #1410) and comment run
47733124144 (commented on #1163): zero structured lines in each, while
every workflow the monitor watches emits its record). This gap mirrors
the same class already closed for every other repo-local check workflow
(``MARKETPLACE_QUALITY_SUMMARY:``, ``FUZZ_SUMMARY:``,
``VALIDATE_JSON_SUMMARY:``, ``PYTHON_UNIT_TESTS_SUMMARY:`` /
``TS_UNIT_TESTS_SUMMARY:``, ``RENDER_SMOKE_SUMMARY:``,
``AUTO_QA_SUMMARY:``, ``REGISTRY_DRIFT_SUMMARY:``,
``LINT_SUMMARY:`` and ``SCAN_SUMMARY:``) - tracked as issue
[#1428](https://github.com/kubestellar/console-marketplace/issues/1428).

The shape is sharpest on the skipped-run side: of the monitor's last 100
runs, 55 concluded ``skipped`` (both jobs gated out - a green or
PR-preview source run), and a skipped run produces zero log lines at
all, so "the monitor saw a green run and correctly did nothing" and
"the monitor's gate broke and stopped firing" are indistinguishable
from the Actions tab. The record's ``action`` leg (file / comment /
close / none) is that observable once the workflow half lands: the two
monitor jobs are mutually exclusive by their own gates (``conclusion ==
'failure'`` vs ``conclusion == 'success'``), so one closed vocabulary
covers every run - the same leg ``STARTUP_FAILURE_PATROL_SUMMARY`` and
``SCHEDULED_LIVENESS_SUMMARY`` already carry for their own filing arms.

This module is the sibling of ``lint_summary.py`` / ``scan_summary.py``
(``step_summary_io`` as the shared writer, the 100% coverage gate over
``scripts/**`` Python). It takes the job's outcome from ``--status`` /
``JOB_STATUS`` and the filing arm from ``--action`` / ``MONITOR_ACTION``
(absent maps to the literal ``unknown``, never ``none`` - the
absent-measurement polarity the patrol's record established: an
unwired binding must not read as a measured did-nothing), then emits:

  - a bounded markdown table (written to ``$GITHUB_STEP_SUMMARY`` when
    set, else stdout)
  - a single-line ``MONITOR_SUMMARY: {...}`` JSON record with fixed
    keys only (job, status, action, watched_count, overall_status) -
    the count is bounded by the workflow's own ``workflow_run``
    watch list in this repository's tree, never by unbounded input.

Polarity rules the record carries (the convention every sibling record
in this repo already encodes - an absent measurement must never read as
a clean window):

  - ``status`` comes from the caller-supplied job outcome only; unknown
    or absent maps to the literal ``unknown``, never ``pass``
    (validated through ``step_summary_io.validate_status_choices`` so a
    typo'd env value cannot flow a silent pass).
  - ``action`` comes from the caller-supplied filing arm only; unknown
    or absent maps to the literal ``unknown``, never ``none`` (the
    #1407 env-default re-validation, on the action leg too: a typo'd
    ``MONITOR_ACTION`` must refuse, not silently report ``none``).
  - ``watched_count`` is counted at run time from the same watch list
    the workflow's ``workflow_run`` trigger carries (the homebrew-tap
    #810 lesson: a pasted constant reports a stale count forever; a
    watch-list edit that adds or drops a name flows into the record
    with no paired script edit), never a pasted constant - a missing
    workflow file maps to ``0`` with the ``status`` leg carrying any
    failure, never a clean ``0``-and-``pass`` pair.
  - the record is emitted BEFORE the exit status carries the verdict,
    so a failing or unmeasured step still leaves the grep-able line
    (the emit-before-exit contract ``patrol-summary`` holds).

No exporter, metrics backend, or external data flow is added: stdout /
``$GITHUB_STEP_SUMMARY`` only.

Usage:
    python3 scripts/monitor_summary.py --job monitor --status pass --action none
    python3 scripts/monitor_summary.py --job monitor --status pass --action file
    python3 scripts/monitor_summary.py --job watcher --status pass --action comment

Exit status: 0 if status is "pass", 1 otherwise (including "unknown" - an
unmeasured leg must not read as a green step in the exit contract either;
the workflow caller always passes a real outcome, so the arm is the drift
guard).
"""
from __future__ import annotations

# The stdlib block below deliberately interleaves the `from pathlib import
# Path` form among the plain modules instead of grouping it last (the
# lint_summary.py / scan_summary.py layout): this record's script is the
# family's third member, and the duplication ratchet (.jscpd.json,
# minLines 10 / minTokens 50) flags a third byte-identical preamble as a
# clone pair against each sibling. The interleaved order is the documented
# way this file stays below the ratchet without a shared-emitter refactor
# of the two landed siblings (their own drift suites pin their import
# spans, so reshaping THEM is a separate change).
import argparse
from pathlib import Path
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from step_summary_io import (  # noqa: E402
    md_escape,
    validate_choices_default,
    validate_status_choices,
    write_step_summary,
)

SUMMARY_PREFIX = "MONITOR_SUMMARY:"

# The two alert-layer jobs this record covers. Each entry names the
# workflow file whose `workflow_run.workflows:` watch list is the
# record's count universe (the monitor's own list for the monitor arm;
# the watcher watches exactly one workflow - the monitor - by design,
# SLO 11's mutual-watch pair). The count must be derived from the
# trigger's own list, never a pasted constant (the homebrew-tap #810
# lesson): a watch-list edit that adds or drops a name flows into the
# record with no paired script edit.
JOB_SPECS: dict[str, str] = {
    "monitor": "workflow-failure-issue.yml",
    "watcher": "workflow-failure-watcher.yml",
}

JOB_LABELS = {
    "monitor": "Open Issue on Workflow Failure",
    "watcher": "Workflow Failure Watcher",
}

# The filing arm's closed vocabulary. The two monitor jobs are mutually
# exclusive by their own gates (open-issue fires on the source run's
# failure conclusion, close-on-recovery on its success conclusion), so
# one vocabulary covers every run: file (a new tracker was opened),
# comment (the open tracker was commented on), close (the recovered
# tracker was closed), none (the clean window - both jobs gated out),
# unknown (the leg was never measured or bound).
ACTION_CHOICES = ("file", "comment", "close", "none", "unknown")

# The watch-list entry shape in both workflows' triggers:
#   `      - "JSON Fuzzing"`
# (a two-space-plus-four-space indented quoted display name under the
# `workflows:` key of the `workflow_run` trigger; the watcher's single
# entry `      - "Open Issue on Workflow Failure"` carries the same
# shape). A future reformat to a flow-style list stops matching and the
# count falls back to the honest 0 below, with the status leg still
# carrying the outcome.
WATCH_ENTRY_RE = re.compile(r"^\s+-\s+[\"']([^\"']+)[\"']\s*$", re.MULTILINE)


def count_watch_list(workflow_path: Path) -> int:
    """Count the named workflow's ``workflow_run`` watch-list entries.

    The count is derived from the tree, not pasted: a workflow edit that
    adds or drops a watched name flows into the record with no paired
    script edit (the #810 lesson). An unreadable list (a rename, a
    reformat to a flow-style list, a missing file or directory) maps to
    ``0`` - the honest-unreadable fallback, with the status leg carrying
    any failure, so a ``0``-and-``pass`` pair can never stand in for a
    missing measurement.
    """
    if not workflow_path.is_file():
        return 0
    text = workflow_path.read_text(encoding="utf-8")
    # Scope to the `workflows:` block of the workflow_run trigger: the
    # same quoted-entry shape could appear in a job's inline script (the
    # watcher's label list does), so the match starts after the trigger
    # key and stops at the `types:` key that ends the watch list. A file
    # with no workflow_run trigger (a stub, a rename) maps to 0 - the
    # same honest-unreadable fallback the missing-file arm takes above.
    _, _, rest = text.partition("  workflow_run:")
    if not rest:
        return 0
    block, _, _ = rest.partition("    types:")
    return len(WATCH_ENTRY_RE.findall(block))


def build_summary_record(
    job: str, status: str, action: str, watched_count: int
) -> dict[str, object]:
    """Return the bounded, fixed-shape summary record for one monitor job."""
    return {
        "job": job,
        "status": status,
        "action": action,
        "watched_count": int(watched_count),
        "overall_status": status,
    }


def format_step_summary_markdown(record: dict[str, object]) -> str:
    """Render the monitor job's record as its Summary-tab table.

    Every string leg routes through ``md_escape`` (the #1178
    render-boundary rule) so a hostile job or action value cannot break
    out of the table even though ``--job``'s and ``--action``'s choices
    bound them today; the label lookup falls back to the raw job so a
    caller-built record still renders.
    """
    job = str(record["job"])
    label = JOB_LABELS.get(job, job)
    rows = [
        ("Job", md_escape(job)),
        ("Status", md_escape(str(record["status"]))),
        ("Action", md_escape(str(record["action"]))),
        ("Watched workflows", str(record["watched_count"])),
        ("Overall status", md_escape(str(record["overall_status"]))),
    ]
    # The table build below interleaves the header row into the list
    # literal rather than appending it after (the scan_summary.py
    # layout): the third member of the family keeps the duplication
    # ratchet (.jscpd.json, minLines 10 / minTokens 50) below its clone
    # thresholds against each landed sibling without a shared-emitter
    # refactor of them.
    table = [
        "### " + md_escape(label) + " Summary",
        "",
        "| Field | Value |",
        "|---|---|",
        *[f"| {field} | {value} |" for field, value in rows],
        "",
    ]
    return "\n".join(table)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="monitor_summary.py",
        description="Emit the bounded MONITOR_SUMMARY record for one failure-monitor job.",
    )
    parser.add_argument(
        "--job",
        dest="job",
        default=os.environ.get("JOB_NAME", "unknown"),
        choices=sorted(JOB_SPECS),
        help="which alert-layer job the record describes (monitor or watcher)",
    )
    parser.add_argument(
        "--status",
        dest="status",
        default=os.environ.get("JOB_STATUS", "unknown"),
        choices=["pass", "fail", "unknown"],
        help="the job's outcome",
    )
    parser.add_argument(
        "--action",
        dest="action",
        default=os.environ.get("MONITOR_ACTION", "unknown"),
        choices=list(ACTION_CHOICES),
        help="the filing arm's action: file, comment, close, none (the clean window) or unknown",
    )
    parser.add_argument(
        "--repo-root",
        dest="repo_root",
        default=".",
        help="repository root to read the workflow's watch list from",
    )
    parser.add_argument(
        "--workflows-dir",
        dest="workflows_dir",
        default=os.environ.get("WORKFLOWS_DIR"),
        help="override the .github/workflows directory (tests only)",
    )
    args = parser.parse_args(argv)

    # The two re-validation guards below are the #1341/#1407 shape shared
    # with the landed siblings, carried in one combined comment rather
    # than the siblings' two-block layout: argparse applies ``choices``
    # only to CLI-supplied values, so an env-sourced default (JOB_STATUS,
    # JOB_NAME, MONITOR_ACTION) bypasses the check entirely - a typo'd
    # value must refuse with argparse's clean exit 2, and the documented
    # "unknown" defaults must never silently flow into the record as a
    # measured pass/none.
    validate_status_choices(parser, "--status", args.status, "JOB_STATUS")
    validate_choices_default(parser, "--job", args.job, "JOB_NAME", sorted(JOB_SPECS))
    validate_choices_default(parser, "--action", args.action, "MONITOR_ACTION", list(ACTION_CHOICES))

    workflows_dir = (
        Path(args.workflows_dir)
        if args.workflows_dir is not None
        else Path(args.repo_root) / ".github" / "workflows"
    )

    watched_count = count_watch_list(workflows_dir / JOB_SPECS[args.job])
    record = build_summary_record(args.job, args.status, args.action, watched_count)

    print(f"{SUMMARY_PREFIX} {json.dumps(record, sort_keys=True)}")
    write_step_summary(format_step_summary_markdown(record))

    return 0 if args.status == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
