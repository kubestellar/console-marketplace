"""Unit tests for ``scripts/node_unit_summary.py``.

Covers the CI-observability summary script for the node-test arm of
``python-unit-tests.yml`` (the telemetry finding folded into the triage
tracker; the same gap class as fuzz.yml #597, validate-json.yml #621, the
unit-test workflows #636, render-smoke #1089, auto-qa #1110,
registry-drift #1112, the lint workflows #1376, the scan workflows #1391
and the monitor pair #1428 - SLO 9's node arm). The script reads the node
step's own TAP summary lines and the step outcome; these tests exercise it
against synthetic TAP outputs, the env-default re-validation arm, and the
exit contract's polarity rules. The main() tests run in-process (the
``lint_summary`` style) so the repo's 100% coverage gate sees the whole
script, plus subprocess tests that pin the real CLI surface.
"""
from __future__ import annotations

import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

from scripts import node_unit_summary as _mod

SCRIPT = os.path.normpath(
    os.path.join(os.path.dirname(__file__), "..", "scripts", "node_unit_summary.py")
)


def _write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def _record_line(stdout: str) -> dict:
    for line in stdout.splitlines():
        if line.startswith(f"{_mod.SUMMARY_PREFIX} "):
            return json.loads(line[len(_mod.SUMMARY_PREFIX) + 1 :])
    raise AssertionError(f"no {_mod.SUMMARY_PREFIX} line in stdout: {stdout!r}")


GREEN_TAP = """TAP version 13
# Subtest: first passing suite
ok 1 - first passing suite
# Subtest: second passing suite
ok 2 - second passing suite
1..2
# tests 421
# suites 0
# pass 421
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3849.19
"""

RED_TAP = """TAP version 13
# Subtest: a passing suite
ok 1 - a passing suite
# Subtest: a failing suite
not ok 2 - a failing suite
1..2
# tests 421
# pass 420
# fail 1
# cancelled 0
# skipped 0
# todo 0
"""


# ── the derived count legs ──


def test_a_green_tap_file_yields_the_real_counts(tmp_path, capsys):
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    assert _mod.main(["--status", "pass", "--tap-file", str(tap)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == 421
    assert record["tests_passed"] == 421
    assert record["tests_failed"] == 0
    assert record["tests_skipped"] == 0


def test_a_red_tap_file_yields_the_real_counts(tmp_path, capsys):
    tap = tmp_path / "node-tap.log"
    _write(tap, RED_TAP)
    # a red run records the fail status and still emits the line, exit 1
    assert _mod.main(["--status", "fail", "--tap-file", str(tap)]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == 421
    assert record["tests_passed"] == 420
    assert record["tests_failed"] == 1
    assert record["tests_skipped"] == 0


def test_stdin_is_read_when_no_tap_file_is_named(capsys, monkeypatch):
    monkeypatch.setattr(sys, "stdin", __import__("io").StringIO(GREEN_TAP))
    assert _mod.main(["--status", "pass"]) == 0
    assert _record_line(capsys.readouterr().out)["tests_total"] == 421


def test_a_per_test_line_cannot_pose_as_a_summary_count(capsys, monkeypatch):
    # Node prints ``# ok 5 - name`` directives and per-test lines; only the
    # exact ``# <key> <digits>`` summary shape may update a count leg, so a
    # test named "pass 400 things" inside a directive line cannot.
    tap = (
        "TAP version 13\n"
        "ok 1 - counts pass 400 things\n"
        "# tests 2\n"
        "# pass 2\n"
        "# fail 0\n"
    )
    monkeypatch.setattr(sys, "stdin", __import__("io").StringIO(tap))
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == 2
    assert record["tests_passed"] == 2
    assert record["tests_failed"] == 0


def test_a_non_digit_remainder_leaves_the_leg_unknown(capsys, monkeypatch):
    # A comment line like ``# fail safe check`` is not the summary line; the
    # leg must stay unknown rather than misread.
    tap = "# tests 3\n# pass 3\n# fail safe check happens later\n"
    monkeypatch.setattr(sys, "stdin", __import__("io").StringIO(tap))
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == 3
    assert record["tests_passed"] == 3
    assert record["tests_failed"] == "unknown"


def test_a_digit_lookalike_remainder_leaves_the_leg_unknown(capsys, monkeypatch):
    # str.isdigit() admits Unicode digit characters int() refuses (a
    # superscript two), so the gate must be isdecimal (whose grammar is
    # exactly int()'s decimal digits): a lookalike remainder leaves the
    # leg at its unknown default instead of crashing the parse before
    # the record is emitted.
    tap = "# tests 3\n# pass 3\n# fail ²\n"
    monkeypatch.setattr(sys, "stdin", __import__("io").StringIO(tap))
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == 3
    assert record["tests_passed"] == 3
    assert record["tests_failed"] == "unknown"


def test_an_overlong_digit_remainder_leaves_the_leg_unknown(capsys, monkeypatch):
    # CPython caps int() string conversion at 4300 digits by default
    # (sys.set_int_max_str_digits), so an isdecimal-true remainder longer
    # than that still raises ValueError from int() - the third
    # crash-before-emit shape, the #1455 review's residual case. A count
    # of 4301 digits cannot be a real node count (the suite is hundreds
    # of tests), so the length bound maps the leg to its unknown default
    # like any other non-count remainder, and the record still emits.
    huge = "9" * (_mod.MAX_COUNT_DIGITS + 1)
    tap = f"# tests {huge}\n# pass 1\n"
    monkeypatch.setattr(sys, "stdin", __import__("io").StringIO(tap))
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == "unknown"
    assert record["tests_passed"] == 1


def test_a_digit_run_at_the_bound_still_converts(capsys, monkeypatch):
    # The bound is the exact int() limit CPython carries (4300 digits
    # convert; 4301 refuse), so the parser must not clip one short of
    # it: a remainder at MAX_COUNT_DIGITS is a real conversion, keeping
    # the bound honest as "int()'s own limit" rather than an arbitrary
    # smaller number.
    at_bound = "7" * _mod.MAX_COUNT_DIGITS
    tap = f"# tests {at_bound}\n# pass 1\n"
    monkeypatch.setattr(sys, "stdin", __import__("io").StringIO(tap))
    assert _mod.main(["--status", "pass"]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == int(at_bound)
    assert record["tests_passed"] == 1


def test_a_missing_tap_input_maps_every_leg_unknown_never_zero(capsys, monkeypatch):
    # The absent-measurement rule: no TAP text at all (the workflow half is
    # not wired yet, so nothing was captured) must not read as a clean
    # zero-count run.
    monkeypatch.setattr(sys, "stdin", __import__("io").StringIO(""))
    assert _mod.main(["--status", "unknown"]) == 1
    record = _record_line(capsys.readouterr().out)
    for leg in ("tests_total", "tests_passed", "tests_failed", "tests_skipped"):
        assert record[leg] == "unknown"


def test_a_tap_without_one_summary_line_leaves_only_that_leg_unknown(
    tmp_path, capsys
):
    # Node prints ``# skipped`` on every current run, but an older runner or
    # a filtered log may drop one line; the dropped leg alone goes unknown
    # while the present legs stay measured.
    tap = tmp_path / "node-tap.log"
    _write(tap, "# tests 9\n# pass 9\n# fail 0\n")
    assert _mod.main(["--status", "pass", "--tap-file", str(tap)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == 9
    assert record["tests_passed"] == 9
    assert record["tests_failed"] == 0
    assert record["tests_skipped"] == "unknown"


def test_an_unreadable_tap_file_maps_every_leg_unknown_never_zero(
    tmp_path, capsys
):
    # The honest-unreadable fallback: a missing file path leaves every count
    # unknown with the status leg carrying any outcome, so an unreadable
    # read can never pair with a pass to fake a measured clean run.
    missing = tmp_path / "does-not-exist.log"
    assert _mod.main(["--status", "pass", "--tap-file", str(missing)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == "unknown"
    assert record["status"] == "pass"


def test_a_non_utf8_tap_file_maps_every_leg_unknown_never_zero(
    tmp_path, capsys
):
    # The parked wiring spec pipes the node step's combined stdout+stderr
    # into the TAP file, so binary output on stderr (or a killed step
    # leaving a partial multibyte sequence) produces a file that is
    # present but not valid UTF-8: reading it raises UnicodeDecodeError
    # (a ValueError subclass, NOT an OSError), and the fallback must
    # still emit the record with every count unknown rather than crash
    # before the grep-able line (emit-before-exit).
    binary = tmp_path / "binary-tap.log"
    binary.write_bytes(b"\xff\xfe not utf-8")
    assert _mod.main(["--status", "pass", "--tap-file", str(binary)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_total"] == "unknown"
    assert record["tests_passed"] == "unknown"
    assert record["tests_failed"] == "unknown"
    assert record["tests_skipped"] == "unknown"
    assert record["status"] == "pass"


def test_a_duplicate_summary_line_uses_the_last_one(tmp_path, capsys):
    # If a log concatenates two runs (a retry), the LAST summary block is
    # the retry's verdict; first-wins would record the superseded run.
    tap = tmp_path / "node-tap.log"
    _write(tap, "# tests 5\n# pass 3\n# fail 2\n# tests 5\n# pass 5\n# fail 0\n")
    assert _mod.main(["--status", "pass", "--tap-file", str(tap)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == 5
    assert record["tests_failed"] == 0


# ── the record shape ──


def test_the_record_carries_the_documented_fixed_keys(tmp_path, capsys):
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    assert _mod.main(["--status", "pass", "--tap-file", str(tap)]) == 0
    record = _record_line(capsys.readouterr().out)
    assert set(record) == {
        "job",
        "status",
        "tests_total",
        "tests_passed",
        "tests_failed",
        "tests_skipped",
        "overall_status",
    }
    assert record["job"] == "node-unit"
    assert record["overall_status"] == "pass"
    assert isinstance(record["tests_total"], int)


def test_the_record_line_is_single_line_and_emits_before_the_table(tmp_path, capsys):
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    assert _mod.main(["--status", "pass", "--tap-file", str(tap)]) == 0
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
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    assert _mod.main(["--status", "pass", "--tap-file", str(tap)]) == 0
    assert "### Node Unit Tests Summary" in capsys.readouterr().out


def test_the_table_escapes_markdown_metacharacters():
    # md_escape is the render-boundary rule (#1178): the job and status
    # legs are fixed enums today, but the table writer must still route
    # any string leg through the escaper so a future key cannot break
    # out of the table.
    record = {
        "job": "a|b`c",
        "status": "pass",
        "tests_total": 1,
        "tests_passed": 1,
        "tests_failed": 0,
        "tests_skipped": 0,
        "overall_status": "pass",
    }
    rendered = _mod.format_step_summary_markdown(record)
    assert "a\\|b&#96;c" in rendered


# ── the status validation and polarity rules ──


def test_an_env_sourced_typo_status_is_refused(tmp_path, monkeypatch):
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    monkeypatch.setenv("NODE_UNIT_STATUS", "failed")  # typo'd value
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--tap-file", str(tap)])
    assert excinfo.value.code == 2


def test_an_env_sourced_typo_job_is_refused(tmp_path, monkeypatch):
    # The --job leg's default is env-sourced (JOB), so argparse's choices
    # check never sees a typo'd env value; without the choices-bounded
    # CLI the typo must still refuse cleanly (issue #1407's class).
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    monkeypatch.setenv("JOB", "nodeunit")  # typo'd value
    monkeypatch.setenv("NODE_UNIT_STATUS", "pass")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--tap-file", str(tap)])
    assert excinfo.value.code == 2


def test_the_env_default_status_is_used_when_the_flag_is_absent(tmp_path, capsys, monkeypatch):
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    monkeypatch.setenv("NODE_UNIT_STATUS", "fail")
    assert _mod.main(["--tap-file", str(tap)]) == 1
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_an_unknown_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The absent-measurement rule: the record is emitted first
    # (grep-able), then the exit status carries the verdict, so an
    # unmeasured leg can never read as a green step.
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    assert _mod.main(["--status", "unknown", "--tap-file", str(tap)]) == 1
    record = _record_line(capsys.readouterr().out)
    assert record["status"] == "unknown"
    assert record["overall_status"] == "unknown"


def test_a_fail_status_emits_the_record_then_exits_nonzero(tmp_path, capsys):
    # The emit-before-exit contract: a red node-test run still leaves the
    # grep-able line.
    tap = tmp_path / "node-tap.log"
    _write(tap, RED_TAP)
    assert _mod.main(["--status", "fail", "--tap-file", str(tap)]) == 1
    assert _record_line(capsys.readouterr().out)["status"] == "fail"


def test_a_pass_status_exits_zero(tmp_path, capsys):
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    assert _mod.main(["--status", "pass", "--tap-file", str(tap)]) == 0


def test_an_unknown_job_is_refused_by_argparse(tmp_path):
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "python", "--tap-file", str(tap)])
    assert excinfo.value.code == 2


# ── the $GITHUB_STEP_SUMMARY writer ──


def test_the_table_lands_in_the_step_summary_file_when_set(tmp_path, capsys, monkeypatch):
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    summary_path = tmp_path / "step_summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
    assert _mod.main(["--status", "pass", "--tap-file", str(tap)]) == 0
    out = capsys.readouterr().out
    # The record line goes to stdout only; the table goes to the file only
    # (the shared writer's contract).
    assert _mod.SUMMARY_PREFIX in out
    assert "### Node Unit Tests Summary" not in out
    assert "### Node Unit Tests Summary" in summary_path.read_text(encoding="utf-8")


# ── the pure helpers ──


def test_build_summary_record_shapes_the_fixed_keys():
    record = _mod.build_summary_record(
        "node-unit", "fail", {"tests_total": 9, "tests_passed": 8, "tests_failed": 1, "tests_skipped": 0}
    )
    assert record == {
        "job": "node-unit",
        "status": "fail",
        "tests_total": 9,
        "tests_passed": 8,
        "tests_failed": 1,
        "tests_skipped": 0,
        "overall_status": "fail",
    }


def test_parse_tap_counts_on_the_real_green_shape():
    # The parser's target shape is the exact block node prints (from run
    # 50256932539's step log, 2026-12-18): anchored against drift in the
    # parser, not a pasted expectation of the suite's size.
    counts = _mod.parse_tap_counts(
        "# tests 421\n# suites 0\n# pass 421\n# fail 0\n# cancelled 0\n"
        "# skipped 0\n# todo 0\n# duration_ms 3849.19\n"
    )
    assert counts == {
        "tests_total": 421,
        "tests_passed": 421,
        "tests_failed": 0,
        "tests_skipped": 0,
    }


def test_main_guard_runs_script(tmp_path, monkeypatch):
    tap = tmp_path / "node-tap.log"
    _write(tap, GREEN_TAP)
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    monkeypatch.setattr(
        sys,
        "argv",
        ["node_unit_summary.py", "--status", "pass", "--tap-file", str(tap)],
    )
    with pytest.raises(SystemExit) as excinfo:
        runpy.run_path(SCRIPT, run_name="__main__")
    assert excinfo.value.code == 0


# ── the real CLI surface (subprocess) ──


def test_the_cli_runs_end_to_end_with_a_tap_file(tmp_path):
    tap = tmp_path / "node-tap.log"
    _write(tap, RED_TAP)
    result = subprocess.run(
        [sys.executable, SCRIPT, "--status", "fail", "--tap-file", str(tap)],
        capture_output=True,
        text=True,
        env={**os.environ, "GITHUB_STEP_SUMMARY": ""},
    )
    assert result.returncode == 1
    record = _record_line(result.stdout)
    assert record["status"] == "fail"
    assert record["tests_failed"] == 1


def test_the_cli_reads_stdin_when_no_tap_file_is_named(tmp_path):
    result = subprocess.run(
        [sys.executable, SCRIPT, "--status", "pass"],
        input=GREEN_TAP,
        capture_output=True,
        text=True,
        env={**os.environ, "GITHUB_STEP_SUMMARY": ""},
    )
    assert result.returncode == 0
    assert _record_line(result.stdout)["tests_total"] == 421
