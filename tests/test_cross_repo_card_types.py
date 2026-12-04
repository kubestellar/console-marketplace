"""Tests for the card type existence check.

Covers the following validator:
- check_card_type_existence: validates that referenced card types exist in console
"""
import json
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
        # The fallback pass must survive only for types that self-classify:
        # this one declares ``_placeholder: true`` (#499 contract).
        console = _make_console(tmp_path, card_types=[])
        base = _make_marketplace(tmp_path, presets={
            "trivy_placeholder": {"card_type": "trivy_status",
                                  "_placeholder": True},
        })
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        assert "trivy_status" in known
        assert any("CNCF dynamic card placeholder" in m for m in _messages(r.passes))
        assert not any("trivy_status" in m for m in _messages(r.warnings))

    def test_status_suffix_with_local_component_passes(self, tmp_path):
        # A card type console does not register but this repo implements
        # (web/src/components/cards/<card_type>/) is a local implementation,
        # not an abandoned preset: the fallback keeps passing it (#1093).
        console = _make_console(tmp_path, card_types=[])
        base = _make_marketplace(tmp_path, presets={
            "kubeflow_preset": {"card_type": "kubeflow_status"},
        })
        comp_dir = base / "web/src/components/cards/kubeflow_status"
        comp_dir.mkdir(parents=True)
        (comp_dir / "KubeflowStatus.tsx").write_text("// local component\n")
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        assert "kubeflow_status" in known
        assert any("CNCF dynamic card placeholder" in m for m in _messages(r.passes))
        assert not any("kubeflow_status" in m for m in _messages(r.warnings))

    def test_unimplemented_status_suffix_warns(self, tmp_path):
        # metal3_status shape (#1093): not registered in console's manifest,
        # no ``_placeholder`` flag, no marketplace-local component. The old
        # fallback passed it with the same "placeholder" message as a real
        # registration; it must now warn so the empty-card render is visible
        # in CI without breaking the deliberate dynamic-card pattern.
        console = _make_console(tmp_path, card_types=[])
        base = _make_marketplace(tmp_path, presets={
            "metal3_preset": {"card_type": "metal3_status"},
        })
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        # Still known: a warning is advisory, not an error — the type
        # renders (as an empty card), so downstream checks still see it.
        assert "metal3_status" in known
        assert any("metal3_status" in m and "no `_placeholder` flag" in m
                   for m in _messages(r.warnings))
        assert not any("metal3_status" in m for m in _messages(r.errors))
        assert not any("metal3_status" in m for m in _messages(r.passes))

    def test_placeholder_scan_skips_malformed_preset_json(self, tmp_path):
        # The placeholder scan feeds load_json a syntactically broken
        # preset file: the scan must skip it (the err branch), not crash —
        # a malformed preset alongside a valid one cannot break the gate's
        # classification (#1093). The file is written raw because the
        # fixture helper serializes whatever it is given.
        console = _make_console(tmp_path, card_types=[])
        base = _make_marketplace(tmp_path, presets={
            "metal3_preset": {"card_type": "metal3_status"},
        })
        presets_dir = base / "presets"
        (presets_dir / "broken_preset.json").write_text("{not json")
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        # The malformed file is skipped silently by the scan (note:
        # get_all_marketplace_card_types records its own skip); the valid
        # preset still classifies (warns) as before.
        assert "metal3_status" in known
        assert any("metal3_status" in m and "no `_placeholder` flag" in m
                   for m in _messages(r.warnings))

    def test_registered_status_type_still_passes_untouched(self, tmp_path):
        # The 20 registered `_status` types must keep passing: registration
        # in console's manifest outranks any placeholder classification.
        console = _make_console(tmp_path, card_types=["artifact_hub_status"])
        base = _make_marketplace(tmp_path, presets={
            "artifact_hub_preset": {"card_type": "artifact_hub_status"},
        })
        r = _mod.Results()
        known = _mod.check_card_type_existence(str(base), str(console), r)
        assert "artifact_hub_status" in known
        assert any("artifact_hub_status" in m and "exists in console registry"
                   for m in _messages(r.passes))
        assert not any("artifact_hub_status" in m for m in _messages(r.warnings))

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
