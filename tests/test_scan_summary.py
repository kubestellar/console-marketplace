"""Unit tests for ``scripts/scan_summary.py``.

Covers the CI-observability summary script for the scan-and-triage gap
(issue #1391, the same gap class as fuzz.yml #597, validate-json.yml #621,
the unit-test workflows #636, render-smoke #1089, auto-qa #1110,
registry-drift #1112 and the lint workflows #1376). The script takes the
job's outcome and, for the codeql arm, counts the matrix languages from
``codeql.yml`` at run time; these tests exercise it against synthetic
workflow trees, the env-default re-validation arm, and the exit contract's
polarity rules. The main() tests run in-process (the ``lint_summary``
style) so the repo's 100% coverage gate sees the whole script, plus one
subprocess test that pins the real CLI surface.
"""
from __future__ import annotations

import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

from scripts import scan_summary as _mod

SCRIPT = os.path.normpath(
    os.path.join(os.path.dirname(__file__), "..", "scripts", "scan_summary.py")
)


def _write(path: Path, content: str = "") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def _make_workflows(
    tmp_path: Path, matrix_line: str | None = "        language: [javascript-typescript, python, actions]"
) -> Path:
    root = tmp_path / "workflows"
    root.mkdir(exist_ok=True)
    if matrix_line is not None:
        # The matrix line carries the codeql.yml shape (indented
        # `language: [...]`), so the fixture exercises the same regex the
        # real tree feeds it.
        _write(root / "codeql.yml", f"name: CodeQL Analysis\n{matrix_line}\n")
    return root


def _record_line(stdout: str) -> dict:
    for line in stdout.splitlines():
        if line.startswith(f"{_mod.SUMMARY_PREFIX} "):
            return json.loads(line[len(_mod.SUMMARY_PREFIX) + 1 :])
    raise AssertionError(f"no {_mod.SUMMARY_PREFIX} line in stdout: {stdout!r}")


# ── the derived language_count leg ──


def test_codeql_counts_matrix_languages(tmp_path, capsys):
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "codeql", "--status", "pass", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] == 3


def test_matrix_derivation_is_not_a_pasted_constant(tmp_path, capsys):
    # The #810 lesson: a workflow edit that adds or drops a matrix language
    # must flow into the count leg with no paired script edit. A pasted
    # constant would keep reporting the stale count here.
    workflows = _make_workflows(tmp_path, matrix_line="        language: [ruby, python]")
    assert _mod.main(
        ["--job", "codeql", "--status", "pass", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] == 2


def test_a_single_language_matrix_counts_one(tmp_path, capsys):
    workflows = _make_workflows(tmp_path, matrix_line="        language: [ruby]")
    assert _mod.main(
        ["--job", "codeql", "--status", "pass", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] == 1


def test_an_empty_matrix_counts_zero(tmp_path, capsys):
    workflows = _make_workflows(tmp_path, matrix_line="        language: []")
    assert _mod.main(
        ["--job", "codeql", "--status", "pass", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] == 0


def test_an_unparseable_matrix_falls_back_to_zero(tmp_path, capsys):
    # A renamed or reformatted matrix (the per-entry block shape) stops
    # matching; the honest-unreadable fallback is 0 with the status leg
    # still carrying the outcome - never a crash under the CLI.
    workflows = _make_workflows(tmp_path, matrix_line="        languages: {matrix: x}")
    assert _mod.main(
        ["--job", "codeql", "--status", "pass", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] == 0


def test_a_missing_codeql_yml_maps_to_zero_never_a_crash(tmp_path, capsys):
    workflows = _make_workflows(tmp_path, matrix_line=None)
    assert _mod.main(
        ["--job", "codeql", "--status", "pass", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] == 0


def test_a_missing_workflows_dir_maps_to_zero_never_a_crash(tmp_path, capsys):
    missing = tmp_path / "does-not-exist"
    assert _mod.main(
        ["--job", "codeql", "--status", "pass", "--workflows-dir", str(missing)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] == 0


def test_the_repo_root_default_reads_the_real_tree(capsys):
    # The repo-root default must read the checked-in codeql.yml (3 matrix
    # languages today); the count drifts as the workflow edit changes it,
    # which is the point of the derivation.
    assert _mod.main(["--job", "codeql", "--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] >= 1


# ── the arms without a derivable count ──


def test_scorecard_has_no_derived_count_leg(tmp_path, capsys):
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "scorecard", "--status", "pass", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    # The scorecard job delegates to a reusable workflow whose internals
    # the caller cannot read; the fixed 0 with the status leg carrying the
    # outcome is the honest reading, never a pasted non-zero constant.
    assert record["language_count"] == 0


def test_stale_has_no_derived_count_leg(tmp_path, capsys):
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "stale", "--status", "fail", "--workflows-dir", str(workflows)]
    ) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] == 0
    assert record["status"] == "fail"


def test_a_matrix_present_does_not_leak_into_the_non_codeql_arms(tmp_path, capsys):
    # The derivation is keyed on the job arm, not on the tree: a codeql.yml
    # matrix sitting in the same directory must not turn the scorecard or
    # stale arm's count leg into a derived number.
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "stale", "--status", "pass", "--workflows-dir", str(workflows)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["language_count"] == 0


# ── the record's shape and the status polarity ──


def test_the_record_carries_the_fixed_key_set(tmp_path, capsys):
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        ["--job", "codeql", "--status", "fail", "--workflows-dir", str(workflows)]
    ) == 1
    record = _record_line(capsys.readouterr().out)
    assert set(record) == {
        "job",
        "status",
        "language_count",
        "overall_status",
    }
    assert record["overall_status"] == record["status"]


def test_an_unknown_status_emits_the_record_then_exits_nonzero(capsys):
    # The absent-measurement polarity: an unset or unknown outcome never
    # reads as a pass, in the record or in the exit contract (the drift
    # guard; the workflow caller always passes a real outcome).
    assert _mod.main(["--job", "scorecard", "--status", "unknown"]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["status"] == "unknown"
    assert record["overall_status"] == "unknown"


def test_the_step_summary_table_renders_the_job_label(capsys, monkeypatch):
    # Neutralise $GITHUB_STEP_SUMMARY so the module prints to stdout, the
    # test_lint_summary convention: the runner sets the variable in every
    # Actions step, so without this the table lands in the step-summary
    # file and the stdout assertion fails only in CI (PR #1384's red).
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    assert _mod.main(["--job", "scorecard", "--status", "pass"]) == 0
    out = capsys.readouterr().out
    assert "### OpenSSF Scorecard Summary" in out
    assert "| Status | pass |" in out


def test_the_step_summary_table_escapes_a_hostile_job_fallback(capsys):
    # md_escape routes through every string leg even though the CLI choices
    # bound the job today: a caller-built record with an unknown job must
    # render inert table content, not break out of the table.
    hostile = "evil`|[x](https://evil.example)"
    rendered = _mod.format_step_summary_markdown(
        _mod.build_summary_record(hostile, "pass", 0)
    )
    assert "evil`|[x]" not in rendered
    assert "&#96;" in rendered


# ── the env-default and CLI-surface arms ──


def test_an_env_sourced_typo_status_is_refused(monkeypatch):
    # argparse applies choices only to CLI-supplied values; a default
    # sourced from JOB_STATUS bypasses the check, so the re-validation
    # guard must refuse it exactly as a bad CLI value does (code 2).
    monkeypatch.setenv("JOB_STATUS", "succes")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "codeql"])
    assert excinfo.value.code == 2


def test_an_env_sourced_typo_job_is_refused(monkeypatch):
    # Issue #1407: --job's default is env-sourced (JOB_NAME), so
    # argparse's choices check never sees a typo'd env value; without
    # the guard the typo reached the JOB_SPECS lookup and crashed with
    # a raw KeyError instead of argparse's clean code-2 refusal.
    monkeypatch.setenv("JOB_NAME", "codefq")  # typo'd value
    monkeypatch.setenv("JOB_STATUS", "pass")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main([])
    assert excinfo.value.code == 2


def test_the_documented_unknown_job_default_is_refused_not_crashed(monkeypatch):
    # The same guard must also cover the no-flag no-env path: --job's
    # documented default is the literal "unknown", which is not a
    # JOB_SPECS key. Before #1407 this path died with KeyError:
    # 'unknown' and exit 1; it must refuse with argparse's standard
    # exit 2.
    monkeypatch.setenv("JOB_STATUS", "pass")
    monkeypatch.delenv("JOB_NAME", raising=False)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main([])
    assert excinfo.value.code == 2


def test_an_env_sourced_valid_status_flows_through(monkeypatch, capsys):
    monkeypatch.setenv("JOB_STATUS", "fail")
    monkeypatch.setenv("JOB_NAME", "stale")
    assert _mod.main([]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["job"] == "stale"
    assert record["status"] == "fail"


def test_the_env_default_job_names_read_the_env(monkeypatch, capsys):
    monkeypatch.setenv("JOB_NAME", "scorecard")
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["job"] == "scorecard"


def test_the_real_cli_emits_the_record_line(tmp_path):
    workflows = _make_workflows(tmp_path)
    proc = subprocess.run(
        [
            sys.executable,
            SCRIPT,
            "--job",
            "codeql",
            "--status",
            "pass",
            "--workflows-dir",
            str(workflows),
        ],
        capture_output=True,
        text=True,
        env={**os.environ, "GITHUB_STEP_SUMMARY": ""},
    )
    assert proc.returncode == 0
    assert f"{_mod.SUMMARY_PREFIX} " in proc.stdout
    assert '"language_count": 3' in proc.stdout


def test_github_step_summary_writes_the_table(tmp_path, monkeypatch):
    # write_step_summary's contract: the table goes to the file when
    # GITHUB_STEP_SUMMARY is set, not to stdout alongside the record.
    summary_path = tmp_path / "step-summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
    workflows = _make_workflows(tmp_path)
    assert _mod.main(
        [
            "--job",
            "stale",
            "--status",
            "pass",
            "--workflows-dir",
            str(workflows),
        ]
    ) == 0
    table = summary_path.read_text(encoding="utf-8")
    assert "### Stale Issues Summary" in table


def test_runpy_module_guard_is_covered():
    # The 100% gate counts the ``if __name__ == "__main__":`` guard's body
    # (the subprocess test runs a fresh interpreter, which coverage does
    # not see): execute the module as __main__ the runpy way so the guard's
    # exit path is exercised in-process too.
    with pytest.raises(SystemExit) as excinfo:
        runpy.run_path(SCRIPT, run_name="__main__")
    # No CLI args: the env-default JOB_NAME reads "unknown", which is
    # outside the --job choices, so argparse's code-2 refusal fires from
    # under the module guard (the honest refusal, never a silent default).
    assert excinfo.value.code == 2
