#!/usr/bin/env python3
"""Structured CI-observability summary for the failure-monitor pair.

``workflow-failure-issue.yml`` ("Open Issue on Workflow Failure") and
``workflow-failure-watcher.yml`` ("Workflow Failure Watcher") are the alert
layer behind SLOs 5, 6, 10, 11, 13 and 14 - and every run of the pair
leaves a bounded, machine-readable record: the ``MONITOR_SUMMARY:`` line in
the summary step's log and the ``$GITHUB_STEP_SUMMARY`` entry, both emitted
by this script. The wiring landed 2026-12-18 and was repaired by commit
``7cae116`` (2026-12-19, the issue #1465 wiring loop's postmortem): both
workflows carry an ``if: always()`` summary step that invokes this module
with its own job outcome and filing action, so the record can never
disagree with what the pair actually did. Before that landing no run of the
pair emitted any structured line (verified live 2026-12-17 on runs
49752723586 / 49880723549 / 47733124144: zero structured lines in each,
while every workflow the monitor watches - ``SCAN_SUMMARY`` SLO 25,
``LINT_SUMMARY`` SLO 24, ``AUTO_QA_SUMMARY`` SLO 16,
``PYTHON_UNIT_TESTS_SUMMARY`` / ``TS_UNIT_TESTS_SUMMARY`` SLO 9,
``RENDER_SMOKE_SUMMARY`` SLO 15 - emits one). Tracked as issue
[#1428](https://github.com/kubestellar/console-marketplace/issues/1428),
closed COMPLETED on the landing.

The shape is sharpest on the skipped-run side: of the monitor's last 100
runs, 55 concluded ``skipped`` (both jobs gated out on a green or
PR-preview source run), and a ``skipped`` run produces zero log lines at
all - so "the monitor saw a green run and correctly did nothing" and "the
monitor's gate broke and stopped firing" are indistinguishable from the
Actions tab. The watcher's ``watch`` job gates on the monitor concluding
``failure`` / ``startup_failure``, so every green-source monitor run
leaves the watcher's run itself ``skipped`` (zero jobs, zero log lines,
no record); its firing class left no record either until this script's
wiring landed. The pair's first live firing was the 2026-12-19 wiring
loop (issue #1465's incident window, 21 firing runs): every one of them
reddened on the wiring's own defects, so the watcher's firing record
from that window exists only on the post-repair tree. A per-run record
whose ``action`` leg names
what the pair did (``file`` / ``comment`` / ``close`` / ``none`` /
``unknown``) closes the class: the two jobs' gates are mutually exclusive
by their own ``conclusion`` tests, so one closed action vocabulary covers
every run.

This module follows the summary-script family
(``scripts/lint_summary.py``, ``scripts/scan_summary.py``:
``step_summary_io`` as the shared writer, the 100% coverage gate over
``scripts/**`` Python). It takes the job's outcome from ``--status`` /
``JOB_STATUS`` and the filing action from ``--action`` / ``MONITOR_ACTION``,
then emits:

  - a bounded markdown table (written to ``$GITHUB_STEP_SUMMARY`` when set,
    else stdout)
  - a single-line ``MONITOR_SUMMARY: {...}``` JSON record with fixed keys
    only (job, status, action, watched_count, overall_status) -
    ``watched_count`` is derived at run time from each workflow's own
    ``workflow_run.workflows:`` watch list (never a pasted constant - the
    homebrew-tap #810 lesson), so a watch-list edit flows into the record
    with no paired script edit.

Absent-measurement polarity (the family convention: what a leg did not
measure must never read as a clean result):

  - ``status`` is the caller-supplied job outcome and nothing else; the
    unset or off-vocabulary value is the literal ``unknown``, never
    ``pass`` - the re-validation through
    ``step_summary_io.validate_status_choices`` is what keeps a typo'd
    env value from flowing a silent pass into the record.
  - ``action`` is the caller-supplied filing action on the same terms,
    with one twist: its absent word is ``unknown`` too, never ``none``
    (the patrol's checked-nothing rule - a gated-out job is not a
    measured did-nothing, and the record must keep the two apart).
  - ``watched_count`` counts the ``workflows:`` entries of the job's own
    workflow file at run time (the monitor's list is the workflows it
    watches; the watcher's names the monitor back). No pasted
    constants: an unreadable or missing workflow file yields the honest
    ``0`` while the ``status`` leg carries any failure, so the
    0-and-pass pair can never stand in for a missing read.
  - emission precedes the exit verdict (the ``patrol-summary``
    emit-before-exit contract): a red or unmeasured step still leaves
    the grep-able line behind.

No exporter, metrics backend, or external data flow is added: stdout /
``$GITHUB_STEP_SUMMARY`` only.

Usage:
    python3 scripts/monitor_summary.py --job monitor --status pass --action none
    python3 scripts/monitor_summary.py --job monitor --status fail --action file
    python3 scripts/monitor_summary.py --job watcher --status pass --action unknown

Exit status: 0 only when the recorded status is "pass". "fail" and the
unset/unknown fallback both exit 1 (the workflow caller always passes a
real outcome, so the unknown arm is the drift guard, never a live path).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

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
SUMMARY_PREFIX = "MONITOR_SUMMARY:"

# The two halves of the monitor pair this record covers. Each entry names
# the workflow file whose `workflow_run.workflows:` watch list bounds the
# record's watched_count leg (the monitor's list names the workflows it
# watches; the watcher's names the monitor - SLO 11's mutual-watch halves).
JOB_SPECS: dict[str, str] = {
    "monitor": "workflow-failure-issue.yml",
    "watcher": "workflow-failure-watcher.yml",
}

JOB_LABELS = {
    "monitor": "Open Issue on Workflow Failure",
    "watcher": "Workflow Failure Watcher",
}

# The action vocabulary the two jobs' own gates admit. The jobs' `if:`
# gates key on the source run's conclusion (`failure` vs `success`), so a
# run admits at most one filing arm: the monitor's open-issue job files or
# comments, its close-on-recovery job closes, the watcher's script files
# or comments. `unknown` is the absent-measurement word (a gated-out job
# whose outcome the caller did not feed), never a silent `none`.
ACTION_CHOICES = ("file", "comment", "close", "none", "unknown")


def count_watched_workflows(workflow_file: Path) -> int:
    """Count the ``workflows:`` watch-list entries the named workflow carries.

    The count is derived from the tree at run time, not pasted: a
    watch-list edit that adds or drops a workflow flows into the record
    with no paired script edit (the #810 lesson). An unreadable list (a
    rename, a missing file or directory, a list emptied) maps to ``0`` -
    the honest-unreadable fallback, with the status leg carrying any
    failure, so a ``0``-and-``pass`` pair can never stand in for a
    missing scan.
    """
    if not workflow_file.is_file():
        return 0
    lines = workflow_file.read_text(encoding="utf-8").splitlines()
    # The watch list lives under the `workflow_run:` trigger: the
    # `workflows:` key inside that block, its entries the quoted
    # `- "Name"` lines before the next key at the same or lower indent.
    in_workflows = False
    count = 0
    for line in lines:
        stripped = line.strip()
        if in_workflows:
            if stripped.startswith("#") or stripped == "":
                continue
            if stripped.startswith('- "'):
                count += 1
                continue
            in_workflows = False
            continue
        if stripped == "workflows:":
            in_workflows = True
    return count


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
    heading = f"### {md_escape(label)} Summary"
    esc = lambda value: md_escape(str(value))  # noqa: E731
    rows = [
        ("Job", esc(job)),
        ("Status", esc(record["status"])),
        ("Action", esc(record["action"])),
        ("Watched workflows", str(record["watched_count"])),
        ("Overall status", esc(record["overall_status"])),
    ]
    cells = [f"| {field} | {value} |" for field, value in rows]
    lines = [heading, "", "| Field | Value |", "|---|---|", *cells, ""]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="monitor_summary.py",
        description="Emit the bounded MONITOR_SUMMARY record for the failure-monitor pair.",
    )
    parser.add_argument(
        "--job",
        dest="job",
        default=os.environ.get("JOB", "unknown"),
        choices=sorted(JOB_SPECS),
        help="which half of the monitor pair the record describes (monitor or watcher)",
    )
    parser.add_argument(
        "--status",
        dest="status",
        default=os.environ.get("JOB_STATUS", "unknown"),
        choices=["pass", "fail", "unknown"],
        help="the monitor job's outcome",
    )
    parser.add_argument(
        "--action",
        dest="action",
        default=os.environ.get("MONITOR_ACTION", "unknown"),
        choices=list(ACTION_CHOICES),
        help="what the job's filing arm did (file, comment, close, none; unknown when the arm was not admitted)",
    )
    parser.add_argument(
        "--workflows-dir",
        dest="workflows_dir",
        default=os.environ.get("WORKFLOWS_DIR"),
        help="override the .github/workflows directory (tests only)",
    )
    parser.add_argument(
        "--repo-root",
        dest="repo_root",
        default=".",
        help="repository root to read the watched workflow file from",
    )
    args = parser.parse_args(argv)

    # A default sourced from an environment variable never passes through
    # argparse's choices check (only CLI-supplied values do), so each env
    # default is re-validated by hand: the step_summary_io guards turn a
    # typo'd JOB_STATUS into a clean refusal instead of a silent pass.
    validate_status_choices(parser, "--status", args.status, "JOB_STATUS")
    # The job and action legs carry the same env-default shape: without the
    # guard a JOB / MONITOR_ACTION typo (or the documented "unknown"
    # default, with no flag and no env) reached the JOB_SPECS lookup and
    # crashed with a raw KeyError instead of argparse's clean refusal
    # (issue #1407's class).
    validate_choices_default(parser, "--job", args.job, "JOB", sorted(JOB_SPECS))
    validate_choices_default(
        parser, "--action", args.action, "MONITOR_ACTION", list(ACTION_CHOICES)
    )

    workflows_dir = (
        Path(args.workflows_dir)
        if args.workflows_dir is not None
        else Path(args.repo_root) / ".github" / "workflows"
    )
    watched_count = count_watched_workflows(
        workflows_dir / JOB_SPECS[args.job]
    )
    record = build_summary_record(args.job, args.status, args.action, watched_count)

    print(f"{SUMMARY_PREFIX} {json.dumps(record, sort_keys=True)}")
    write_step_summary(format_step_summary_markdown(record))

    return 0 if args.status == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
