"""Unit tests for ``scripts/ts_unit_summary.py``.

Covers the CI-observability summary script for the vitest arm of
``ts-unit-tests.yml`` (the zero-parse defect finding: the workflow's own
anchored greps fail on vitest's ANSI-colored summary lines, so the
record's count legs have read ``0`` on every run since the record landed).
The script reads the vitest step's own captured log and the step outcome;
these tests exercise it against synthetic vitest outputs in both colored
and plain shapes, the env-default re-validation arm, and the exit
contract's polarity rules. The main() tests run in-process so the repo's
100% coverage gate sees the whole script, plus subprocess tests that pin
the real CLI surface.
"""
from __future__ import annotations

import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

from scripts import ts_unit_summary as _mod

SCRIPT = os.path.normpath(
    os.path.join(os.path.dirname(__file__), "..", "scripts", "ts_unit_summary.py")
)

# The exact ANSI bytes vitest writes into the tee'd log on CI (captured
# from run 50295299520's step log): ESC[2m dim label, ESC[1m/ESC[32m
# bold-green count, ESC[39m/ESC[22m/ESC[90m resets. This is the shape the
# workflow's line-anchored grep cannot match - the defect mechanism.
COLORED_GREEN_LOG = (
    "junk before\n"
    "\x1b[2m Test Files \x1b[22m \x1b[1m\x1b[32m81 passed\x1b[39m\x1b[22m\x1b[90m (81)\x1b[39m\n"
    "\x1b[2m      Tests \x1b[22m \x1b[1m\x1b[32m708 passed\x1b[39m\x1b[22m\x1b[90m (708)\x1b[39m\n"
    "   Start at - 12:28:54\n"
)

PLAIN_GREEN_LOG = (
    "junk before\n"
    " Test Files  81 passed (81)\n"
    "      Tests  708 passed (708)\n"
    "   Start at - 12:28:54\n"
)

COLORED_MIXED_LOG = (
    "\x1b[2m Test Files \x1b[22m \x1b[1m\x1b[31m3 failed\x1b[39m | \x1b[1m\x1b[32m78 passed\x1b[39m\x1b[22m\x1b[90m (81)\x1b[39m\n"
    "\x1b[2m      Tests \x1b[22m \x1b[1m\x1b[31m42 failed\x1b[39m | \x1b[1m\x1b[32m666 passed\x1b[39m\x1b[22m\x1b[90m (708)\x1b[39m\n"
)


def _write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def _record_line(stdout: str) -> dict:
    for line in stdout.splitlines():
        if line.startswith(f"{_mod.SUMMARY_PREFIX} "):
            return json.loads(line[len(_mod.SUMMARY_PREFIX) + 1 :])
    raise AssertionError(f"no {_mod.SUMMARY_PREFIX} line in stdout: {stdout!r}")


# ── The colored log parses (the defect mechanism this script closes) ──


def test_the_colored_ci_log_parses_to_the_real_counts(tmp_path, capsys):
    _write(tmp_path / "vitest.log", COLORED_GREEN_LOG)
    rc = _mod.main(["--status", "pass", "--vitest-log", str(tmp_path / "vitest.log")])
    out = capsys.readouterr().out
    record = _record_line(out)
    assert record["tests_passed"] == 708
    assert record["tests_total"] == 708
    assert record["files_passed"] == 81
    assert record["files_total"] == 81
    assert rc == 0


def test_the_plain_log_parses_identically(tmp_path, capsys):
    # A colored and an uncolored log must parse to the same record: the
    # ANSI strip is mechanical, so the record never depends on whether the
    # runner colors its output.
    _write(tmp_path / "vitest.log", PLAIN_GREEN_LOG)
    _mod.main(["--status", "pass", "--vitest-log", str(tmp_path / "vitest.log")])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == 708
    assert record["tests_total"] == 708
    assert record["files_passed"] == 81
    assert record["files_total"] == 81


def test_the_mixed_verdict_line_parses_both_counts(tmp_path, capsys):
    # "Tests  42 failed | 666 passed (708)" - a red run's real shape. The
    # workflow's zero-parse defect hid exactly this: a red run would have
    # read tests_failed 0.
    _write(tmp_path / "vitest.log", COLORED_MIXED_LOG)
    _mod.main(["--status", "fail", "--vitest-log", str(tmp_path / "vitest.log")])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_failed"] == 42
    assert record["tests_passed"] == 666
    assert record["tests_total"] == 708
    assert record["files_passed"] == 78
    assert record["files_total"] == 81


def test_a_failed_only_tests_line_leaves_passed_unknown(capsys, monkeypatch):
    # "Tests  7 failed (7)" - every test failed, no passed token: the
    # passed leg reads unknown (never 0), the failed leg carries the count.
    monkeypatch.setattr(sys, "stdin", _stdin("      Tests  7 failed (7)\n"))
    _mod.main(["--status", "fail"])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_failed"] == 7
    assert record["tests_passed"] == "unknown"
    assert record["tests_total"] == 7


def test_a_failed_only_files_line_leaves_files_passed_unknown(capsys, monkeypatch):
    monkeypatch.setattr(sys, "stdin", _stdin(" Test Files  3 failed (3)\n"))
    _mod.main(["--status", "fail"])
    record = _record_line(capsys.readouterr().out)
    assert record["files_passed"] == "unknown"
    assert record["files_total"] == 3


def test_a_summary_line_without_a_parens_total_leaves_total_unknown(capsys, monkeypatch):
    # "Test Files  81 passed" with no "(81)": only the parenthesized total
    # populates files_total, so it reads unknown - never a fabricated
    # equal-to-passed constant.
    monkeypatch.setattr(sys, "stdin", _stdin(" Test Files  81 passed\n      Tests  708 passed\n"))
    _mod.main(["--status", "pass"])
    record = _record_line(capsys.readouterr().out)
    assert record["files_passed"] == 81
    assert record["files_total"] == "unknown"
    assert record["tests_passed"] == 708
    assert record["tests_total"] == "unknown"


def test_stdin_is_read_when_no_log_file_is_named(capsys, monkeypatch):
    monkeypatch.setattr(sys, "stdin", _stdin(PLAIN_GREEN_LOG))
    _mod.main(["--status", "pass"])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == 708


class _stdin:
    """A minimal stdin stand-in with only read()."""

    def __init__(self, text: str) -> None:
        self._text = text

    def read(self) -> str:
        return self._text


# ── Polarity: absent measurements read unknown, never zero ──


def test_an_empty_log_maps_every_leg_unknown_never_zero(capsys, monkeypatch):
    monkeypatch.setattr(sys, "stdin", _stdin(""))
    _mod.main(["--status", "unknown"])
    record = _record_line(capsys.readouterr().out)
    for key in ("files_total", "files_passed", "tests_total", "tests_passed", "tests_failed"):
        assert record[key] == "unknown", f"{key} must read unknown, not 0"
    assert record["status"] == "unknown"


def test_a_log_without_summary_lines_maps_every_leg_unknown(capsys, monkeypatch):
    monkeypatch.setattr(sys, "stdin", _stdin("only per-file lines\nok 1 - a test\n"))
    _mod.main(["--status", "pass"])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == "unknown"
    assert record["files_passed"] == "unknown"


def test_an_unreadable_log_file_maps_every_leg_unknown(tmp_path, capsys):
    missing = tmp_path / "does-not-exist.log"
    _mod.main(["--status", "fail", "--vitest-log", str(missing)])
    record = _record_line(capsys.readouterr().out)
    for key in ("files_total", "files_passed", "tests_total", "tests_passed", "tests_failed"):
        assert record[key] == "unknown"
    assert record["status"] == "fail"


def test_a_non_utf8_log_file_maps_every_leg_unknown(tmp_path, capsys):
    log = tmp_path / "binary.log"
    log.write_bytes(b"\xff\xfe not utf8 \x00\n")
    _mod.main(["--status", "pass", "--vitest-log", str(log)])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == "unknown"


def test_a_per_test_line_cannot_pose_as_a_summary_count(capsys, monkeypatch):
    # A test file path or test name containing "Tests" must not satisfy
    # the parse; the anchor is the whole line shape, not a substring.
    hostile = "src/Tests  99 passed (99).test.ts ✓\n"
    monkeypatch.setattr(sys, "stdin", _stdin(hostile))
    _mod.main(["--status", "pass"])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == "unknown"


def test_a_digit_lookalike_count_leaves_the_leg_unknown(capsys, monkeypatch):
    # isdecimal, not isdigit: the isdigit grammar admits Unicode digit
    # lookalikes int() refuses (a superscript two), which would crash the
    # parse before the record is emitted.
    hostile = "      Tests  ²⁵ passed (25)\n"
    monkeypatch.setattr(sys, "stdin", _stdin(hostile))
    _mod.main(["--status", "pass"])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == "unknown"


def test_an_overlong_digit_run_leaves_the_leg_unknown(capsys, monkeypatch):
    # CPython caps int() string conversion at 4300 digits by default, so
    # an isdecimal-true remainder longer than that still raises
    # ValueError; the bound maps the leg to unknown instead (the
    # #1455/#1456 sibling's crash-before-emit class).
    hostile = f"      Tests  {'7' * 4301} passed\n"
    monkeypatch.setattr(sys, "stdin", _stdin(hostile))
    _mod.main(["--status", "pass"])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == "unknown"


def test_a_digit_run_at_the_bound_still_converts(capsys, monkeypatch):
    # The bound is honest: exactly 4300 digits converts (int()'s own
    # limit), keeping MAX_COUNT_DIGITS from drifting to a refusal of
    # every count.
    hostile = f"      Tests  {'7' * 4300} passed\n"
    monkeypatch.setattr(sys, "stdin", _stdin(hostile))
    _mod.main(["--status", "pass"])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == int("7" * 4300)


def test_a_duplicate_summary_line_uses_the_last_one(tmp_path, capsys):
    # vitest prints one summary block per run; a retried or watch-mode
    # log would print several, and the last is the final verdict.
    _write(
        tmp_path / "vitest.log",
        " Test Files  1 passed (1)\n      Tests  1 passed (1)\n"
        " Test Files  81 passed (81)\n      Tests  708 passed (708)\n",
    )
    _mod.main(["--status", "pass", "--vitest-log", str(tmp_path / "vitest.log")])
    record = _record_line(capsys.readouterr().out)
    assert record["tests_passed"] == 708


# ── The record's fixed shape and emit order ──


def test_the_record_carries_the_documented_fixed_keys(tmp_path, capsys):
    _write(tmp_path / "vitest.log", PLAIN_GREEN_LOG)
    _mod.main(["--status", "pass", "--vitest-log", str(tmp_path / "vitest.log")])
    record = _record_line(capsys.readouterr().out)
    assert set(record) == {
        "job",
        "status",
        "files_total",
        "files_passed",
        "tests_total",
        "tests_passed",
        "tests_failed",
        "overall_status",
    }


def test_the_record_line_is_single_line_and_emits_before_the_table(tmp_path, capsys, monkeypatch):
    # Neutralise $GITHUB_STEP_SUMMARY so the module prints the table to
    # stdout and the order assertion can run: the runner sets the
    # variable in every Actions step, so without this the table lands in
    # the step-summary file and the StopIteration fails only in CI.
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    _write(tmp_path / "vitest.log", PLAIN_GREEN_LOG)
    _mod.main(["--status", "pass", "--vitest-log", str(tmp_path / "vitest.log")])
    out = capsys.readouterr().out
    lines = out.splitlines()
    prefix_idx = next(
        i for i, line in enumerate(lines) if line.startswith(f"{_mod.SUMMARY_PREFIX} ")
    )
    table_idx = next(i for i, line in enumerate(lines) if line.startswith("### "))
    assert prefix_idx < table_idx
    assert "\n" not in lines[prefix_idx]


# ── The Step Summary table ──


def test_the_step_summary_table_names_the_jobs_label(tmp_path, capsys, monkeypatch):
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    _write(tmp_path / "vitest.log", PLAIN_GREEN_LOG)
    _mod.main(["--status", "pass", "--vitest-log", str(tmp_path / "vitest.log")])
    out = capsys.readouterr().out
    assert "### TypeScript Unit Tests Summary" in out
    assert "| Tests passed | 708 |" in out


def test_the_table_lands_in_the_step_summary_file_when_set(tmp_path, capsys, monkeypatch):
    summary = tmp_path / "step-summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    _write(tmp_path / "vitest.log", PLAIN_GREEN_LOG)
    _mod.main(["--status", "pass", "--vitest-log", str(tmp_path / "vitest.log")])
    table = summary.read_text(encoding="utf-8")
    assert "| Tests passed | 708 |" in table
    assert f"{_mod.SUMMARY_PREFIX}" not in table  # the record line is stdout-only


def test_the_table_escapes_markdown_metacharacters():
    # A record built by hand with hostile legs must not break out of the
    # table (the #1178 render-boundary rule).
    record = _mod.build_summary_record(
        "vitest", "pass", {k: "unknown" for k in _mod.parse_vitest_counts("")}
    )
    record["status"] = "pass`|`injected"
    rendered = _mod.format_step_summary_markdown(record)
    assert "`|`" not in rendered.replace("\\|", "")
    assert "pass&#96;\\|&#96;injected" in rendered


# ── The env-default re-validation guards (issue #1407's class) ──


def test_an_env_sourced_typo_status_is_refused(tmp_path, monkeypatch):
    monkeypatch.setenv("TS_UNIT_STATUS", "green")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--vitest-log", str(_write(tmp_path / "l", PLAIN_GREEN_LOG))])
    assert excinfo.value.code == 2


def test_an_env_sourced_typo_job_is_refused(tmp_path, monkeypatch):
    monkeypatch.setenv("JOB", "pytests")
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--vitest-log", str(_write(tmp_path / "l", PLAIN_GREEN_LOG))])
    assert excinfo.value.code == 2


def test_the_env_default_status_is_used_when_the_flag_is_absent(tmp_path, capsys, monkeypatch):
    monkeypatch.setenv("TS_UNIT_STATUS", "fail")
    _write(tmp_path / "vitest.log", PLAIN_GREEN_LOG)
    monkeypatch.setattr(sys, "stdin", _stdin(""))
    monkeypatch.setattr("sys.argv", ["ts_unit_summary.py"])
    rc = _mod.main(["--vitest-log", str(tmp_path / "vitest.log")])
    record = _record_line(capsys.readouterr().out)
    assert record["status"] == "fail"
    assert rc == 1


# ── The exit contract ──


def test_an_unknown_status_emits_the_record_then_exits_nonzero(capsys, monkeypatch):
    monkeypatch.setattr(sys, "stdin", _stdin(PLAIN_GREEN_LOG))
    rc = _mod.main(["--status", "unknown"])
    assert rc == 1
    assert _record_line(capsys.readouterr().out)["status"] == "unknown"


def test_a_fail_status_emits_the_record_then_exits_nonzero(capsys, monkeypatch):
    monkeypatch.setattr(sys, "stdin", _stdin(PLAIN_GREEN_LOG))
    rc = _mod.main(["--status", "fail"])
    assert rc == 1
    assert _record_line(capsys.readouterr().out)["overall_status"] == "fail"


def test_a_pass_status_exits_zero(capsys, monkeypatch):
    monkeypatch.setattr(sys, "stdin", _stdin(PLAIN_GREEN_LOG))
    assert _mod.main(["--status", "pass"]) == 0


def test_an_unknown_job_is_refused_by_argparse(tmp_path):
    with pytest.raises(SystemExit) as excinfo:
        _mod.main(["--job", "nope", "--vitest-log", str(_write(tmp_path / "l", ""))])
    assert excinfo.value.code == 2


# ── Direct unit pins over the pure functions ──


def test_strip_ansi_removes_every_csi_run():
    colored = "\x1b[2m dim\x1b[22m \x1b[1m\x1b[32mgreen\x1b[39m"
    assert _mod.strip_ansi(colored) == " dim green"
    assert _mod.strip_ansi("plain") == "plain"


def test_build_summary_record_shapes_the_fixed_keys():
    record = _mod.build_summary_record(
        "vitest", "pass", _mod.parse_vitest_counts(PLAIN_GREEN_LOG)
    )
    assert record["job"] == "vitest"
    assert record["status"] == "pass"
    assert record["tests_passed"] == 708
    assert record["overall_status"] == "pass"


def test_parse_vitest_counts_on_the_real_ci_shape():
    counts = _mod.parse_vitest_counts(COLORED_GREEN_LOG)
    assert counts == {
        "files_total": 81,
        "files_passed": 81,
        "tests_total": 708,
        "tests_passed": 708,
        "tests_failed": "unknown",
    }


def test_main_guard_runs_script(tmp_path, monkeypatch):
    # ``if __name__ == "__main__"`` must stay runnable: the subprocess
    # tests below depend on it, and the coverage gate measures it.
    _write(tmp_path / "vitest.log", PLAIN_GREEN_LOG)
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    monkeypatch.setattr(
        sys,
        "argv",
        ["ts_unit_summary.py", "--status", "pass", "--vitest-log", str(tmp_path / "vitest.log")],
    )
    with pytest.raises(SystemExit) as excinfo:
        runpy.run_path(SCRIPT, run_name="__main__")
    assert excinfo.value.code == 0


def test_the_cli_runs_end_to_end_with_a_log_file(tmp_path):
    _write(tmp_path / "vitest.log", COLORED_GREEN_LOG)
    result = subprocess.run(
        [sys.executable, SCRIPT, "--status", "pass", "--vitest-log", str(tmp_path / "vitest.log")],
        capture_output=True,
        text=True,
    )
    assert _record_line(result.stdout)["tests_passed"] == 708


def test_the_cli_reads_stdin_when_no_log_file_is_named():
    result = subprocess.run(
        [sys.executable, SCRIPT, "--status", "pass"],
        input=PLAIN_GREEN_LOG,
        capture_output=True,
        text=True,
    )
    assert _record_line(result.stdout)["tests_passed"] == 708
