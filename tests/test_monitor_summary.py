"""Unit tests for ``scripts/monitor_summary.py``.

Covers the CI-observability summary script for the failure-monitor gap
(issue #1428, the same gap class as fuzz.yml #597, validate-json.yml
#621, the unit-test workflows #636, render-smoke #1089, auto-qa #1110,
registry-drift #1112, the lint workflows #1376 and the scan workflows
#1391). The script takes the monitor job's outcome, its filing arm's
action, and counts the watch list from the workflow's own trigger at
run time; these tests exercise it against synthetic workflow trees, the
env-default re-validation arms (both the job and the action legs), and
the exit contract's polarity rules. The main() tests run in-process
(the ``lint_summary`` style) so the repo's 100% coverage gate sees the
whole script, plus one subprocess test that pins the real CLI surface.
"""
from __future__ import annotations

import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

from scripts import monitor_summary as _mod

SCRIPT = os.path.normpath(
    os.path.join(os.path.dirname(__file__), "..", "scripts", "monitor_summary.py")
)


def _write(path: Path, content: str = "") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def _make_workflows(
    tmp_path: Path,
    watch_list: list[str] | None = None,
) -> Path:
    """Build a synthetic workflows dir with the two monitor workflows.

    The watch list carries the landed trigger shape (indented quoted
    display names under ``workflows:``, ended by ``types:``) so the
    fixture exercises the same block scoping the real tree feeds it.
    """
    root = tmp_path / "workflows"
    root.mkdir(parents=True, exist_ok=True)
    if watch_list is None:
        watch_list = [
            "JSON Fuzzing",
            "CodeQL Analysis",
            "OpenSSF Scorecard",
            "Stale Issues",
        ]
    entries = "".join(f'      - "{name}"\n' for name in watch_list)
    _write(
        root / "workflow-failure-issue.yml",
        "name: Open Issue on Workflow Failure\n\non:\n"
        "  workflow_run:\n    workflows:\n"
        f"{entries}"
        "    types:\n      - completed\n",
    )
    # The watcher's own watch list: exactly the monitor's display name
    # (SLO 11's mutual-watch pair - one entry, by design).
    _write(
        root / "workflow-failure-watcher.yml",
        "name: Workflow Failure Watcher\n\non:\n"
        "  workflow_run:\n    workflows:\n"
        '      - "Open Issue on Workflow Failure"\n'
        "    types:\n      - completed\n",
    )
    return root


def _record_line(stdout: str) -> dict:
    for line in stdout.splitlines():
        if line.startswith(f"{_mod.SUMMARY_PREFIX} "):
            return json.loads(line[len(_mod.SUMMARY_PREFIX) + 1 :])
    raise AssertionError(f"no {_mod.SUMMARY_PREFIX} line in stdout: {stdout!r}")


# ── the derived watched_count leg ──


def test_the_monitor_arm_counts_its_own_watch_list(tmp_path, capsys):
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "none", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["watched_count"] == 4


def test_the_watcher_arm_counts_its_single_entry(tmp_path, capsys):
    # The mutual-watch pair's own shape: the watcher watches exactly one
    # workflow (the monitor), by design - so its count leg reads 1 while
    # the monitor's reads its full list.
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "watcher", "--status", "pass", "--action", "unknown", "--workflows-dir", str(workflows)]
    ) == 0
    assert _record_line(capsys.readouterr().out)["watched_count"] == 1


def test_watch_list_derivation_is_not_a_pasted_constant(tmp_path, capsys):
    # The #810 lesson: a watch-list edit that adds or drops a name must
    # flow into the count leg with no paired script edit. A pasted
    # constant would keep reporting the stale count here.
    workflows = _make_workflows(tmp_path, watch_list=["Stale Issues", "JSON Fuzzing"])
    assert _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "none", "--workflows-dir", str(workflows)]
    ) == 0
    assert _record_line(capsys.readouterr().out)["watched_count"] == 2


def test_a_missing_workflow_file_maps_to_zero_never_a_crash(tmp_path, capsys):
    # The honest-unreadable fallback: a renamed or deleted workflow file
    # maps to 0 with the status leg carrying the outcome - never a
    # crash, and never a clean-looking 0-and-pass pair standing in for
    # a missing measurement (the caller that says pass is the workflow
    # half's wiring, and the drift suite holds that surface).
    empty = tmp_path / "empty-workflows"
    empty.mkdir()
    assert _mod.main(
        ["--job", "monitor", "--status", "fail", "--action", "file", "--workflows-dir", str(empty)]
    ) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["watched_count"] == 0
    assert record["status"] == "fail"


def test_the_count_ignores_quoted_entries_outside_the_trigger(tmp_path, capsys):
    # The block scoping arm: the same quoted-entry shape appears inside
    # the watcher's inline label script and other trigger keys, so the
    # count must read only the `workflows:` block of the workflow_run
    # trigger (between `  workflow_run:` and the `    types:` key that
    # ends it), never the whole file.
    root = tmp_path / "workflows"
    root.mkdir()
    _write(
        root / "workflow-failure-issue.yml",
        "name: Open Issue on Workflow Failure\n\n"
        "on:\n"
        "  workflow_run:\n    workflows:\n"
        '      - "JSON Fuzzing"\n'
        "    types:\n      - completed\n\n"
        "permissions: read-all\n\njobs:\n"
        "  open-issue:\n    steps:\n"
        "      - name: Inline script\n"
        "        run: |\n"
        '          const names = ["auto-qa", "auto-qa:schema", "workflow-failure"];\n'
        '          echo "not a watch entry: \\"CodeQL Analysis\\""\n',
    )
    _write(root / "workflow-failure-watcher.yml", "name: Workflow Failure Watcher\n")
    assert _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "none", "--workflows-dir", str(root)]
    ) == 0
    assert _record_line(capsys.readouterr().out)["watched_count"] == 1


def test_the_directory_override_points_the_count_elsewhere(tmp_path, capsys):
    # The flag must win over --repo-root: _make_workflows appends its own
    # workflows/ subdir to whatever base it is given, so the "other" tree
    # (one watched name) sits one level under the named directory while
    # the repo-root tree (four names) also exists.
    workflows = _make_workflows(tmp_path)
    other = _make_workflows(tmp_path / "other", watch_list=["Only One"])
    assert _mod.main(
        [
            "--job", "monitor", "--status", "pass", "--action", "none",
            "--repo-root", str(tmp_path),
            "--workflows-dir", str(other),
        ]
    ) == 0
    assert _record_line(capsys.readouterr().out)["watched_count"] == 1


def test_the_repo_root_default_resolves_the_workflows_dir(tmp_path, capsys):
    # --repo-root plus the default .github/workflows layout: the
    # documented by-hand form resolves the same tree the flag form does
    # (_make_workflows' own subdir append builds repo/.github/workflows).
    repo = tmp_path / "repo"
    _make_workflows(repo / ".github")
    assert _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "none", "--repo-root", str(repo)]
    ) == 0
    assert _record_line(capsys.readouterr().out)["watched_count"] == 4


# ── the record's shape ──


def test_the_record_carries_the_documented_fixed_keys(tmp_path, capsys):
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "file", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert set(record) == {"job", "status", "action", "watched_count", "overall_status"}
    assert record["job"] == "monitor"
    assert record["status"] == "pass"
    assert record["action"] == "file"
    assert record["overall_status"] == "pass"
    assert isinstance(record["watched_count"], int)


def test_the_record_line_is_single_line_and_emitted_before_the_table(tmp_path, capsys, monkeypatch):
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "comment", "--workflows-dir", str(workflows)]
    ) == 0
    out = capsys.readouterr().out
    lines = out.splitlines()
    prefix_lines = [i for i, line in enumerate(lines) if line.startswith(f"{_mod.SUMMARY_PREFIX} ")]
    assert len(prefix_lines) == 1
    assert lines[prefix_lines[0]].endswith("}")
    # The record precedes the table in stdout order (emit-before-exit:
    # the grep-able line lands first).
    assert lines[prefix_lines[0] + 1] == "### Open Issue on Workflow Failure Summary"


def test_the_step_summary_table_names_the_jobs_label(tmp_path, capsys, monkeypatch):
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "none", "--workflows-dir", str(workflows)]
    ) == 0
    assert "### Open Issue on Workflow Failure Summary" in capsys.readouterr().out
    assert _mod.main(
        ["--job", "watcher", "--status", "pass", "--action", "unknown", "--workflows-dir", str(workflows)]
    ) == 0
    assert "### Workflow Failure Watcher Summary" in capsys.readouterr().out


def test_the_table_escapes_markdown_metacharacters():
    # md_escape is the render-boundary rule (#1178): the job and action
    # legs are fixed enums today, but the table writer must still route
    # any string leg through the escaper so a future key cannot break
    # out of the table.
    record = {"job": "a|b`c", "status": "pass", "action": "none", "watched_count": 1, "overall_status": "pass"}
    rendered = _mod.format_step_summary_markdown(record)
    assert "a\\|b&#96;c" in rendered


def test_the_table_writer_handles_every_documented_job_label():
    for job, label in _mod.JOB_LABELS.items():
        record = _mod.build_summary_record(job, "pass", "none", 1)
        assert f"### {label} Summary" in _mod.format_step_summary_markdown(record)


# ── the status/action validation and polarity rules ──


def test_an_env_sourced_typo_status_is_refused(tmp_path, monkeypatch):
    workflows = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB_STATUS", "failed")  # typo'd value
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "monitor", "--workflows-dir", str(workflows)])
    assert excinfo.value.code == 2


def test_an_env_sourced_typo_job_is_refused(tmp_path, monkeypatch):
    # Issue #1407's shape on the job leg: --job's default is env-sourced
    # (JOB_NAME), so argparse's choices check never sees a typo'd env
    # value; without the guard the typo reached the JOB_SPECS lookup and
    # crashed with a raw KeyError instead of argparse's clean exit 2.
    workflows = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB_NAME", "moniter")  # typo'd value
    monkeypatch.setenv("JOB_STATUS", "pass")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--workflows-dir", str(workflows)])
    assert excinfo.value.code == 2


def test_an_env_sourced_typo_action_is_refused(tmp_path, monkeypatch):
    # The action leg carries the same env-default shape: a typo'd
    # MONITOR_ACTION must refuse (exit 2), never silently report a
    # measured action it never received.
    workflows = _make_workflows(tmp_path)
    monkeypatch.setenv("MONITOR_ACTION", "commented")  # typo'd value
    monkeypatch.setenv("JOB_STATUS", "pass")
    monkeypatch.setenv("JOB_NAME", "monitor")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--workflows-dir", str(workflows)])
    assert excinfo.value.code == 2


def test_the_documented_unknown_job_default_is_refused_not_crashed(
    tmp_path, monkeypatch
):
    # The same guard must also cover the no-flag no-env path: --job's
    # documented default is the literal "unknown", which is not a
    # JOB_SPECS key. Before #1407's shape this path died with a raw
    # KeyError; it must refuse with argparse's standard exit 2.
    workflows = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB_STATUS", "pass")
    monkeypatch.delenv("JOB_NAME", raising=False)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--workflows-dir", str(workflows)])
    assert excinfo.value.code == 2


def test_the_documented_unknown_action_default_is_accepted_as_unknown(tmp_path, capsys, monkeypatch):
    # Unlike the job leg, the action leg's "unknown" default is IN the
    # vocabulary: an unbound filing arm is the absent-measurement state
    # the record carries as the literal unknown, never a refusal and
    # never a silent "none" (a measured did-nothing).
    workflows = _make_workflows(tmp_path)
    monkeypatch.delenv("MONITOR_ACTION", raising=False)
    monkeypatch.setenv("JOB_NAME", "monitor")
    monkeypatch.setenv("JOB_STATUS", "pass")
    assert _mod.main(["--workflows-dir", str(workflows)]) == 0
    assert _record_line(capsys.readouterr().out)["action"] == "unknown"


def test_the_env_default_status_is_used_when_the_flag_is_absent(tmp_path, capsys, monkeypatch):
    workflows = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB_STATUS", "fail")
    assert _mod.main(
        ["--job", "monitor", "--action", "none", "--workflows-dir", str(workflows)]
    ) == 1
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_the_env_default_job_and_action_are_used_when_the_flags_are_absent(tmp_path, capsys, monkeypatch):
    workflows = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB_NAME", "monitor")
    monkeypatch.setenv("MONITOR_ACTION", "close")
    # no status supplied at all: the unknown default must not read as pass
    assert _mod.main(["--workflows-dir", str(workflows)]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["job"] == "monitor"
    assert record["action"] == "close"
    assert record["status"] == "unknown"


def test_an_unknown_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The absent-measurement rule: the record is emitted first (grep-able),
    # then the exit status carries the verdict, so an unmeasured leg can
    # never read as a green step.
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "monitor", "--status", "unknown", "--action", "unknown", "--workflows-dir", str(workflows)]
    ) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["status"] == "unknown"
    assert record["overall_status"] == "unknown"
    assert record["action"] == "unknown"


def test_a_fail_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The emit-before-exit contract: a red monitor job (the run the
    # record is most needed on) still leaves the grep-able line.
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "monitor", "--status", "fail", "--action", "file", "--workflows-dir", str(workflows)]
    ) == 1
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_a_pass_status_exits_zero(tmp_path, capsys):
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "watcher", "--status", "pass", "--action", "none", "--workflows-dir", str(workflows)]
    ) == 0


def test_an_unknown_job_is_refused_by_argparse(tmp_path):
    workflows = _make_workflows(tmp_path)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "codeql", "--status", "pass", "--workflows-dir", str(workflows)])
    assert excinfo.value.code == 2


def test_an_unknown_action_is_refused_by_argparse(tmp_path):
    workflows = _make_workflows(tmp_path)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "monitor", "--status", "pass", "--action", "reopen", "--workflows-dir", str(workflows)])
    assert excinfo.value.code == 2


# ── the $GITHUB_STEP_SUMMARY writer ──


def test_the_table_lands_in_the_step_summary_file_when_set(tmp_path, capsys, monkeypatch):
    workflows = _make_workflows(tmp_path)
    summary_path = tmp_path / "step_summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
    assert _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "file", "--workflows-dir", str(workflows)]
    ) == 0
    out = capsys.readouterr().out
    # The record line goes to stdout only; the table goes to the file only
    # (the shared writer's contract).
    assert _mod.SUMMARY_PREFIX in out
    assert "### Open Issue on Workflow Failure Summary" not in out
    assert "### Open Issue on Workflow Failure Summary" in summary_path.read_text(encoding="utf-8")


# ── the pure helpers ──


def test_build_summary_record_shapes_the_fixed_keys():
    record = _mod.build_summary_record("watcher", "fail", "comment", 1)
    assert record == {
        "job": "watcher",
        "status": "fail",
        "action": "comment",
        "watched_count": 1,
        "overall_status": "fail",
    }


def test_count_watch_list_on_the_real_repository_tree():
    # The real tree's counts are derived, not pinned numbers: this asserts
    # the derivation runs against the repository the CI job itself reads
    # (the test compares only that both jobs return non-negative counts
    # for a tree that exists; the exact totals drift as the watch lists
    # change, which is the point of the derivation).
    repo_root = Path(__file__).resolve().parents[1]
    workflows = repo_root / ".github" / "workflows"
    for job in _mod.JOB_SPECS:
        count = _mod.count_watch_list(workflows / _mod.JOB_SPECS[job])
        assert isinstance(count, int)
        assert count >= 0


def test_main_guard_runs_script(tmp_path, monkeypatch):
    workflows = _make_workflows(tmp_path)
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    monkeypatch.setattr(
        sys,
        "argv",
        ["monitor_summary.py", "--job", "monitor", "--status", "pass", "--action", "none", "--workflows-dir", str(workflows)],
    )
    with pytest.raises(SystemExit) as excinfo:
        runpy.run_path(SCRIPT, run_name="__main__")
    assert excinfo.value.code == 0


# ── the real CLI surface (subprocess) ──


def test_the_cli_runs_end_to_end_from_the_real_repository_root():
    repo_root = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [sys.executable, SCRIPT, "--job", "monitor", "--status", "pass", "--action", "none", "--repo-root", str(repo_root)],
        capture_output=True,
        text=True,
        env={**os.environ, "GITHUB_STEP_SUMMARY": ""},
    )
    assert result.returncode == 0
    record = _record_line(result.stdout)
    assert record["job"] == "monitor"
    assert record["status"] == "pass"
    assert record["action"] == "none"


def test_a_workflow_without_a_workflow_run_trigger_maps_to_zero(tmp_path, capsys):
    # The honest-unreadable fallback's second arm: a file that exists but
    # carries no `workflow_run:` trigger (a stub, or a rename away from
    # the monitor pair) has no watch list to count, so the leg reads 0
    # with the status leg carrying the outcome - never a crash.
    root = tmp_path / "workflows"
    root.mkdir(parents=True, exist_ok=True)
    _write(root / "workflow-failure-issue.yml", "name: Some Other Workflow\n\non:\n  push:\n")
    _write(root / "workflow-failure-watcher.yml", "name: Workflow Failure Watcher\n")
    assert _mod.main(
        ["--job", "monitor", "--status", "fail", "--action", "unknown", "--workflows-dir", str(root)]
    ) == 1
    assert _record_line(capsys.readouterr().out)["watched_count"] == 0

