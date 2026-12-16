"""Unit tests for ``scripts/lint_summary.py``.

Covers the CI-observability summary script for the lint-workflows gap
(issue #1376, SLO 24; the same gap class as fuzz.yml #597,
validate-json.yml #621, the unit-test workflows #636, render-smoke #1089
and the auto-qa #1110 folded variant). The script takes the lint step's
outcome and counts the input universe the named job scans; these tests
exercise it against synthetic repository trees, the env-default
re-validation arm, and the exit contract's polarity rules. The main()
tests run in-process (the ``render_smoke_summary`` style) so the repo's
100% coverage gate sees the whole script, plus one subprocess test that
pins the real CLI surface.
"""
from __future__ import annotations

import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

from scripts import lint_summary as _mod

SCRIPT = os.path.normpath(
    os.path.join(os.path.dirname(__file__), "..", "scripts", "lint_summary.py")
)


def _write(path: Path, content: str = "") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def _make_repo(
    tmp_path: Path,
    workflows: int = 0,
    scripts: int = 0,
    nested_scripts: int = 0,
) -> Path:
    root = tmp_path / "repo"
    root.mkdir()
    for i in range(workflows):
        _write(root / ".github" / "workflows" / f"wf{i}.yml", "name: demo\n")
    for i in range(scripts):
        _write(root / "scripts" / f"s{i}.sh", "#!/bin/bash\n")
    for i in range(nested_scripts):
        # The #1382 split shape: mode bodies and suite parts live in
        # subdirectories of scripts/ (scripts/patrol-modes/,
        # scripts/patrol-suite/), and the shellcheck job's find walks
        # them (issue #1389).
        _write(root / "scripts" / "patrol-modes" / f"mode{i}.sh", "#!/bin/bash\n")
    return root


def _record_line(stdout: str) -> dict:
    for line in stdout.splitlines():
        if line.startswith(f"{_mod.SUMMARY_PREFIX} "):
            return json.loads(line[len(_mod.SUMMARY_PREFIX) + 1 :])
    raise AssertionError(f"no {_mod.SUMMARY_PREFIX} line in stdout: {stdout!r}")


# ── the derived file_count leg ──


def test_actionlint_counts_workflow_yml_files(tmp_path, capsys):
    repo = _make_repo(tmp_path, workflows=3, scripts=5)
    assert _mod.main(["--job", "actionlint", "--status", "pass", "--repo-root", str(repo)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["file_count"] == 3


def test_shellcheck_counts_shell_scripts(tmp_path, capsys):
    repo = _make_repo(tmp_path, workflows=4, scripts=2)
    assert _mod.main(["--job", "shellcheck", "--status", "pass", "--repo-root", str(repo)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["file_count"] == 2


def test_shellcheck_counts_nested_scripts_recursively(tmp_path, capsys):
    # Issue #1389: the shellcheck job's scan is a recursive find over
    # ./scripts (ludeeus/action-shellcheck runs
    # `find "${INPUT_SCANDIR}" ... -name '*.sh'`), so files in
    # subdirectories must count. The flat *.sh glob undercounted the
    # live tree 6-vs-35 the day the #1382 patrol split landed its 29
    # nested files; this test fails on that glob.
    repo = _make_repo(tmp_path, workflows=1, scripts=2, nested_scripts=3)
    assert _mod.main(["--job", "shellcheck", "--status", "pass", "--repo-root", str(repo)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["file_count"] == 5


def test_the_count_ignores_non_matching_files_in_the_same_directory(tmp_path, capsys):
    repo = _make_repo(tmp_path, workflows=1, scripts=1)
    _write(repo / ".github" / "workflows" / "notes.yaml", "name: other\n")
    _write(repo / ".github" / "workflows" / "copilot-setup-steps.yml.disabled", "name: off\n")
    _write(repo / "scripts" / "helper.py", "print('nope')\n")
    assert _mod.main(["--job", "actionlint", "--status", "pass", "--repo-root", str(repo)]) == 0
    assert _mod.main(["--job", "shellcheck", "--status", "pass", "--repo-root", str(repo)]) == 0
    out = capsys.readouterr().out
    assert _record_line(out)["file_count"] == 1
    assert _record_line(out.split("### Shellcheck")[0])["file_count"] == 1


def test_a_missing_directory_maps_to_zero_never_a_crash(tmp_path, capsys):
    repo = tmp_path / "empty"
    repo.mkdir()
    assert _mod.main(["--job", "actionlint", "--status", "pass", "--repo-root", str(repo)]) == 0
    assert _record_line(capsys.readouterr().out)["file_count"] == 0


def test_the_directory_overrides_point_the_count_elsewhere(tmp_path, capsys):
    alt = tmp_path / "alt"
    _write(alt / "one.yml", "name: a\n")
    _write(alt / "two.yml", "name: b\n")
    rc = _mod.main(
        ["--job", "actionlint", "--status", "pass",
         "--repo-root", str(tmp_path), "--workflows-dir", str(alt)]
    )
    assert rc == 0
    assert _record_line(capsys.readouterr().out)["file_count"] == 2


def test_the_scripts_directory_override_points_the_count_elsewhere(tmp_path, capsys):
    alt = tmp_path / "sh"
    _write(alt / "one.sh", "#!/bin/bash\n")
    rc = _mod.main(
        ["--job", "shellcheck", "--status", "pass",
         "--repo-root", str(tmp_path), "--scripts-dir", str(alt)]
    )
    assert rc == 0
    assert _record_line(capsys.readouterr().out)["file_count"] == 1


# ── the record shape ──


def test_the_record_carries_the_documented_fixed_keys(tmp_path, capsys):
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    assert _mod.main(["--job", "actionlint", "--status", "pass", "--repo-root", str(repo)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert set(record) == {"job", "status", "file_count", "overall_status"}
    assert record["job"] == "actionlint"
    assert record["status"] == "pass"
    assert record["overall_status"] == "pass"
    assert isinstance(record["file_count"], int)


def test_the_record_line_is_single_line_and_emitted_before_the_table(tmp_path, capsys):
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    assert _mod.main(["--job", "actionlint", "--status", "pass", "--repo-root", str(repo)]) == 0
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
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    assert _mod.main(["--job", "actionlint", "--status", "pass", "--repo-root", str(repo)]) == 0
    assert "### Lint Workflows Summary" in capsys.readouterr().out
    assert _mod.main(["--job", "shellcheck", "--status", "pass", "--repo-root", str(repo)]) == 0
    assert "### Shellcheck Summary" in capsys.readouterr().out


def test_the_table_escapes_markdown_metacharacters():
    # md_escape is the render-boundary rule (#1178): the job leg is a fixed
    # enum today, but the table writer must still route any string leg
    # through the escaper so a future key cannot break out of the table.
    record = {"job": "a|b`c", "status": "pass", "file_count": 1, "overall_status": "pass"}
    rendered = _mod.format_step_summary_markdown(record)
    assert "a\\|b&#96;c" in rendered


def test_the_table_writer_handles_every_documented_job_label():
    for job, label in _mod.JOB_LABELS.items():
        record = _mod.build_summary_record(job, "pass", 1)
        assert f"### {label} Summary" in _mod.format_step_summary_markdown(record)


# ── the status validation and polarity rules ──


def test_an_env_sourced_typo_status_is_refused(tmp_path, monkeypatch):
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    monkeypatch.setenv("JOB_STATUS", "failed")  # typo'd value
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "actionlint", "--repo-root", str(repo)])
    assert excinfo.value.code == 2


def test_an_env_sourced_typo_job_is_refused(tmp_path, monkeypatch):
    # Issue #1407: --job's default is env-sourced (JOB), so argparse's
    # choices check never sees a typo'd env value; without the guard the
    # typo reached count_job_files' JOB_SPECS lookup and crashed with a
    # raw KeyError instead of argparse's clean code-2 refusal.
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    monkeypatch.setenv("JOB", "shellckeck")  # typo'd value
    monkeypatch.setenv("JOB_STATUS", "pass")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--repo-root", str(repo)])
    assert excinfo.value.code == 2


def test_the_documented_unknown_job_default_is_refused_not_crashed(
    tmp_path, monkeypatch
):
    # The same guard must also cover the no-flag no-env path: --job's
    # documented default is the literal "unknown", which is not a
    # JOB_SPECS key. Before #1407 this path died with KeyError: 'unknown'
    # and exit 1; it must refuse with argparse's standard exit 2.
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    monkeypatch.setenv("JOB_STATUS", "pass")
    monkeypatch.delenv("JOB", raising=False)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--repo-root", str(repo)])
    assert excinfo.value.code == 2


def test_the_env_default_status_is_used_when_the_flag_is_absent(tmp_path, capsys, monkeypatch):
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    monkeypatch.setenv("JOB_STATUS", "fail")
    assert _mod.main(["--job", "actionlint", "--repo-root", str(repo)]) == 1
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_the_env_default_job_is_used_when_the_flag_is_absent(tmp_path, capsys, monkeypatch):
    repo = _make_repo(tmp_path, workflows=0, scripts=2)
    monkeypatch.setenv("JOB", "shellcheck")
    # no status supplied at all: the unknown default must not read as pass
    assert _mod.main(["--repo-root", str(repo)]) == 1
    assert _record_line(capsys.readouterr().out)["status"] == "unknown"


def test_an_unknown_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The absent-measurement rule: the record is emitted first (grep-able),
    # then the exit status carries the verdict, so an unmeasured leg can
    # never read as a green step.
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    assert _mod.main(["--job", "actionlint", "--status", "unknown", "--repo-root", str(repo)]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["status"] == "unknown"
    assert record["overall_status"] == "unknown"


def test_a_fail_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The emit-before-exit contract: a red advisory scan (shellcheck's
    # continue-on-error job) still leaves the grep-able line.
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    assert _mod.main(["--job", "shellcheck", "--status", "fail", "--repo-root", str(repo)]) == 1
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_a_pass_status_exits_zero(tmp_path, capsys):
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    assert _mod.main(["--job", "actionlint", "--status", "pass", "--repo-root", str(repo)]) == 0


def test_an_unknown_job_is_refused_by_argparse(tmp_path):
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "codeql", "--repo-root", str(repo)])
    assert excinfo.value.code == 2


# ── the $GITHUB_STEP_SUMMARY writer ──


def test_the_table_lands_in_the_step_summary_file_when_set(tmp_path, capsys, monkeypatch):
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    summary_path = tmp_path / "step_summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
    assert _mod.main(["--job", "actionlint", "--status", "pass", "--repo-root", str(repo)]) == 0
    out = capsys.readouterr().out
    # The record line goes to stdout only; the table goes to the file only
    # (the shared writer's contract).
    assert _mod.SUMMARY_PREFIX in out
    assert "### Lint Workflows Summary" not in out
    assert "### Lint Workflows Summary" in summary_path.read_text(encoding="utf-8")


# ── the pure helpers ──


def test_build_summary_record_shapes_the_fixed_keys():
    record = _mod.build_summary_record("shellcheck", "fail", 4)
    assert record == {
        "job": "shellcheck",
        "status": "fail",
        "file_count": 4,
        "overall_status": "fail",
    }


def test_count_job_files_on_the_real_repository_tree():
    # The real tree's counts are derived, not pinned numbers: this asserts
    # the derivation runs against the repository the CI job itself scans
    # (the test compares only that both jobs return non-negative counts
    # for a tree that exists; the exact totals drift as files are added).
    repo_root = Path(__file__).resolve().parents[1]
    for job in _mod.JOB_SPECS:
        count = _mod.count_job_files(job, repo_root)
        assert isinstance(count, int)
        assert count >= 0


def test_main_guard_runs_script(tmp_path, monkeypatch):
    repo = _make_repo(tmp_path, workflows=1, scripts=0)
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    monkeypatch.setattr(
        sys, "argv", ["lint_summary.py", "--job", "actionlint", "--status", "pass", "--repo-root", str(repo)]
    )
    with pytest.raises(SystemExit) as excinfo:
        runpy.run_path(SCRIPT, run_name="__main__")
    assert excinfo.value.code == 0


# ── the real CLI surface (subprocess) ──


def test_the_cli_runs_end_to_end_from_the_real_repository_root():
    repo_root = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [sys.executable, SCRIPT, "--job", "actionlint", "--status", "pass", "--repo-root", str(repo_root)],
        capture_output=True,
        text=True,
        env={**os.environ, "GITHUB_STEP_SUMMARY": ""},
    )
    assert result.returncode == 0
    record = _record_line(result.stdout)
    assert record["job"] == "actionlint"
    assert record["status"] == "pass"
