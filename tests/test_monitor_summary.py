"""Unit tests for ``scripts/monitor_summary.py``.

Covers the CI-observability summary script for the failure-monitor pair
(issue #1428, the same gap class as fuzz.yml #597, validate-json.yml #621,
the unit-test workflows #636, render-smoke #1089, auto-qa #1110,
registry-drift #1112, the lint workflows #1376 and the scan workflows
#1391 - the alert layer's own record, SLO 29). The script takes the monitor
job's outcome and filing action and counts the ``workflows:`` watch list
from the workflow's own tree; these tests exercise it against synthetic
workflow trees, the env-default re-validation arms, and the exit
contract's polarity rules. The main() tests run in-process (the
``lint_summary`` style) so the repo's 100% coverage gate sees the whole
script, plus one subprocess test that pins the real CLI surface.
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
    monitor_entries: int = 2,
    watcher_entries: int = 1,
) -> Path:
    root = tmp_path / "workflows"
    root.mkdir(exist_ok=True)
    entries = "\n".join(
        f'      - "Watched Workflow {i}"' for i in range(monitor_entries)
    )
    _write(
        root / "workflow-failure-issue.yml",
        "name: Open Issue on Workflow Failure\n\non:\n"
        "  workflow_run:\n    workflows:\n"
        f"{entries}\n"
        "    types:\n      - completed\n",
    )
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


def test_monitor_counts_its_own_watch_list(tmp_path, capsys):
    repo = _make_workflows(tmp_path, monitor_entries=3)
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "pass", "--action", "none",
             "--workflows-dir", str(repo)]
        )
        == 0
    )
    assert _record_line(capsys.readouterr().out)["watched_count"] == 3


def test_watcher_counts_its_own_watch_list(tmp_path, capsys):
    repo = _make_workflows(tmp_path)
    assert (
        _mod.main(
            ["--job", "watcher", "--status", "pass", "--action", "unknown",
             "--workflows-dir", str(repo)]
        )
        == 0
    )
    assert _record_line(capsys.readouterr().out)["watched_count"] == 1


def test_a_missing_workflow_file_maps_to_zero_never_a_crash(tmp_path, capsys):
    # The honest-unreadable fallback: a renamed or deleted workflow file
    # maps the count to 0, with the status leg carrying any failure - a
    # 0-and-pass pair can never stand in for a missing read.
    root = tmp_path / "workflows"
    root.mkdir()
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "pass", "--action", "none",
             "--workflows-dir", str(root)]
        )
        == 0
    )
    assert _record_line(capsys.readouterr().out)["watched_count"] == 0


def test_the_count_ignores_comment_and_blank_lines_in_the_list(tmp_path, capsys):
    # The real workflow's watch list carries a NOTE comment line (the
    # #970 self-reference warning); a naive line-count between markers
    # would count it.
    root = tmp_path / "workflows"
    root.mkdir()
    _write(
        root / "workflow-failure-issue.yml",
        "on:\n  workflow_run:\n    workflows:\n"
        '      - "JSON Fuzzing"\n'
        "      # NOTE: this workflow must NOT list itself here\n"
        '      - "CodeQL Analysis"\n'
        "\n"
        "    types:\n      - completed\n",
    )
    _write(
        root / "workflow-failure-watcher.yml",
        "on:\n  workflow_run:\n    workflows:\n"
        '      - "Open Issue on Workflow Failure"\n',
    )
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "pass", "--action", "none",
             "--workflows-dir", str(root)]
        )
        == 0
    )
    assert _record_line(capsys.readouterr().out)["watched_count"] == 2


def test_a_second_workflows_key_does_not_double_count(tmp_path, capsys):
    # Only the FIRST workflows: block (the workflow_run trigger's watch
    # list) bounds the count; a push-trigger paths block or a later key
    # named workflows: must not bleed into it.
    root = tmp_path / "workflows"
    root.mkdir()
    _write(
        root / "workflow-failure-issue.yml",
        "on:\n  workflow_run:\n    workflows:\n"
        '      - "JSON Fuzzing"\n'
        "    types:\n      - completed\n"
        "jobs:\n  open-issue:\n    steps:\n"
        "      - run: echo hi\n",
    )
    _write(
        root / "workflow-failure-watcher.yml",
        "on:\n  workflow_run:\n    workflows:\n"
        '      - "Open Issue on Workflow Failure"\n',
    )
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "pass", "--action", "none",
             "--workflows-dir", str(root)]
        )
        == 0
    )
    assert _record_line(capsys.readouterr().out)["watched_count"] == 1


def test_the_workflows_directory_override_points_the_count_elsewhere(
    tmp_path, capsys
):
    alt = tmp_path / "alt"
    _write(
        alt / "workflow-failure-issue.yml",
        "on:\n  workflow_run:\n    workflows:\n"
        '      - "One"\n      - "Two"\n      - "Three"\n',
    )
    rc = _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "none",
         "--workflows-dir", str(alt)]
    )
    assert rc == 0
    assert _record_line(capsys.readouterr().out)["watched_count"] == 3


def test_the_repo_root_default_resolves_the_workflows_directory(tmp_path, capsys):
    # The repo-root shape: without --workflows-dir the count reads
    # <repo-root>/.github/workflows, the same resolution the CI step
    # relies on from the checkout root.
    repo = _make_workflows(tmp_path, monitor_entries=2)
    # Mirror the checkout layout: .github/workflows under the repo root.
    target = tmp_path / ".github"
    target.mkdir(exist_ok=True)
    target.joinpath("workflows").symlink_to(repo.resolve())
    rc = _mod.main(
        ["--job", "monitor", "--status", "pass", "--action", "none",
         "--repo-root", str(tmp_path)]
    )
    assert rc == 0
    assert _record_line(capsys.readouterr().out)["watched_count"] == 2


# ── the record shape ──


def test_the_record_carries_the_documented_fixed_keys(tmp_path, capsys):
    repo = _make_workflows(tmp_path)
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "pass", "--action", "none",
             "--workflows-dir", str(repo)]
        )
        == 0
    )
    record = _record_line(capsys.readouterr().out)
    assert set(record) == {"job", "status", "action", "watched_count", "overall_status"}
    assert record["job"] == "monitor"
    assert record["status"] == "pass"
    assert record["action"] == "none"
    assert record["overall_status"] == "pass"
    assert isinstance(record["watched_count"], int)


def test_the_record_line_is_single_line_and_emitted_before_the_table(
    tmp_path, capsys
):
    repo = _make_workflows(tmp_path)
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "pass", "--action", "none",
             "--workflows-dir", str(repo)]
        )
        == 0
    )
    out = capsys.readouterr().out
    lines = out.splitlines()
    prefix_lines = [i for i, line in enumerate(lines) if line.startswith(f"{_mod.SUMMARY_PREFIX} ")]
    assert len(prefix_lines) == 1
    assert lines[prefix_lines[0]].endswith("}")


def test_the_step_summary_table_names_the_jobs_label(tmp_path, capsys, monkeypatch):
    # Neutralise $GITHUB_STEP_SUMMARY so the module prints to stdout,
    # the test_fuzz_summary convention: the runner sets the variable in
    # every Actions step, so without this the table lands in the step
    # summary file and the stdout assertion fails only in CI.
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    repo = _make_workflows(tmp_path)
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "pass", "--action", "none",
             "--workflows-dir", str(repo)]
        )
        == 0
    )
    assert "### Open Issue on Workflow Failure Summary" in capsys.readouterr().out
    assert (
        _mod.main(
            ["--job", "watcher", "--status", "pass", "--action", "unknown",
             "--workflows-dir", str(repo)]
        )
        == 0
    )
    assert "### Workflow Failure Watcher Summary" in capsys.readouterr().out


def test_the_table_escapes_markdown_metacharacters():
    # md_escape is the render-boundary rule (#1178): the job and action
    # legs are fixed enums today, but the table writer must still route
    # any string leg through the escaper so a future key cannot break
    # out of the table.
    record = {
        "job": "a|b`c",
        "status": "pass",
        "action": "none",
        "watched_count": 1,
        "overall_status": "pass",
    }
    rendered = _mod.format_step_summary_markdown(record)
    assert "a\\|b&#96;c" in rendered


def test_the_table_writer_handles_every_documented_job_label():
    for job, label in _mod.JOB_LABELS.items():
        record = _mod.build_summary_record(job, "pass", "none", 1)
        assert f"### {label} Summary" in _mod.format_step_summary_markdown(record)


# ── the status and action validation and polarity rules ──


def test_an_env_sourced_typo_status_is_refused(tmp_path, monkeypatch):
    repo = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB_STATUS", "failed")  # typo'd value
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "monitor", "--workflows-dir", str(repo)])
    assert excinfo.value.code == 2


def test_an_env_sourced_typo_job_is_refused(tmp_path, monkeypatch):
    # Issue #1407's class: --job's default is env-sourced (JOB), so
    # argparse's choices check never sees a typo'd env value; without
    # the guard the typo reached count_watched_workflows' JOB_SPECS
    # lookup and crashed with a raw KeyError instead of argparse's
    # clean code-2 refusal.
    repo = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB", "monitro")  # typo'd value
    monkeypatch.setenv("JOB_STATUS", "pass")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--workflows-dir", str(repo)])
    assert excinfo.value.code == 2


def test_an_env_sourced_typo_action_is_refused(tmp_path, monkeypatch):
    # The action leg carries the same env-default shape: a typo'd
    # MONITOR_ACTION must refuse cleanly, not flow into the record
    # (the vocabulary is the record's meaning, not decoration).
    repo = _make_workflows(tmp_path)
    monkeypatch.setenv("MONITOR_ACTION", "filed")  # typo'd value
    monkeypatch.setenv("JOB_STATUS", "pass")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "monitor", "--workflows-dir", str(repo)])
    assert excinfo.value.code == 2


def test_the_documented_unknown_job_default_is_refused_not_crashed(
    tmp_path, monkeypatch
):
    # The same guard must also cover the no-flag no-env path: --job's
    # documented default is the literal "unknown", which is not a
    # JOB_SPECS key. Without the guard this path died with
    # KeyError: 'unknown' and exit 1; it must refuse with argparse's
    # standard exit 2 (issue #1407's class).
    repo = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB_STATUS", "pass")
    monkeypatch.delenv("JOB", raising=False)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--workflows-dir", str(repo)])
    assert excinfo.value.code == 2


def test_the_env_default_status_is_used_when_the_flag_is_absent(tmp_path, capsys, monkeypatch):
    repo = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB_STATUS", "fail")
    assert (
        _mod.main(["--job", "monitor", "--workflows-dir", str(repo)]) == 1
    )
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_the_env_default_action_is_used_when_the_flag_is_absent(tmp_path, capsys, monkeypatch):
    repo = _make_workflows(tmp_path)
    monkeypatch.setenv("MONITOR_ACTION", "comment")
    monkeypatch.setenv("JOB_STATUS", "fail")
    assert (
        _mod.main(["--job", "monitor", "--workflows-dir", str(repo)]) == 1
    )
    assert _record_line(capsys.readouterr().out)["action"] == "comment"


def test_the_env_default_job_is_used_when_the_flag_is_absent(tmp_path, capsys, monkeypatch):
    repo = _make_workflows(tmp_path)
    monkeypatch.setenv("JOB", "watcher")
    # no status supplied at all: the unknown default must not read as pass
    assert (
        _mod.main(["--workflows-dir", str(repo)]) == 1
    )
    assert _record_line(capsys.readouterr().out)["status"] == "unknown"


def test_an_unknown_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The absent-measurement rule: the record is emitted first
    # (grep-able), then the exit status carries the verdict, so an
    # unmeasured leg can never read as a green step.
    repo = _make_workflows(tmp_path)
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "unknown", "--action", "unknown",
             "--workflows-dir", str(repo)]
        )
        == 1
    )
    record = _record_line(capsys.readouterr().out)
    assert record["status"] == "unknown"
    assert record["overall_status"] == "unknown"


def test_an_unknown_action_never_maps_to_none(tmp_path, capsys):
    # The absent-action polarity (the patrol's checked-nothing class): a
    # job whose outcome the caller did not feed records action
    # "unknown", never "none" - "the arm was not admitted" and "the arm
    # ran and filed nothing" must stay distinguishable in the record.
    repo = _make_workflows(tmp_path)
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "fail", "--action", "unknown",
             "--workflows-dir", str(repo)]
        )
        == 1
    )
    record = _record_line(capsys.readouterr().out)
    assert record["action"] == "unknown"


def test_every_action_vocabulary_word_reaches_the_record(tmp_path, capsys):
    # The closed vocabulary the issue names: file / comment / close /
    # none / unknown. A word that argparse's choices refuse would break
    # the record's contract, so each one must flow through unchanged.
    repo = _make_workflows(tmp_path)
    for word in ("file", "comment", "close", "none", "unknown"):
        assert (
            _mod.main(
                ["--job", "monitor", "--status", "fail", "--action", word,
                 "--workflows-dir", str(repo)]
            )
            == 1
        )
        assert _record_line(capsys.readouterr().out)["action"] == word


def test_a_fail_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The emit-before-exit contract: a red monitor run still leaves the
    # grep-able line.
    repo = _make_workflows(tmp_path)
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "fail", "--action", "file",
             "--workflows-dir", str(repo)]
        )
        == 1
    )
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_a_pass_status_exits_zero(tmp_path, capsys):
    repo = _make_workflows(tmp_path)
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "pass", "--action", "none",
             "--workflows-dir", str(repo)]
        )
        == 0
    )


def test_an_unknown_job_is_refused_by_argparse(tmp_path):
    repo = _make_workflows(tmp_path)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "patrol", "--workflows-dir", str(repo)])
    assert excinfo.value.code == 2


# ── the $GITHUB_STEP_SUMMARY writer ──


def test_the_table_lands_in_the_step_summary_file_when_set(tmp_path, capsys, monkeypatch):
    repo = _make_workflows(tmp_path)
    summary_path = tmp_path / "step_summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
    assert (
        _mod.main(
            ["--job", "monitor", "--status", "pass", "--action", "none",
             "--workflows-dir", str(repo)]
        )
        == 0
    )
    out = capsys.readouterr().out
    # The record line goes to stdout only; the table goes to the file only
    # (the shared writer's contract).
    assert _mod.SUMMARY_PREFIX in out
    assert "### Open Issue on Workflow Failure Summary" not in out
    assert "### Open Issue on Workflow Failure Summary" in summary_path.read_text(encoding="utf-8")


# ── the pure helpers ──


def test_build_summary_record_shapes_the_fixed_keys():
    record = _mod.build_summary_record("watcher", "fail", "comment", 4)
    assert record == {
        "job": "watcher",
        "status": "fail",
        "action": "comment",
        "watched_count": 4,
        "overall_status": "fail",
    }


def test_count_watched_workflows_on_the_real_repository_tree():
    # The real tree's counts are derived, not pinned numbers: this
    # asserts the derivation runs against the workflows the CI job
    # itself reads (the monitor's list is the eleven watched workflows;
    # the watcher's names the monitor back - the mutual-watch pair),
    # and that the counts are positive for a tree that exists.
    repo_root = Path(__file__).resolve().parents[1]
    for job, workflow_file in _mod.JOB_SPECS.items():
        count = _mod.count_watched_workflows(
            (repo_root / ".github" / "workflows" / workflow_file)
        )
        assert isinstance(count, int)
        assert count >= 1, f"the {job} arm's watch list must exist and be non-empty"


def test_main_guard_runs_script(tmp_path, monkeypatch):
    repo = _make_workflows(tmp_path)
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "monitor_summary.py",
            "--job", "monitor",
            "--status", "pass",
            "--action", "none",
            "--workflows-dir", str(repo),
        ],
    )
    with pytest.raises(SystemExit) as excinfo:
        runpy.run_path(SCRIPT, run_name="__main__")
    assert excinfo.value.code == 0


# ── the real CLI surface (subprocess) ──


def test_the_cli_runs_end_to_end_from_the_real_repository_root():
    repo_root = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [
            sys.executable,
            SCRIPT,
            "--job", "monitor",
            "--status", "pass",
            "--action", "none",
            "--repo-root", str(repo_root),
        ],
        capture_output=True,
        text=True,
        env={**os.environ, "GITHUB_STEP_SUMMARY": ""},
    )
    assert result.returncode == 0
    record = _record_line(result.stdout)
    assert record["job"] == "monitor"
    assert record["status"] == "pass"
    assert record["action"] == "none"
