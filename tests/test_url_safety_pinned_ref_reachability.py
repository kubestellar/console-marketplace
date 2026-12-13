"""Reachability gate for the registry's shared downloadUrl pin (PR #1333).

Covers ``check_pinned_ref_reachability`` in ``url_safety.py``: the
verdict that the registry's single shared pin names a commit reachable
from the default-branch tip, the warning when it does not (the
squash-merged branch-commit class), and the visible skip when the local
clone cannot answer the question (shallow clone, detached checkout).

PR #1333 (issue #1332) is the landed instance: its re-pinned branch
commit ``e6a697c`` landed on main via a squash merge, so the pin named a
commit that was NOT an ancestor of any branch and resolved only through
GitHub's hidden ``refs/pull/1333/head``. ``check_pinned_content`` stayed
green (the squash carried the identical tree, and the raw URLs kept
answering through the hidden ref), so nothing in the gate surfaced the
durability loss. This check reads the local clone — the same evidence
CI has — and reports the state as a warning beside the sibling
file-shape checks.
"""
from __future__ import annotations

import json
import subprocess

import pytest

from tests.conftest import load_validate_marketplace

_mod = load_validate_marketplace()

check_pinned_ref_reachability = _mod.check_pinned_ref_reachability
Results = _mod.Results

PIN = "56de485a64b85316429ad5d82db018a12c1df2fd"
TIP = "cafe000000000000000000000000000000000001"


def _url(ref, rel="presets/pods.json"):
    return (f"https://raw.githubusercontent.com/"
            f"kubestellar/console-marketplace/{ref}/{rel}")


def _make_base(tmp_path, entries):
    base = tmp_path / "marketplace"
    base.mkdir()
    registry = {"items": [], "presets": entries,
                "updatedAt": "2026-01-01T00:00:00Z"}
    (base / "registry.json").write_text(json.dumps(registry))
    return str(base)


def _pin_entries():
    return [{"id": "pods", "type": "card-preset",
             "downloadUrl": _url(PIN)}]


class _Completed:
    def __init__(self, returncode, stdout=b""):
        self.returncode = returncode
        self.stdout = stdout


def _git_router(responses):
    """Patch subprocess.run with a git-command router.

    ``responses`` maps a tuple of leading argv words (after ``git -C
    <base>``) to either a ``_Completed`` or a callable receiving the
    full argv; anything else fails like a real git error (rc=128).
    """
    def fake_run(argv, *args, **kwargs):
        # argv = [git, -C, base, <subcommand...>]
        cmd = tuple(argv[3:])
        for prefix in sorted(responses, key=len, reverse=True):
            if cmd[:len(prefix)] == prefix:
                val = responses[prefix]
                return val(cmd) if callable(val) else val
        return _Completed(128)
    return fake_run


class TestVerdicts:
    """The three verdicts of the reachability check."""

    def test_pin_on_default_branch_passes(self, tmp_path, monkeypatch):
        base = _make_base(tmp_path, _pin_entries())
        monkeypatch.setattr(subprocess, "run", _git_router({
            ("symbolic-ref",): _Completed(0, b"main\n"),
            ("rev-parse", "--verify", "--quiet", "main"): _Completed(
                0, TIP.encode()),
            ("cat-file", "-t", PIN): _Completed(0, b"commit"),
            ("merge-base", "--is-ancestor", PIN, "main"): _Completed(0),
        }))
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors and not results.warnings
        assert any("reachable from the default branch tip" in msg
                   for _, msg in results.passes)

    def test_orphaned_pin_warns(self, tmp_path, monkeypatch):
        # The #1333 class: pin present in the object database (a full
        # clone fetched the PR head) but NOT an ancestor of the tip.
        base = _make_base(tmp_path, _pin_entries())
        monkeypatch.setattr(subprocess, "run", _git_router({
            ("symbolic-ref",): _Completed(0, b"main\n"),
            ("rev-parse", "--verify", "--quiet", "main"): _Completed(
                0, TIP.encode()),
            ("cat-file", "-t", PIN): _Completed(0, b"commit"),
            ("merge-base", "--is-ancestor", PIN, "main"): _Completed(1),
        }))
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors
        assert any("NOT reachable from the default branch tip" in msg
                   and "Re-pin" in msg
                   for _, msg in results.warnings)

    def test_branch_checkout_with_origin_main_warns_when_pin_off_main(
            self, tmp_path, monkeypatch):
        # The #1347 class: on the working copy of the PR that
        # introduces an orphan pin (checked out on feature-branch, pin
        # cut on that branch), the pin IS an ancestor of the checked-out
        # branch but NOT of origin/main. The durability question is
        # about the default branch, so origin/main must win the tip
        # selection whenever it resolves - answering through the
        # checked-out branch instead reads the pin as OK in exactly the
        # scenario the check exists to catch (the squash-merge shape:
        # after merge, the branch commit reaches main only through
        # GitHub's hidden refs/pull/<n>/head).
        base = _make_base(tmp_path, _pin_entries())
        monkeypatch.setattr(subprocess, "run", _git_router({
            ("symbolic-ref",): _Completed(0, b"feature-branch\n"),
            ("rev-parse", "--verify", "--quiet", "origin/main"):
                _Completed(0, TIP.encode()),
            ("cat-file", "-t", PIN): _Completed(0, b"commit"),
            ("merge-base", "--is-ancestor", PIN, "origin/main"):
                _Completed(1),
        }))
        results = Results()
        check_pinned_ref_reachability(base, results)
        # Must WARN (off main), never emit the OK verdict.
        assert not results.errors
        assert not any("is reachable from the default branch tip"
                       in msg for _, msg in results.passes)
        assert any("NOT reachable from the default branch tip" in msg
                   and "Re-pin" in msg
                   for _, msg in results.warnings)

    def test_shallow_clone_without_pin_skips_visibly(self, tmp_path,
                                                     monkeypatch):
        # A shallow CI clone that lacks the pinned commit (exactly the
        # fresh-clone state after #1333) must skip with a visible
        # warning, never a false verdict in either direction.
        base = _make_base(tmp_path, _pin_entries())
        monkeypatch.setattr(subprocess, "run", _git_router({
            ("symbolic-ref",): _Completed(0, b"main\n"),
            ("rev-parse", "--verify", "--quiet", "main"): _Completed(
                0, TIP.encode()),
            ("cat-file", "-t", PIN): _Completed(128),
        }))
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors
        assert any("skipped" in msg
                   for _, msg in results.warnings)

    def test_detached_checkout_falls_back_to_origin_main(
            self, tmp_path, monkeypatch):
        # CI checkouts are often detached (actions/checkout on a merge
        # ref or SHA): symbolic-ref fails, and the check must fall back
        # to the default branch's remote-tracking ref rather than skip.
        base = _make_base(tmp_path, _pin_entries())
        monkeypatch.setattr(subprocess, "run", _git_router({
            ("symbolic-ref",): _Completed(128),
            ("rev-parse", "--verify", "--quiet", "origin/main"):
                _Completed(0, TIP.encode()),
            ("cat-file", "-t", PIN): _Completed(0, b"commit"),
            ("merge-base", "--is-ancestor", PIN, "origin/main"):
                _Completed(0),
        }))
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors and not results.warnings
        assert any("reachable from the default branch tip" in msg
                   for _, msg in results.passes)

    def test_detached_checkout_without_any_tip_skips_visibly(
            self, tmp_path, monkeypatch):
        base = _make_base(tmp_path, _pin_entries())
        monkeypatch.setattr(subprocess, "run", _git_router({
            ("symbolic-ref",): _Completed(128),
        }))
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors
        assert any("skipped" in msg for _, msg in results.warnings)

    def test_remote_tracking_tip_is_used_when_local_missing(
            self, tmp_path, monkeypatch):
        # A CI clone on a PR branch has no local main; the origin/main
        # remote-tracking ref must serve as the tip instead of skipping.
        base = _make_base(tmp_path, _pin_entries())
        monkeypatch.setattr(subprocess, "run", _git_router({
            ("symbolic-ref",): _Completed(0, b"main\n"),
            ("rev-parse", "--verify", "--quiet", "main"): _Completed(128),
            ("rev-parse", "--verify", "--quiet", "origin/main"):
                _Completed(0, TIP.encode()),
            ("cat-file", "-t", PIN): _Completed(0, b"commit"),
            ("merge-base", "--is-ancestor", PIN, "origin/main"):
                _Completed(0),
        }))
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors and not results.warnings
        assert any("reachable from the default branch tip" in msg
                   for _, msg in results.passes)

    def test_git_crash_skips_visibly(self, tmp_path, monkeypatch):
        # git itself unavailable (OSError) must degrade to the visible
        # skip, not abort the whole validation run.
        def boom(argv, *a, **k):
            raise OSError("git not installed")
        monkeypatch.setattr(subprocess, "run", boom)
        base = _make_base(tmp_path, _pin_entries())
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors
        assert any("skipped" in msg for _, msg in results.warnings)

    def test_git_timeout_skips_visibly(self, tmp_path, monkeypatch):
        # A hung git (TimeoutExpired) must degrade to the visible skip,
        # not abort the whole validation run.
        import subprocess as _sp

        def boom(argv, *a, **k):
            raise _sp.TimeoutExpired(argv, 30)
        monkeypatch.setattr(subprocess, "run", boom)
        base = _make_base(tmp_path, _pin_entries())
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors
        assert any("skipped" in msg for _, msg in results.warnings)

    def test_no_tip_resolvable_skips_visibly(self, tmp_path, monkeypatch):
        # symbolic-ref answers (default branch known) but neither the
        # local nor the remote-tracking tip resolves: visible skip.
        base = _make_base(tmp_path, _pin_entries())
        monkeypatch.setattr(subprocess, "run", _git_router({
            ("symbolic-ref",): _Completed(0, b"main\n"),
            ("rev-parse", "--verify", "--quiet", "main"): _Completed(128),
            ("rev-parse", "--verify", "--quiet", "origin/main"):
                _Completed(128),
        }))
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors
        assert any("skipped" in msg for _, msg in results.warnings)

    def test_merge_base_crash_skips_visibly(self, tmp_path, monkeypatch):
        # The ancestry query itself crashing (not returning a verdict)
        # must skip visibly rather than report either direction.
        def router(argv, *a, **k):
            cmd = tuple(argv[3:])
            if cmd[:1] == ("symbolic-ref",):
                return _Completed(0, b"main\n")
            if cmd[:3] == ("rev-parse", "--verify", "--quiet"):
                return _Completed(0, TIP.encode())
            if cmd[:2] == ("cat-file", "-t"):
                return _Completed(0, b"commit")
            raise OSError("git crashed mid-run")
        monkeypatch.setattr(subprocess, "run", router)
        base = _make_base(tmp_path, _pin_entries())
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors
        assert any("skipped" in msg for _, msg in results.warnings)


class TestScope:
    """The check owns only the reachability verdict, not the pin count."""

    def test_zero_sha_pinned_entries_is_left_to_invariant_suite(
            self, tmp_path, monkeypatch):
        # No SHA-pinned entries: the single-SHA invariant suite owns
        # that state; this check must stay silent rather than duplicate
        # or contradict it.
        base = _make_base(tmp_path, [
            {"id": "pods", "type": "card-preset",
             "downloadUrl": _url("main")}])
        called = []
        monkeypatch.setattr(subprocess, "run",
                            lambda argv, *a, **k: called.append(argv))
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert called == []
        assert not results.errors and not results.warnings

    def test_split_pins_is_left_to_invariant_suite(
            self, tmp_path, monkeypatch):
        # Two distinct pins: again the invariant suite's failure, not
        # a reachability question this check may answer with one SHA.
        base = _make_base(tmp_path, [
            {"id": "a", "type": "card-preset", "downloadUrl": _url(PIN)},
            {"id": "b", "type": "card-preset", "downloadUrl": _url(TIP)}])
        monkeypatch.setattr(subprocess, "run",
                            lambda argv, *a, **k: [])
        results = Results()
        check_pinned_ref_reachability(base, results)
        assert not results.errors and not results.warnings

    def test_unparseable_registry_is_silent(self, tmp_path):
        base = tmp_path / "marketplace"
        base.mkdir()
        (base / "registry.json").write_text("not json")
        results = Results()
        check_pinned_ref_reachability(str(base), results)
        assert not results.errors and not results.warnings


class TestLiveTree:
    """The verdict against this repository's own working tree (the
    regression arm that fails without the re-pin)."""

    def test_repo_pin_is_reachable_from_default_branch(self, tmp_path):
        from tests.repo_paths import REPO_ROOT
        results = Results()
        check_pinned_ref_reachability(str(REPO_ROOT), results)
        # The re-pin landed: the shared pin must be an ancestor of the
        # default-branch tip. On a shallow clone that lacks the history
        # the check skips visibly instead; either way no error.
        assert not results.errors
        assert not any("NOT reachable" in msg for _, msg in results.warnings)
