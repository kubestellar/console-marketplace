"""Tests for the card type existence check.

Covers the following validator:
- check_card_type_existence: validates that referenced card types exist in console
"""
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
        #
        # Since the manifest switch-over (#953 step 3), card types are read
        # from card-registry-manifest.json first; both the manifest and the
        # regex-fallback cardRegistry.ts are read through the guarded
        # _read_text_or_warn path, so blocking BOTH reads exercises the
        # degrade-not-crash contract end to end: no crash, empty known set,
        # and a recorded warning naming the unreadable file.
        console = _make_console(tmp_path, card_types=["cluster_health"])
        base = _make_marketplace(tmp_path, presets={
            "cluster_health": {"card_type": "cluster_health"},
        })
        cards_dir = str(console / "web/src/components/cards")
        blocked = {
            cards_dir + "/cardRegistry.ts",
            cards_dir + "/card-registry-manifest.json",
        }

        import builtins
        real_open = builtins.open

        def fake_open(path, *a, **kw):
            if str(path) in blocked:
                raise OSError("boom")
            return real_open(path, *a, **kw)

        monkeypatch.setattr(builtins, "open", fake_open)
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        assert known == set()
        assert any("could not read console card registry" in m
                   for m in _messages(r.warnings))


class TestDeadTrioRetirement:
    """Pin the retirement decided on #1077 (Option B).

    check_demo_data, check_is_demo_data_wiring and check_consecutive_failures
    gated every card type on parse_card_type_to_component/parse_lazy_imports,
    which parse registry patterns console deleted before the 2026-10-01 pin —
    so all three emitted zero findings while appearing green for two months.
    They were retired as dead code rather than taught a new data source. These
    tests fail if the names come back (a re-add must carry its own live data
    source and its own tests, not the empty-map parsers).
    """

    def test_dead_trio_is_not_reexported_by_the_shim(self):
        for name in ("check_demo_data", "check_is_demo_data_wiring",
                     "check_consecutive_failures"):
            assert not hasattr(_mod, name), (
                f"{name} was re-added to the validator shim; the dead trio was "
                f"retired on #1077 (Option B) — a re-add needs a live data "
                f"source, not the empty-map registry parsers"
            )

    def test_empty_map_parsers_are_gone(self):
        for name in ("parse_card_type_to_component", "parse_lazy_imports"):
            assert not hasattr(_mod, name), (
                f"{name} was re-added; it returned empty maps on every console "
                f"ref newer than the 2026-10-01 pin (see #1077)"
            )

    def test_cross_repo_mode_runs_without_the_trio(self, monkeypatch, tmp_path):
        # End-to-end: cross-repo mode must run clean (no crash, no errors)
        # with only the surviving checks, against a current-format console
        # fixture. Warnings are allowed (the fixture has no cards.json, so
        # check_i18n_keys records its skip note) — same convention as the
        # full-mode end-to-end test in test_cross_repo_cncf_main.py.
        from .conftest_cross_repo import _run_main
        console = _make_console(tmp_path, card_types=["cluster_health"])
        base = _make_marketplace(tmp_path, registry={"presets": [], "themes": [], "dashboards": []})
        code = _run_main(monkeypatch, [
            "--mode", "cross-repo",
            "--console-path", str(console),
            "--marketplace-path", str(base),
        ])
        assert code in (0, 2)
