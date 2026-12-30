"""Reachability gate for registry downloadUrls (``check_download_urls``).

Covers the SSRF-hardened HEAD walk in ``url_safety.py`` and the
submission dwell window the PR gate's adoption (issue #1510) exposed:
a `main`-tracking entry whose asset the PR itself adds is not on
`main` until the PR merges, so a plain network HEAD 404s every
preset-adding PR at its own gate. The dwell arm resolves such entries
against the working-tree file instead - the same resolution the
dashboard installability arm uses for the same window (issue #1434) -
while an entry whose path is absent from the tree keeps the network
verdict unchanged (a repointed or renamed URL still fails).
"""
from __future__ import annotations

import json

import pytest

from tests.conftest import load_validate_marketplace

_mod = load_validate_marketplace()

check_download_urls = _mod.check_download_urls
Results = _mod.Results

# The module-level opener the SSRF-hardened walk uses: patching it
# simulates the network answers without sockets (the same seam
# tests/scripts/test_url_safety.py patches for the connection
# internals).
import sys as _sys
import os as _os
_sys.path.insert(0, _os.path.join(_os.path.dirname(__file__), "..", "scripts"))
from validate_marketplace_lib import url_safety as _lib


def _make_base(tmp_path, entries, tree_files=None):
    """Write a registry.json plus working-tree files into a temp marketplace."""
    base = tmp_path / "marketplace"
    base.mkdir()
    registry = {"items": [], "presets": entries,
                "updatedAt": "2026-01-01T00:00:00Z"}
    (base / "registry.json").write_text(json.dumps(registry))
    for rel, content in (tree_files or {}).items():
        p = base / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content)
    return base


def _main_url(rel):
    return (f"https://raw.githubusercontent.com/kubestellar/"
            f"console-marketplace/main/{rel}")


PRESET_BODY = json.dumps({"format": "kc-card-preset-v1",
                          "card_type": "pods", "title": "Pods"})


class TestSubmissionDwellWindow:
    """A `main`-tracking entry whose file exists in the PR tree resolves
    against the tree, not the network (red-first: without the dwell arm
    this class's first test records the 404 error the walk hits)."""

    def test_main_ref_with_tree_file_resolves_to_tree(self, tmp_path):
        base = _make_base(
            tmp_path,
            entries=[{"id": "pods", "type": "card-preset",
                      "downloadUrl": _main_url("presets/pods.json")}],
            tree_files={"presets/pods.json": PRESET_BODY},
        )
        results = Results()
        # An opener that refuses the call proves the tree arm ran
        # instead of the network walk.
        class _RefusingOpener:
            def open(self, req, timeout=None):
                raise AssertionError("network path must not run for a "
                                     "tree-resolvable dwell-window entry")
        import pytest as _pytest
        monkey = _pytest.MonkeyPatch()
        monkey.setattr(_lib, "_no_redirect_opener", _RefusingOpener())
        try:
            check_download_urls(str(base), results)
        finally:
            monkey.undo()
        assert not results.errors
        assert any("working-tree file" in msg for _, msg in results.passes)

    def test_main_ref_without_tree_file_keeps_network_verdict(
            self, tmp_path, monkeypatch):
        """An entry whose path is absent from the tree (repointed, renamed,
        or simply wrong) must keep the network walk's verdict: the dwell
        arm is a carve-out for the PR's own additions, not an amnesty."""
        base = _make_base(
            tmp_path,
            entries=[{"id": "ghost", "type": "card-preset",
                      "downloadUrl": _main_url("presets/ghost.json")}],
        )
        import urllib.error
        results = Results()

        class _Opener:
            def open(self, req, timeout=None):
                raise urllib.error.HTTPError(
                    req.full_url, 404, "Not Found", {}, None)

        monkeypatch.setattr(_lib, "_no_redirect_opener", _Opener())
        check_download_urls(str(base), results)
        assert any("404" in msg for _, msg in results.errors)

    def test_sha_pinned_entry_never_uses_the_tree_arm(
            self, tmp_path, monkeypatch):
        """The dwell window belongs to `main`-tracking entries only: a
        SHA-pinned URL always takes the network walk (the pinned bytes
        are the installable surface, not the tree's)."""
        sha = "56de485a64b85316429ad5d82db018a12c1df2fd"
        url = (f"https://raw.githubusercontent.com/kubestellar/"
               f"console-marketplace/{sha}/presets/pods.json")
        base = _make_base(
            tmp_path,
            entries=[{"id": "pods", "type": "card-preset",
                      "downloadUrl": url}],
            tree_files={"presets/pods.json": PRESET_BODY},
        )
        import urllib.error
        results = Results()

        class _Opener:
            def open(self, req, timeout=None):
                raise urllib.error.HTTPError(
                    req.full_url, 404, "Not Found", {}, None)

        monkeypatch.setattr(_lib, "_no_redirect_opener", _Opener())
        check_download_urls(str(base), results)
        # The SHA-pinned entry reached the network arm and 404'd;
        # the tree file beside it did not satisfy the check.
        assert any("404" in msg for _, msg in results.errors)
        assert not any("working-tree file" in msg for _, msg in results.passes)
