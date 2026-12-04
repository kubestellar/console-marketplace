"""Shared fixtures and helpers for cross-repo validator tests.

This module contains fixtures and helper functions used by multiple
cross-repo test modules:
- test_cross_repo_card_types.py
- test_cross_repo_i18n_cors.py
- test_cross_repo_cncf_main.py
"""
import importlib.util
import json
import os
import sys

import pytest


def _load_module():
    scripts_dir = os.path.join(os.path.dirname(__file__), "..", "scripts")
    spec = importlib.util.spec_from_file_location(
        "validate_marketplace",
        os.path.join(scripts_dir, "validate_marketplace.py"),
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_mod = _load_module()
Results = _mod.Results


# ── Fixture helpers ────────────────────────────────────────────────


def _write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj))


def _messages(records):
    return [m for _, m in records]


def _make_console(tmp_path, card_types=None, lazy_imports=None,
                  demo_components=None, i18n_keys=None, extra_component_bodies=None,
                  legacy_raw_components=False):
    """Create a minimal console checkout in console's *current* registry
    format: a schema-versioned ``card-registry-manifest.json`` beside a
    ``cardRegistry.ts`` whose types are registered through
    ``Object.assign({...})`` and ``_UNIFIED_ONLY_TYPES``.

    ``card_types``      — list of card_type strings to register.
    ``lazy_imports``    — dict card_type -> import path (defaults to CamelCase
                          name matching card_type); kept for callers that
                          still assert on component file layout.
    ``demo_components`` — list of card_types that should get a ``demoData.ts``
                          (layout only; no check reads it since the trio was
                          retired on #1077).
    ``i18n_keys``       — dict for the console ``cards.json`` (skipped if None).
    ``extra_component_bodies`` — dict card_type -> extra source appended to the
                          per-card ``.tsx`` file (layout only).
    ``legacy_raw_components`` — also emit a legacy ``RAW_CARD_COMPONENTS``
                          block (the pre-2026-10 format); only for tests of
                          the regex fallback parsers themselves.
    """
    console = tmp_path / "console"
    cards_dir = console / "web/src/components/cards"
    cards_dir.mkdir(parents=True)

    card_types = card_types or []
    lazy_imports = lazy_imports or {}
    demo_components = set(demo_components or [])
    extra_component_bodies = extra_component_bodies or {}

    def _comp_name(ct):
        return "".join(part.capitalize() for part in ct.split("_"))

    # Current console format: the manifest is the published contract the
    # validator reads first, and cardRegistry.ts registers types via
    # Object.assign + _UNIFIED_ONLY_TYPES (what parse_card_registry reads).
    manifest = {
        "schemaVersion": 1,
        "generatedAt": "2026-12-04T00:00:00Z",
        "cardTypes": sorted(card_types),
    }
    (cards_dir / "card-registry-manifest.json").write_text(json.dumps(manifest))

    assign_lines = [f"  {ct}: {_comp_name(ct)}," for ct in card_types]
    unified_line = ("const _UNIFIED_ONLY_TYPES = [" +
                    ", ".join(f"'{ct}'" for ct in card_types) + "];")
    registry_src = "\n".join([
        "// minimal current-format cardRegistry.ts",
        unified_line,
        "",
        "export const cardRegistry = Object.assign({",
        *assign_lines,
        "});",
        "",
    ])
    if legacy_raw_components:
        registry_src += "\n".join([
            "export const RAW_CARD_COMPONENTS = {",
            *[f"  {ct}: {_comp_name(ct)}," for ct in card_types],
            "}",
            "",
        ])
    (cards_dir / "cardRegistry.ts").write_text(registry_src)

    # Build each component directory with the matching entry file.  For cards
    # in ``demo_components`` we add a ``demoData.ts``.
    for ct in card_types:
        comp = _comp_name(ct)
        path = lazy_imports.get(ct, comp)
        comp_dir = cards_dir / path
        comp_dir.mkdir(parents=True, exist_ok=True)
        body = extra_component_bodies.get(ct, "// placeholder\n")
        (comp_dir / f"{comp}.tsx").write_text(body)
        if ct in demo_components:
            (comp_dir / "demoData.ts").write_text("export const demo = {};\n")

    if i18n_keys is not None:
        cards_json = console / "web/src/locales/en/cards.json"
        cards_json.parent.mkdir(parents=True, exist_ok=True)
        cards_json.write_text(json.dumps(i18n_keys))

    return console


def _make_marketplace(tmp_path, registry=None, presets=None, hooks=None,
                      cncf_presets=None):
    base = tmp_path / "marketplace"
    base.mkdir()

    if registry is not None:
        _write_json(base / "registry.json", registry)

    for name, obj in (presets or {}).items():
        _write_json(base / "presets" / f"{name}.json", obj)

    for name, obj in (cncf_presets or {}).items():
        _write_json(base / "presets" / f"cncf-{name}.json", obj)

    if hooks:
        hooks_dir = base / "web/src/hooks"
        hooks_dir.mkdir(parents=True)
        for name, src in hooks.items():
            (hooks_dir / name).write_text(src)

    return base


# ── main() helper for testing ──────────────────────────────────────


def _run_main(monkeypatch, argv):
    monkeypatch.setattr(sys, "argv", ["validate_marketplace.py", *argv])
    with pytest.raises(SystemExit) as excinfo:
        _mod.main()
    return excinfo.value.code
