"""Shared fixtures and helpers for cross-repo validator tests.

This module contains fixtures and helper functions used by multiple
cross-repo test modules:
- test_cross_repo_card_types.py
- test_cross_repo_hook_wiring.py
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


def _make_console(tmp_path, card_types=None, i18n_keys=None):
    """Create a minimal console checkout with a cardRegistry.ts.

    ``card_types``: list of card_type strings to put in
                     ``_UNIFIED_ONLY_TYPES`` (what ``parse_card_registry``
                     reads today).
    ``i18n_keys``:  dict for the console ``cards.json`` (skipped if None).

    The fixture previously also emitted a ``RAW_CARD_COMPONENTS`` map plus
    ``lazy()`` import lines and built per-card component directories with
    ``demoData.ts`` sidecars and injected hook bodies. Those existed only to
    exercise ``parse_card_type_to_component`` / ``parse_lazy_imports`` and
    the ``check_demo_data`` / ``check_is_demo_data_wiring`` /
    ``check_consecutive_failures`` trio, which read a console registry
    format console deleted before 2026-10-01 and were retired per the
    maintainer decision on issue #1077 (Option B, 2026-12-04). The
    ``lazy_imports`` / ``demo_components`` / ``extra_component_bodies``
    parameters went with them: no remaining check reads component maps.
    """
    console = tmp_path / "console"
    cards_dir = console / "web/src/components/cards"
    cards_dir.mkdir(parents=True)

    card_types = card_types or []

    # ``parse_card_registry`` picks types up from ``_UNIFIED_ONLY_TYPES``.
    unified_line = ("const _UNIFIED_ONLY_TYPES = [" +
                    ", ".join(f"'{ct}'" for ct in card_types) + "];")
    registry_src = "\n".join([
        unified_line,
        "",
    ])
    (cards_dir / "cardRegistry.ts").write_text(registry_src)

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
