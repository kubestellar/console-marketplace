"""Unit tests for the shared env-sourced ``choices`` re-validation guard
in ``scripts/step_summary_io.py`` (``validate_status_choices``).

``fuzz_summary.py`` (--fuzzer-status / FUZZER_STATUS) and
``render_smoke_summary.py`` (--test-status / TEST_STATUS) each carried a
verbatim copy of this guard; the copies were the two halves of the only
live python clone in the jscpd ratchet's scripts/ pair. These tests pin
the shared implementation's contract - the argparse exit code, the error
naming both the flag and the env var, and the accepted triple - so a
future summary script adopting the convention cannot weaken it.

Both call sites keep their own integration tests
(``test_fuzz_summary.py::TestMain::test_main_rejects_invalid_fuzzer_status_from_env``
and the TEST_STATUS typo case in ``test_render_smoke_summary.py``);
these pin the shared function directly.
"""
from __future__ import annotations

import argparse

import pytest

from scripts import step_summary_io
from scripts.step_summary_io import STATUS_CHOICES, validate_status_choices


def _parser() -> argparse.ArgumentParser:
    return argparse.ArgumentParser(
        prog="summary-script",
        description="test parser",
    )


def test_status_choices_is_the_bounded_triple():
    # The exact triple every summary script accepts: adding a fourth
    # value here changes every call site's contract, so it is pinned.
    assert STATUS_CHOICES == ("pass", "fail", "unknown")


def test_guard_rejects_a_typo_with_argparse_exit_code():
    parser = _parser()
    with pytest.raises(SystemExit) as excinfo:
        validate_status_choices(parser, "--fuzzer-status", "failed", "FUZZER_STATUS")
    assert excinfo.value.code == 2  # argparse's own error code


def test_guard_error_names_flag_and_env_var(capsys):
    parser = _parser()
    with pytest.raises(SystemExit):
        validate_status_choices(parser, "--test-status", "bogus", "TEST_STATUS")
    err = capsys.readouterr().err
    assert "--test-status" in err
    assert "TEST_STATUS" in err
    assert "'bogus'" in err
    assert "'pass', 'fail', 'unknown'" in err


def test_guard_accepts_every_valid_choice():
    for value in STATUS_CHOICES:
        # No SystemExit: a valid env-sourced default passes through.
        validate_status_choices(
            _parser(), "--fuzzer-status", value, "FUZZER_STATUS"
        )


def test_fuzz_and_render_smoke_call_sites_share_the_guard():
    # The two scripts that previously carried verbatim copies now import
    # the one implementation - a copy reappearing in either file is the
    # drift this extraction closed.
    fuzz_src = open("scripts/fuzz_summary.py", encoding="utf-8").read()
    smoke_src = open("scripts/render_smoke_summary.py", encoding="utf-8").read()
    assert "validate_status_choices(" in fuzz_src
    assert "validate_status_choices(" in smoke_src
    # and neither carries its own inline triple check anymore
    assert 'not in ("pass", "fail", "unknown")' not in fuzz_src
    assert 'not in ("pass", "fail", "unknown")' not in smoke_src
