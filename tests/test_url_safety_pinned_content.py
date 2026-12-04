"""Content-integrity gate for SHA-pinned registry downloadUrls (issue #1070).

Covers ``check_pinned_content`` in ``url_safety.py``: the
network-fetched comparison, the offline git fallback, the visible skip
when neither is possible, and the ``check_registry_staleness``
integration that treats a matching pin as fresh.
"""
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

import pytest

from tests.conftest import load_validate_marketplace

_mod = load_validate_marketplace()

check_pinned_content = _mod.check_pinned_content
check_registry_staleness = _mod.check_registry_staleness
Results = _mod.Results

PIN = "56de485a64b85316429ad5d82db018a12c1df2fd"


def _url(rel):
    return (f"https://raw.githubusercontent.com/kubestellar/"
            f"console-marketplace/{PIN}/{rel}")


def _make_base(tmp_path, entries, tree_files=None):
    """Write a registry.json plus working-tree files into a temp marketplace."""
    base = tmp_path / "marketplace"
    base.mkdir()
    registry = {"items": [], "presets": entries, "updatedAt": "2026-01-01T00:00:00Z"}
    (base / "registry.json").write_text(json.dumps(registry))
    for rel, content in (tree_files or {}).items():
        p = base / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content)
    return base


@pytest.fixture
def one_entry(tmp_path):
    """A marketplace with one SHA-pinned card-preset entry whose tree file
    matches the content the fetch stub returns."""
    content = json.dumps({"format": "kc-card-preset-v1",
                          "card_type": "pods", "title": "Pods"})
    base = _make_base(
        tmp_path,
        entries=[{"id": "pods", "type": "card-preset", "downloadUrl": _url("presets/pods.json")}],
        tree_files={"presets/pods.json": content},
    )
    return base, content


class TestCheckPinnedContent:

    def test_matching_pin_records_ok(self, one_entry):
        base, content = one_entry
        results = Results()
        check_pinned_content(str(base), results, fetch=lambda url: (content.encode(), None))
        assert not results.errors
        assert not results.warnings
        assert any("1 pinned downloadUrls match" in msg for _, msg in results.passes)

    def test_edited_tree_records_error(self, one_entry):
        base, content = one_entry
        (base / "presets/pods.json").write_text(content.replace("Pods", "Pods EDITED"))
        results = Results()
        check_pinned_content(str(base), results, fetch=lambda url: (content.encode(), None))
        assert any("pinned content differs from working tree" in msg
                   for _, msg in results.errors)
        assert not any("pinned-content" in cat for cat, _ in results.passes)

    def test_fetch_failure_degrades_to_warning_not_error(self, one_entry):
        base, _ = one_entry
        results = Results()
        check_pinned_content(str(base), results, fetch=lambda url: (None, "HTTP 503"))
        assert not results.errors
        assert any("could not fetch pinned content" in msg
                   for _, msg in results.warnings)

    def test_main_tracking_entry_is_skipped(self, tmp_path):
        # A /main/-tracking downloadUrl has no separate pinned blob to
        # compare against, so it must be excluded from the check
        # entirely rather than erroring.
        content = "{}"
        base = _make_base(
            tmp_path,
            entries=[{"id": "pods", "type": "card-preset",
                      "downloadUrl": "https://raw.githubusercontent.com/"
                                     "kubestellar/console-marketplace/main/presets/pods.json"}],
            tree_files={"presets/pods.json": content},
        )
        results = Results()
        calls = []
        check_pinned_content(str(base), results,
                             fetch=lambda url: calls.append(url) or (b"x", None))
        assert calls == []
        assert not results.errors and not results.warnings

    def test_missing_tree_file_is_left_to_existence_check(self, one_entry):
        base, _ = one_entry
        (base / "presets/pods.json").unlink()
        results = Results()
        check_pinned_content(str(base), results, fetch=lambda url: (b"x", None))
        # No pinned-content error: file existence is check_registry_consistency's
        # error, not this check's.
        assert not any(cat == "pinned-content" for cat, _ in results.errors)

    def test_traversal_path_is_rejected_as_error(self, tmp_path):
        base = _make_base(
            tmp_path,
            entries=[{"id": "evil", "type": "card-preset",
                      "downloadUrl": _url("../outside/presets/evil.json")}],
            tree_files={"../outside/presets/evil.json": "{}"},
        )
        results = Results()
        check_pinned_content(str(base), results, fetch=lambda url: (b"x", None))
        assert any("escapes the repository root" in msg
                   for _, msg in results.errors)

    def test_offline_git_fallback_uses_cat_file(self, one_entry, monkeypatch):
        base, content = one_entry
        # Pretend the pinned blob lives in local git.
        class FakeCompleted:
            returncode = 0
            stdout = content.encode()
        import subprocess as _sp
        monkeypatch.setattr(
            _sp, "run", lambda *a, **k: FakeCompleted())
        results = Results()
        check_pinned_content(str(base), results, offline=True)
        assert not results.errors
        assert any("1 pinned downloadUrls match" in msg for _, msg in results.passes)

    def test_offline_without_git_skips_visibly(self, one_entry, monkeypatch):
        base, _ = one_entry
        import subprocess as _sp
        monkeypatch.setattr(
            _sp, "run",
            lambda *a, **k: type("R", (), {"returncode": 128, "stdout": b""})())
        results = Results()
        check_pinned_content(str(base), results, offline=True)
        assert not results.errors
        assert any("offline and pinned commit" in msg and "skipped" in msg
                   for _, msg in results.warnings)

    def test_default_offline_detection_routes_to_git(self, one_entry, monkeypatch):
        # When no fetch/ offline is given and the network probe fails,
        # the git fallback path must be taken (not a crash).
        base, content = one_entry
        monkeypatch.setattr(
            "scripts.validate_marketplace_lib.url_safety._network_available",
            lambda: False,
        )
        class FakeCompleted:
            returncode = 0
            stdout = content.encode()
        import subprocess as _sp
        monkeypatch.setattr(_sp, "run", lambda *a, **k: FakeCompleted())
        results = Results()
        check_pinned_content(str(base), results)
        assert not results.errors


class TestStalenessIntegration:
    """check_registry_staleness treats a matching pin as fresh."""

    def _base(self, tmp_path, updated_at):
        base = tmp_path / "mp"
        base.mkdir()
        (base / "registry.json").write_text(
            json.dumps({"items": [], "presets": [], "updatedAt": updated_at}))
        return str(base)

    def test_matching_pin_is_fresh_despite_old_timestamp(self, tmp_path):
        base = self._base(tmp_path, "2020-01-01T00:00:00Z")
        results = Results()
        check_registry_staleness(base, results, pin_matches_tree=True)
        assert not results.warnings
        assert any("nothing to re-pin" in msg for _, msg in results.passes)

    def test_stale_timestamp_still_warns_without_pin_info(self, tmp_path):
        base = self._base(tmp_path, "2020-01-01T00:00:00Z")
        results = Results()
        check_registry_staleness(base, results)
        assert any("days old" in msg for _, msg in results.warnings)

    def test_pin_mismatch_leaves_timestamp_warning_alone(self, tmp_path):
        base = self._base(tmp_path, "2020-01-01T00:00:00Z")
        results = Results()
        check_registry_staleness(base, results, pin_matches_tree=False)
        assert any("days old" in msg for _, msg in results.warnings)

    def test_recent_timestamp_ok_without_pin_info(self, tmp_path):
        base = self._base(tmp_path, "2026-12-01T00:00:00Z")
        results = Results()
        check_registry_staleness(base, results)
        assert not results.warnings
