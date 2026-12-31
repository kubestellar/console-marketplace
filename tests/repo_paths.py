"""Shared repo-root path and asset-glob constants (see issue #582).

21 test modules under ``tests/`` each independently redefined
``REPO_ROOT = Path(__file__).resolve().parent.parent`` (or the equivalent
``.parents[1]`` spelling), and several of them additionally recomputed the
same ``dashboards/``, ``themes/``, ``card-presets/`` and ``presets/`` glob
lists, or re-parsed ``registry.json`` from scratch. Import the constants
and :func:`load_registry` from here instead so every module shares one
definition and the registry is easy to keep in sync.
"""
from __future__ import annotations

import json
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
REGISTRY_PATH = REPO_ROOT / "registry.json"

DASHBOARDS = sorted((REPO_ROOT / "dashboards").glob("*/dashboard.json"))
CARD_PRESETS = sorted((REPO_ROOT / "card-presets").glob("*.json"))
PRESETS = sorted((REPO_ROOT / "presets").glob("*.json"))
THEMES = sorted((REPO_ROOT / "themes").glob("*.json"))


def load_registry() -> dict:
    """Parse and return ``registry.json`` from the repo root.

    Each call re-reads the file (call sites that need it once per test
    session should cache the result themselves), but they now all share
    this single implementation instead of each re-deriving the path.
    """
    return json.loads(REGISTRY_PATH.read_text())


# The golden console registry snapshot the preset-classification tests read.
# Pinned to the same console commit as
# ``.github/actions/checkout-console-pin/action.yml`` (asserted by
# ``tests/test_console_pin_consistency.py`` and
# ``tests/test_preset_self_classification_invariants.py``).
CONSOLE_REGISTRY_SNAPSHOT_DIR = (
    REPO_ROOT / "tests" / "fixtures" / "console_registry_snapshot"
)


def snapshot_console_types() -> set[str]:
    """Console's registered card types at the CI pin, gate-shaped.

    The cross-repo quality gate classifies a preset's ``card_type``
    against console's published ``card-registry-manifest.json`` first and
    falls back to the three regex parsers only when the manifest is
    absent (``ts_parsing.get_all_console_card_types``, the #953 step 3
    switch-over). This helper returns the same union the gate would
    compute for the snapshot: the manifest's ``cardTypes`` when
    ``expected.json`` records them, else the regex-parsed union.

    Before this helper existed, four classification tests
    (``test_smoke_sample_completeness``,
    ``test_preset_implemented_not_placeholder_invariants``,
    ``test_preset_self_classification_invariants``,
    ``test_preset_card_type_matches_console_alias``) each hand-rolled
    the regex union alone, which silently dropped every type the
    manifest registers but the fallback parsers cannot see: the 19
    ``makeUnifiedEntry``-registered types (``node_status``,
    ``replicaset_status``...) the regexes' component-map anchors never
    match. A preset for one of those types classified as
    console-unregistered in the tests while the gate classified it as
    registered, so the placeholder/help-wanted and smoke-sample
    invariants exempted exactly the presets the gate renders.
    """
    expected = json.loads(
        (CONSOLE_REGISTRY_SNAPSHOT_DIR / "expected.json").read_text()
    )
    manifest_types = expected.get("manifest_card_types")
    if manifest_types:
        return set(manifest_types)
    # Pre-manifest pin (or a snapshot regenerated without the manifest
    # file): the regex union is the best available classification, the
    # same fallback order the gate itself uses.
    return (
        set(expected["parse_card_registry"])
        | set(expected["parse_card_descriptors"])
        | set(expected["parse_sub_registry_categories"])
    )
