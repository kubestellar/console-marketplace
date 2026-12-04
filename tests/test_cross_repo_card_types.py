"""Tests for card type existence checks.

Covers the following validator:
- check_card_type_existence: validates that referenced card types exist in console

The ``TestCheckDemoData`` / ``TestCheckDemoDataMissingRegistryCoverage``
classes were removed with the ``check_demo_data`` check per the maintainer
decision on issue #1077 (Option B, 2026-12-04): it read a console registry
format (``RAW_CARD_COMPONENTS`` + ``lazy()`` imports) that console deleted
before 2026-10-01, so it emitted zero findings while appearing green.
"""
import pytest

from .conftest_cross_repo import _make_console, _make_marketplace, _messages, _mod


class TestCheckCardTypeExistence:
    def test_missing_console_registry(self, tmp_path):
        base = _make_marketplace(tmp_path, presets={
            "cluster_health": {"card_type": "cluster_health"},
        })
        console = tmp_path / "console"
        console.mkdir()
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        assert known == set()
        assert any("Console card registry not found" in m for m in _messages(r.errors))

    def test_known_type_ok_and_unknown_error(self, tmp_path):
        console = _make_console(tmp_path, card_types=["cluster_health"])
        base = _make_marketplace(tmp_path, presets={
            "cluster_health_preset": {"card_type": "cluster_health"},
            "ghost_preset": {"card_type": "ghost_card"},
        })
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        assert "cluster_health" in known
        assert "ghost_card" not in known
        assert any("cluster_health" in m for m in _messages(r.passes))
        assert any("ghost_card" in m and "not found" in m for m in _messages(r.errors))

    def test_status_suffix_recognized_as_placeholder(self, tmp_path):
        console = _make_console(tmp_path, card_types=[])
        base = _make_marketplace(tmp_path, presets={
            "trivy_placeholder": {"card_type": "trivy_status"},
        })
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        assert "trivy_status" in known
        assert any("CNCF dynamic card placeholder" in m for m in _messages(r.passes))

    def test_unreadable_main_registry_warns_not_crashes(self, tmp_path, monkeypatch):
        # cardRegistry.ts passes the `os.path.isfile` guard (it exists) but
        # is unreadable (permission error, or deleted/replaced between the
        # `isfile` check and the open — a TOCTOU race). parse_card_registry
        # used to re-open it with no guard, raising an unhandled OSError
        # straight out of check_card_type_existence instead of degrading to
        # a recorded warning like the sibling checks already do.
        console = _make_console(tmp_path, card_types=["cluster_health"])
        base = _make_marketplace(tmp_path, presets={
            "cluster_health": {"card_type": "cluster_health"},
        })
        registry_ts = str(console / "web/src/components/cards/cardRegistry.ts")

        import builtins
        real_open = builtins.open

        def fake_open(path, *a, **kw):
            if str(path) == registry_ts:
                raise OSError("boom")
            return real_open(path, *a, **kw)

        monkeypatch.setattr(builtins, "open", fake_open)
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        assert known == set()
        assert any("could not read console card registry" in m
                   for m in _messages(r.warnings))
