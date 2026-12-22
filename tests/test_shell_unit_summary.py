"""Unit tests for ``scripts/shell_unit_summary.py``.

Covers the CI-observability summary script for the shell unit-test arm of
the record family (issue #1487; the same gap class as fuzz.yml #597,
validate-json.yml #621, the unit-test workflows #636, render-smoke #1089,
auto-qa #1110, registry-drift #1112, the lint workflows #1376, the scan
workflows #1391, the monitor pair #1428 and the node arm's script half -
SLO 9's fourth arm). The script reads a shell suite's own captured output
and the run outcome; these tests exercise it against the two runner
verdict-line grammars, the env-default re-validation arm, and the exit
contract's polarity rules. The main() tests run in-process (the
``lint_summary`` style) so the repo's 100% coverage gate sees the whole
script, plus subprocess tests that pin the real CLI surface.
"""
from __future__ import annotations

import io
import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

from scripts import shell_unit_summary as _mod

SCRIPT = os.path.normpath(
    os.path.join(os.path.dirname(__file__), "..", "scripts", "shell_unit_summary.py")
)


def _write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def _record_line(stdout: str) -> dict:
    for line in stdout.splitlines():
        if line.startswith(f"{_mod.SUMMARY_PREFIX} "):
            return json.loads(line[len(_mod.SUMMARY_PREFIX) + 1 :])
    raise AssertionError(f"no {_mod.SUMMARY_PREFIX} line in stdout: {stdout!r}")


# The patrol and card-coverage runners' own tail (run 51068061326's step
# log, 2026-12-22), verbatim around the verdict line.
PATROL_TAIL = """  ok stuck-queued warn-on-stderr keeps stdout exactly the count line

===================================
PASS: 714   FAIL: 0
"""

# The branch-protection runner's own tail (same run's step log).
BRANCH_TAIL = """  ✓ missing policy file fails closed under --dry-run

Results: 5 passed, 0 failed
"""


# ── the derived count legs ──


def test_a_green_patrol_tail_yields_the_real_counts(tmp_path, capsys):
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    assert _mod.main(["--status", "pass", "--suite-log", str(log)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["job"] == "startup-failure-patrol"
    assert record["assertions_total"] == 714
    assert record["assertions_passed"] == 714
    assert record["assertions_failed"] == 0


def test_a_green_branch_protection_tail_yields_the_real_counts(tmp_path, capsys):
    log = tmp_path / "branch-output.log"
    _write(log, BRANCH_TAIL)
    assert _mod.main(
        ["--status", "pass", "--job", "apply-branch-protection", "--suite-log", str(log)]
    ) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["job"] == "apply-branch-protection"
    assert record["assertions_total"] == 5
    assert record["assertions_passed"] == 5
    assert record["assertions_failed"] == 0


def test_a_mixed_verdict_tail_yields_both_counts_and_their_sum(tmp_path, capsys):
    log = tmp_path / "mixed.log"
    _write(log, "===================================\nPASS: 37   FAIL: 2\n")
    assert _mod.main(["--status", "fail", "--job", "card-test-coverage", "--suite-log", str(log)]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_passed"] == 37
    assert record["assertions_failed"] == 2
    assert record["assertions_total"] == 39


def test_stdin_is_read_when_no_suite_log_is_named(capsys, monkeypatch):
    monkeypatch.setattr(sys, "stdin", io.StringIO(PATROL_TAIL))
    assert _mod.main(["--status", "pass"]) == 0
    assert _record_line(capsys.readouterr().out)["assertions_total"] == 714


def test_a_progress_line_cannot_pose_as_the_verdict_line(capsys, monkeypatch):
    # The runners print "PASS" and "FAIL" inside assertion names and
    # failure lists ("  FAIL case - reason"); only the two anchored
    # verdict-line grammars may set the count legs, so a per-assertion
    # line cannot (the node sibling's per-test-line arm).
    log = (
        "  ok badge-ratchet at-baseline exit\n"
        "  FAIL stuck-queued missing-env exit - rc=0\n"
        "===================================\n"
        "PASS: 3   FAIL: 1\n"
    )
    monkeypatch.setattr(sys, "stdin", io.StringIO(log))
    assert _mod.main(["--status", "fail"]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_passed"] == 3
    assert record["assertions_failed"] == 1


def test_a_nested_results_word_cannot_pose_as_the_verdict_line(capsys, monkeypatch):
    # The branch-protection grammar anchors on the literal "Results:"
    # label at line start, so a test name or diagnostic containing the
    # word "Results" mid-line cannot match.
    log = (
        "  ✓ default: calls gh\n"
        "  ✗ case - missing Results: in output\n"
        "Results: 2 passed, 1 failed\n"
    )
    monkeypatch.setattr(sys, "stdin", io.StringIO(log))
    assert _mod.main(["--status", "fail", "--job", "apply-branch-protection"]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_passed"] == 2
    assert record["assertions_failed"] == 1


def test_a_digit_lookalike_count_refuses_the_whole_line(capsys, monkeypatch):
    # The verdict line is ONE grammar unit carrying both counts, so a
    # digit lookalike in either count (a superscript two, which
    # str.isdigit() admits but int() refuses) refuses the whole line -
    # both legs unknown, never a half-measured line - instead of
    # crashing the parse before the record is emitted. The anchored
    # ASCII grammar cannot match the lookalike, so the line simply is
    # not a verdict line.
    log = "PASS: ²   FAIL: 0\n"
    monkeypatch.setattr(sys, "stdin", io.StringIO(log))
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_passed"] == "unknown"
    assert record["assertions_failed"] == "unknown"
    assert record["assertions_total"] == "unknown"


def test_an_overlong_digit_count_leaves_the_leg_unknown(capsys, monkeypatch):
    # CPython caps int() string conversion at 4300 digits by default
    # (sys.set_int_max_str_digits), so an isdecimal-true count longer
    # than that still raises ValueError from int() - the
    # crash-before-emit shape the #1455 review found on the sibling
    # scripts. A count of 4301 digits cannot be a real suite count (the
    # whole battery is hundreds of assertions), so the length bound maps
    # the leg to its unknown default and the record still emits.
    huge = "9" * (_mod.MAX_COUNT_DIGITS + 1)
    log = f"PASS: {huge}   FAIL: 0\n"
    monkeypatch.setattr(sys, "stdin", io.StringIO(log))
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_passed"] == "unknown"
    assert record["assertions_failed"] == 0


def test_a_digit_run_at_the_bound_still_converts(capsys, monkeypatch):
    # The bound is the exact int() limit CPython carries (4300 digits
    # convert; 4301 refuse), so the parser must not clip one short of
    # it: a count at MAX_COUNT_DIGITS is a real conversion, keeping the
    # bound honest as "int()'s own limit" rather than an arbitrary
    # smaller number.
    at_bound = "7" * _mod.MAX_COUNT_DIGITS
    log = f"PASS: {at_bound}   FAIL: 0\n"
    monkeypatch.setattr(sys, "stdin", io.StringIO(log))
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_passed"] == int(at_bound)


def test_a_missing_suite_input_maps_every_leg_unknown_never_zero(
    capsys, monkeypatch
):
    # The absent-measurement rule: no output at all must not read as a
    # clean zero-assertion run.
    monkeypatch.setattr(sys, "stdin", io.StringIO(""))
    assert _mod.main(["--status", "unknown"]) == 1
    record = _record_line(capsys.readouterr().out)
    for leg in ("assertions_total", "assertions_passed", "assertions_failed"):
        assert record[leg] == "unknown"


def test_a_one_leg_unknown_total_stays_unknown(capsys, monkeypatch):
    # The total is derived, never fabricated: an unmeasured count pair
    # (a refused verdict line) cannot honestly stand in for the whole
    # suite's assertion count, so the total stays unknown with them.
    log = "PASS: ²   FAIL: 0\n"
    monkeypatch.setattr(sys, "stdin", io.StringIO(log))
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_total"] == "unknown"
    assert record["assertions_failed"] == "unknown"


def test_an_unreadable_suite_log_maps_every_leg_unknown_never_zero(
    tmp_path, capsys
):
    # The honest-unreadable fallback: a missing file path leaves every
    # count unknown with the status leg carrying any outcome, so an
    # unreadable read can never pair with a pass to fake a measured
    # clean run.
    missing = tmp_path / "does-not-exist.log"
    assert _mod.main(["--status", "pass", "--suite-log", str(missing)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_total"] == "unknown"
    assert record["status"] == "pass"


def test_a_non_utf8_suite_log_maps_every_leg_unknown_never_zero(
    tmp_path, capsys
):
    # The runner tail captures the suite's combined stdout+stderr, so
    # binary output on stderr (or a killed run leaving a partial
    # multibyte sequence) produces a file that is present but not valid
    # UTF-8: reading it raises UnicodeDecodeError (a ValueError
    # subclass, NOT an OSError), and the fallback must still emit the
    # record with every count unknown rather than crash before the
    # grep-able line (emit-before-exit).
    binary = tmp_path / "binary-output.log"
    binary.write_bytes(b"\xff\xfe not utf-8")
    assert _mod.main(["--status", "pass", "--suite-log", str(binary)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_total"] == "unknown"
    assert record["assertions_passed"] == "unknown"
    assert record["assertions_failed"] == "unknown"
    assert record["status"] == "pass"


def test_a_duplicate_verdict_line_uses_the_last_one(tmp_path, capsys):
    # If a log concatenates two runs (a retry), the LAST verdict line is
    # the retry's verdict; first-wins would record the superseded run.
    log = tmp_path / "retry.log"
    _write(
        log,
        "PASS: 3   FAIL: 1\n===================================\nPASS: 4   FAIL: 0\n",
    )
    assert _mod.main(["--status", "pass", "--suite-log", str(log)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["assertions_passed"] == 4
    assert record["assertions_failed"] == 0


# ── the record shape ──


def test_the_record_carries_the_documented_fixed_keys(tmp_path, capsys):
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    assert _mod.main(["--status", "pass", "--suite-log", str(log)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert set(record) == {
        "job",
        "status",
        "assertions_total",
        "assertions_passed",
        "assertions_failed",
        "overall_status",
    }
    assert record["job"] == "startup-failure-patrol"
    assert record["overall_status"] == "pass"
    assert isinstance(record["assertions_total"], int)


def test_the_record_line_is_single_line_and_emits_before_the_table(tmp_path, capsys):
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    assert _mod.main(["--status", "pass", "--suite-log", str(log)]) == 0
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
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    assert _mod.main(["--status", "pass", "--suite-log", str(log)]) == 0
    assert "### Startup Failure Patrol Shell Unit Tests Summary" in capsys.readouterr().out


def test_the_table_escapes_markdown_metacharacters():
    # md_escape is the render-boundary rule (#1178): the job and status
    # legs are fixed enums today, but the table writer must still route
    # any string leg through the escaper so a future key cannot break
    # out of the table.
    record = {
        "job": "a|b`c",
        "status": "pass",
        "assertions_total": 1,
        "assertions_passed": 1,
        "assertions_failed": 0,
        "overall_status": "pass",
    }
    rendered = _mod.format_step_summary_markdown(record)
    assert "a\\|b&#96;c" in rendered


# ── the status validation and polarity rules ──


def test_an_env_sourced_typo_status_is_refused(tmp_path, monkeypatch):
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    monkeypatch.setenv("SHELL_UNIT_STATUS", "failed")  # typo'd value
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--suite-log", str(log)])
    assert excinfo.value.code == 2


def test_an_env_sourced_typo_job_is_refused(tmp_path, monkeypatch):
    # The --job leg's default is env-sourced (JOB), so argparse's choices
    # check never sees a typo'd env value; without the choices-bounded
    # CLI the typo must still refuse cleanly (issue #1407's class).
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    monkeypatch.setenv("JOB", "patrol")  # typo'd value
    monkeypatch.setenv("SHELL_UNIT_STATUS", "pass")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--suite-log", str(log)])
    assert excinfo.value.code == 2


def test_the_env_default_status_is_used_when_the_flag_is_absent(tmp_path, capsys, monkeypatch):
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    monkeypatch.setenv("SHELL_UNIT_STATUS", "fail")
    assert _mod.main(["--suite-log", str(log)]) == 1
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_an_unknown_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The absent-measurement rule: the record is emitted first
    # (grep-able), then the exit status carries the verdict, so an
    # unmeasured leg can never read as a green step.
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    assert _mod.main(["--status", "unknown", "--suite-log", str(log)]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["status"] == "unknown"
    assert record["overall_status"] == "unknown"


def test_a_fail_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The emit-before-exit contract: a red shell run still leaves the
    # grep-able line.
    log = tmp_path / "red.log"
    _write(log, "PASS: 713   FAIL: 1\n")
    assert _mod.main(["--status", "fail", "--suite-log", str(log)]) == 1
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_a_pass_status_exits_zero(tmp_path, capsys):
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    assert _mod.main(["--status", "pass", "--suite-log", str(log)]) == 0


def test_an_unknown_job_is_refused_by_argparse(tmp_path):
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "python", "--suite-log", str(log)])
    assert excinfo.value.code == 2


# ── the $GITHUB_STEP_SUMMARY writer ──


def test_the_table_lands_in_the_step_summary_file_when_set(tmp_path, capsys, monkeypatch):
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    summary_path = tmp_path / "step_summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
    assert _mod.main(["--status", "pass", "--suite-log", str(log)]) == 0
    out = capsys.readouterr().out
    # The record line goes to stdout only; the table goes to the file only
    # (the shared writer's contract).
    assert _mod.SUMMARY_PREFIX in out
    assert "### Startup Failure Patrol Shell Unit Tests Summary" not in out
    assert "### Startup Failure Patrol Shell Unit Tests Summary" in summary_path.read_text(encoding="utf-8")


# ── the pure helpers ──


def test_build_summary_record_shapes_the_fixed_keys():
    record = _mod.build_summary_record(
        "card-test-coverage",
        "fail",
        {"assertions_total": 39, "assertions_passed": 37, "assertions_failed": 2},
    )
    assert record == {
        "job": "card-test-coverage",
        "status": "fail",
        "assertions_total": 39,
        "assertions_passed": 37,
        "assertions_failed": 2,
        "overall_status": "fail",
    }


def test_parse_suite_counts_on_the_real_green_shape():
    # The parser's target shape is the exact line the patrol runner
    # prints (from run 51068061326's step log, 2026-12-22): anchored
    # against drift in the parser, not a pasted expectation of the
    # suite's size.
    counts = _mod.parse_suite_counts(PATROL_TAIL)
    assert counts == {
        "assertions_total": 714,
        "assertions_passed": 714,
        "assertions_failed": 0,
    }


def test_main_guard_runs_script(tmp_path, monkeypatch):
    log = tmp_path / "patrol-output.log"
    _write(log, PATROL_TAIL)
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    monkeypatch.setattr(
        sys,
        "argv",
        ["shell_unit_summary.py", "--status", "pass", "--suite-log", str(log)],
    )
    with pytest.raises(SystemExit) as excinfo:
        runpy.run_path(SCRIPT, run_name="__main__")
    assert excinfo.value.code == 0


# ── the real CLI surface (subprocess) ──


def test_the_cli_runs_end_to_end_with_a_suite_log(tmp_path):
    log = tmp_path / "red.log"
    _write(log, "PASS: 713   FAIL: 1\n")
    result = subprocess.run(
        [sys.executable, SCRIPT, "--status", "fail", "--suite-log", str(log)],
        capture_output=True,
        text=True,
        env={**os.environ, "GITHUB_STEP_SUMMARY": ""},
    )
    assert result.returncode == 1
    record = _record_line(result.stdout)
    assert record["status"] == "fail"
    assert record["assertions_failed"] == 1


def test_the_cli_reads_stdin_when_no_suite_log_is_named(tmp_path):
    result = subprocess.run(
        [sys.executable, SCRIPT, "--status", "pass"],
        input=PATROL_TAIL,
        capture_output=True,
        text=True,
        env={**os.environ, "GITHUB_STEP_SUMMARY": ""},
    )
    assert result.returncode == 0
    assert _record_line(result.stdout)["assertions_total"] == 714
