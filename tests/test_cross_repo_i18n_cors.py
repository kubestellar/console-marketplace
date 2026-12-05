"""Tests for i18n and CORS proxy checks.

Covers the following validators:
- check_i18n_keys: validates that i18n translations exist for all card types
- check_cors_proxy: ensures direct external API calls use the CORS proxy
"""
import json

from .conftest_cross_repo import _make_console, _make_marketplace, _messages, _mod


class TestCheckI18nKeys:
    def test_missing_cards_json_skipped_with_warn(self, tmp_path):
        # Console exists but no cards.json — expected to warn once and return.
        console = _make_console(tmp_path, card_types=["cluster_health"])
        base = _make_marketplace(tmp_path)
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console),
                             {"cluster_health"}, r)
        msgs = _messages(r.warnings)
        assert any("skipping i18n check" in m for m in msgs)
        # And no per-card warning should have been raised for the skip case.
        assert not any("cluster_health" in m for m in msgs)

    def test_missing_translation_key_warns(self, tmp_path):
        console = _make_console(
            tmp_path,
            card_types=["cluster_health"],
            i18n_keys={"other_card": {"title": "x"}},
        )
        base = _make_marketplace(tmp_path)
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console),
                             {"cluster_health"}, r)
        assert any("cluster_health" in m and "no translation keys" in m
                   for m in _messages(r.warnings))

    def test_exact_key_match_no_warn(self, tmp_path):
        console = _make_console(
            tmp_path,
            card_types=["cluster_health"],
            i18n_keys={"cluster_health": {"title": "OK"}},
        )
        base = _make_marketplace(tmp_path)
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console),
                             {"cluster_health"}, r)
        assert not any("cluster_health" in m for m in _messages(r.warnings))

    def test_nested_prefix_match_no_warn(self, tmp_path):
        console = _make_console(
            tmp_path,
            card_types=["cluster_health"],
            i18n_keys={"cluster_health": {"title": "OK", "sub": {"label": "x"}}},
        )
        base = _make_marketplace(tmp_path)
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console),
                             {"cluster_health"}, r)
        assert not any("cluster_health" in m for m in _messages(r.warnings))

    def test_marketplace_local_cards_json_merged(self, tmp_path):
        # Console cards.json absent, but marketplace-local one covers the key.
        base = _make_marketplace(tmp_path)
        mp_cards = base / "web/src/locales/en/cards.json"
        mp_cards.parent.mkdir(parents=True, exist_ok=True)
        mp_cards.write_text(json.dumps({"cluster_health": {"title": "x"}}))
        console = _make_console(tmp_path, card_types=["cluster_health"])
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console),
                             {"cluster_health"}, r)
        assert not any("cluster_health" in m for m in _messages(r.warnings))
        # And the "skipping" warning should not be raised when a local file exists.
        assert not any("skipping i18n check" in m for m in _messages(r.warnings))

    def test_local_component_missing_real_namespace_warns(self, tmp_path):
        # The #1102/#1063 bug class: a card with a marketplace-local
        # component renders through a camelCase namespace the snake_case
        # card_type rule never matches. The gate must warn on the real
        # namespace, not be satisfied by an unread snake_case twin.
        console = _make_console(
            tmp_path,
            card_types=["fake_status"],
            i18n_keys={"fake_status": {"title": "gate-only twin"}},
        )
        base = _make_marketplace(tmp_path)
        comp = base / "web/src/components/cards/fake_status"
        comp.mkdir(parents=True)
        (comp / "index.tsx").write_text(
            "const label = t('fakeStatus.noResults')\n"
        )
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console), {"fake_status"}, r)
        msgs = _messages(r.warnings)
        assert any("fakeStatus" in m and "no translation keys" in m for m in msgs)

    def test_local_component_real_namespace_present_no_warn(self, tmp_path):
        # Same shape, but the real (camelCase) namespace exists: no warning,
        # even though the snake_case card_type twin is absent.
        console = _make_console(
            tmp_path,
            card_types=["fake_status"],
            i18n_keys={"fakeStatus": {"noResults": "Nothing here"}},
        )
        base = _make_marketplace(tmp_path)
        comp = base / "web/src/components/cards/fake_status"
        comp.mkdir(parents=True)
        (comp / "index.tsx").write_text(
            "const label = t('fakeStatus.noResults')\n"
        )
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console), {"fake_status"}, r)
        assert not any("fake_status" in m for m in _messages(r.warnings))

    def test_local_component_explicit_common_namespace_skipped(self, tmp_path):
        # t('common:...') calls resolve against console's shared bundle, not
        # cards.json. ':' is outside _T_CALL_RE's character classes, so such
        # a call produces no namespace at all and the check falls back to the
        # card_type rule (same effect as the TS test's colon exclusion).
        console = _make_console(
            tmp_path,
            card_types=["fake_status"],
            i18n_keys={"fake_status": {"title": "twin"}},
        )
        base = _make_marketplace(tmp_path)
        comp = base / "web/src/components/cards/fake_status"
        comp.mkdir(parents=True)
        (comp / "index.tsx").write_text(
            "const label = t('common:common.failed')\n"
        )
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console), {"fake_status"}, r)
        # No statically-resolvable namespace -> falls back to card_type rule,
        # which the twin satisfies: no warning.
        assert not any("fake_status" in m for m in _messages(r.warnings))

    def test_local_component_unreadable_source_skipped(self, tmp_path):
        # A source file that cannot be read (permissions, removed mid-scan)
        # is skipped, not fatal; the readable sibling's namespace still
        # warns when missing.
        console = _make_console(
            tmp_path,
            card_types=["fake_status"],
            i18n_keys={"other_card": {"title": "x"}},
        )
        base = _make_marketplace(tmp_path)
        comp = base / "web/src/components/cards/fake_status"
        comp.mkdir(parents=True)
        unreadable = comp / "broken.tsx"
        unreadable.write_text("const label = t('missingNs.key')\n")
        unreadable.chmod(0o000)
        (comp / "index.tsx").write_text(
            "const label = t('realNs.key')\n"
        )
        r = _mod.Results()
        try:
            _mod.check_i18n_keys(str(base), str(console), {"fake_status"}, r)
        finally:
            unreadable.chmod(0o644)
        msgs = _messages(r.warnings)
        assert any("realNs" in m for m in msgs)
        assert not any("missingNs" in m for m in msgs)

    def test_local_component_test_files_not_scanned(self, tmp_path):
        # A .test.tsx sibling must not contribute namespaces to the check.
        console = _make_console(
            tmp_path,
            card_types=["fake_status"],
            i18n_keys={"fake_status": {"title": "twin"}},
        )
        base = _make_marketplace(tmp_path)
        comp = base / "web/src/components/cards/fake_status"
        comp.mkdir(parents=True)
        (comp / "index.tsx").write_text(
            "const label = t('otherNamespace.key')\n"
        )
        (comp / "index.spec.ts").write_text(
            "const ghost = t('ghostNamespace.key')\n"
        )
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console), {"fake_status"}, r)
        msgs = _messages(r.warnings)
        assert any("otherNamespace" in m for m in msgs)
        assert not any("ghostNamespace" in m for m in msgs)

    def test_kebab_case_component_dir_checked(self, tmp_path):
        # buildpacks_status's component directory is kebab-case
        # (buildpacks-status) while every other card uses the card_type
        # verbatim; the namespace lookup must find it either way.
        console = _make_console(
            tmp_path,
            card_types=["buildpacks_status"],
            i18n_keys={"buildpacksStatus": {"noImages": "None"}},
        )
        base = _make_marketplace(tmp_path)
        comp = base / "web/src/components/cards/buildpacks-status"
        comp.mkdir(parents=True)
        (comp / "index.tsx").write_text(
            "const label = t('buildpacksStatus.noImages')\n"
        )
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console), {"buildpacks_status"}, r)
        assert not any("buildpacks" in m for m in _messages(r.warnings))
        # And the missing-namespace case warns through the kebab dir too.
        tmp2 = tmp_path / "second"
        tmp2.mkdir()
        console2 = _make_console(
            tmp2,
            card_types=["buildpacks_status"],
            i18n_keys={"buildpacks_status": {"title": "twin"}},
        )
        base2 = _make_marketplace(tmp2)
        comp2 = base2 / "web/src/components/cards/buildpacks-status"
        comp2.mkdir(parents=True)
        (comp2 / "index.tsx").write_text(
            "const label = t('buildpacksStatus.noImages')\n"
        )
        r2 = _mod.Results()
        _mod.check_i18n_keys(str(base2), str(console2), {"buildpacks_status"}, r2)
        assert any("buildpacksStatus" in m for m in _messages(r2.warnings))

    def test_invalid_cards_json_warns_but_does_not_raise(self, tmp_path):
        console = _make_console(tmp_path, card_types=["cluster_health"])
        cards_json = console / "web/src/locales/en/cards.json"
        cards_json.parent.mkdir(parents=True, exist_ok=True)
        cards_json.write_text("{not-json")
        base = _make_marketplace(tmp_path)
        r = _mod.Results()
        _mod.check_i18n_keys(str(base), str(console),
                             {"cluster_health"}, r)
        assert any("Failed to parse" in m for m in _messages(r.warnings))


class TestCheckCorsProxy:
    def test_no_hooks_dir_warn_skip(self, tmp_path):
        base = _make_marketplace(tmp_path)
        console = _make_console(tmp_path, card_types=[])
        r = _mod.Results()
        _mod.check_cors_proxy(str(base), str(console), set(), r)
        assert any("No hooks directory found" in m for m in _messages(r.warnings))

    def test_direct_fetch_flagged(self, tmp_path):
        hook_src = (
            "export function useThing(){\n"
            "  return fetch('https://api.example.com/data');\n"
            "}\n"
        )
        base = _make_marketplace(tmp_path, hooks={"useThing.ts": hook_src})
        console = _make_console(tmp_path, card_types=[])
        r = _mod.Results()
        _mod.check_cors_proxy(str(base), str(console), set(), r)
        assert any("direct external fetch" in m and "useThing.ts" in m
                   for m in _messages(r.warnings))

    def test_direct_axios_flagged(self, tmp_path):
        hook_src = "axios.get('https://foo.example.com/x')\n"
        base = _make_marketplace(tmp_path, hooks={"useAx.ts": hook_src})
        console = _make_console(tmp_path, card_types=[])
        r = _mod.Results()
        _mod.check_cors_proxy(str(base), str(console), set(), r)
        assert any("useAx.ts" in m for m in _messages(r.warnings))

    def test_localhost_and_proxy_not_flagged(self, tmp_path):
        hook_src = (
            "fetch('http://localhost:3000/x');\n"
            "fetch('/api/proxy/things');\n"
            "fetch('http://127.0.0.1:8080/y');\n"
        )
        base = _make_marketplace(tmp_path, hooks={"useSafe.ts": hook_src})
        console = _make_console(tmp_path, card_types=[])
        r = _mod.Results()
        _mod.check_cors_proxy(str(base), str(console), set(), r)
        assert not any("useSafe.ts" in m for m in _messages(r.warnings))


# ── Coverage-gap regression tests for CORS proxy ─────────────────────────────


class TestCheckCorsProxyCoverage:
    def test_unreadable_hook_file_is_reported(self, tmp_path, monkeypatch):
        # A marketplace hook with a fetch() call would normally trigger a
        # CORS warning; if the file can't be read, the failure itself must
        # be reported (not silently dropped) so the gap in coverage is
        # visible in the scan output.
        console = _make_console(tmp_path, card_types=[])
        base = _make_marketplace(
            tmp_path,
            hooks={"useThing.ts": "fetch('https://direct.example.com/api')\n"},
        )
        target = str(base / "web/src/hooks/useThing.ts")

        import builtins
        real_open = builtins.open

        def fake_open(path, *a, **kw):
            if str(path) == target:
                raise OSError("boom")
            return real_open(path, *a, **kw)

        monkeypatch.setattr(builtins, "open", fake_open)
        r = _mod.Results()
        _mod.check_cors_proxy(str(base), str(console), set(), r)
        # The read failure is reported under the "cors" category; the
        # content-based CORS pattern never gets evaluated for this file.
        assert any(cat == "cors" for cat, _ in r.warnings)
