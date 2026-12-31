"""Real-tree contract: the snapshot's classification matches the gate's.

The golden snapshot's ``expected.json`` is the marketplace-side record of
what console registers at the CI pin, and four classification tests
(the smoke-sample ratchet, the implemented-not-placeholder pair, the
self-classification sweep, and the console-alias table) classify presets
against it. The cross-repo quality gate classifies the same presets
through ``ts_parsing.get_all_console_card_types``, which reads console's
published ``card-registry-manifest.json`` first and falls back to the
three regex parsers only when the manifest is absent (the #953 step 3
switch-over, landed with #1078).

Nothing held the two classification sources to the same shape. The regex
union records only what the component-map anchors can see, and console's
``makeUnifiedEntry`` registrations (``const x = makeUnifiedEntry('id')``
plus ``components['id'] = x``) are invisible to those anchors: at the
2026-12-30 pin, 19 manifest-registered types (``node_status``,
``replicaset_status``, ``secret_status``...) were absent from the regex
union. A preset carrying one of those types classified as
console-unregistered in every snapshot-backed test while the gate
classified it as registered, so exactly the presets the gate renders
were exempt from the placeholder/help-wanted invariants and from the
smoke-sample completeness ratchet.

This module pins the contract that closed that gap
(``tests/repo_paths.snapshot_console_types``, the manifest-first
classification helper):

1. the snapshot directory carries the pin's manifest file, and its
   ``cardTypes`` are recorded in ``expected.json``;
2. the helper returns the manifest set (not the regex union) whenever
   the manifest is recorded;
3. the manifest set is a superset of the regex union at the same pin,
   so the helper can only widen classification, never narrow it;
4. the classification contract the gate implements is reproduced here
   against the snapshot: ``get_all_console_card_types`` over the
   snapshot's cards directory (which contains the manifest) equals the
   manifest set the helper returns.

Red-first note: before the helper existed, assertions 2 and 3 failed on
the real tree (the four tests computed the regex union, which missed the
19 types; a ``node_status`` preset classified unregistered).
"""
from __future__ import annotations

import json
import os
import sys

from tests.repo_paths import CONSOLE_REGISTRY_SNAPSHOT_DIR, snapshot_console_types

_SNAPSHOT_DIR = str(CONSOLE_REGISTRY_SNAPSHOT_DIR)
_CARDS_DIR = os.path.join(
    _SNAPSHOT_DIR, "web", "src", "components", "cards"
)


def _expected() -> dict:
    with open(os.path.join(_SNAPSHOT_DIR, "expected.json")) as f:
        return json.load(f)


def test_snapshot_carries_the_pins_manifest():
    # The manifest file is part of the snapshot a pin bump copies: the
    # sparse checkouts CI uses include it (``web/src/components/cards/**``),
    # so the snapshot must too or the helper silently degrades to the
    # regex union (the exact gap this suite pins).
    manifest_path = os.path.join(_CARDS_DIR, "card-registry-manifest.json")
    assert os.path.isfile(manifest_path), (
        "the golden snapshot no longer carries console's "
        "card-registry-manifest.json — copy it from the pin together with "
        "the cardRegistry*.ts files when regenerating, or the "
        "classification helper degrades to the regex union"
    )


def test_expected_json_records_the_manifest_card_types():
    expected = _expected()
    assert expected.get("manifest_card_types"), (
        "expected.json lost its 'manifest_card_types' record — regenerate "
        "the snapshot per its README together with the pin bump so the "
        "classification helper has the manifest set to prefer"
    )
    manifest = json.load(
        open(os.path.join(_CARDS_DIR, "card-registry-manifest.json"))
    )
    assert sorted(expected["manifest_card_types"]) == sorted(
        manifest["cardTypes"]
    ), (
        "expected.json's manifest_card_types disagrees with the snapshot's "
        "card-registry-manifest.json — regenerate both together per the "
        "snapshot README"
    )


def test_the_helper_prefers_the_manifest_over_the_regex_union():
    # The classification contract: manifest-first, the gate's order. A
    # helper that returned the regex union here reproduces the 19-type
    # blind spot (a `node_status` preset classified console-unregistered
    # while the gate rendered it).
    expected = _expected()
    helper_types = snapshot_console_types()
    manifest_types = set(expected["manifest_card_types"])
    assert helper_types == manifest_types, (
        "snapshot_console_types() did not return the manifest set while "
        "expected.json records one — the classification helper must "
        "prefer the manifest exactly as get_all_console_card_types does"
    )


def test_the_manifest_set_is_a_superset_of_the_regex_union():
    # The fallback order is safe only in the widening direction: every
    # regex-visible type is manifest-registered, so preferring the
    # manifest can only reclassify a preset toward registered, never the
    # reverse. A pin where the manifest drops a regex-visible type would
    # mean the manifest itself is broken, and that belongs to console.
    expected = _expected()
    regex_union = (
        set(expected["parse_card_registry"])
        | set(expected["parse_card_descriptors"])
        | set(expected["parse_sub_registry_categories"])
    )
    missing = sorted(regex_union - set(expected["manifest_card_types"]))
    assert not missing, (
        "the pin's manifest omits card types the regex parsers see "
        f"({missing}) — console's card-registry-manifest.json is stale "
        "against its own registry source; re-pin and regenerate the "
        "snapshot together"
    )


def test_the_gate_contract_reproduces_over_the_snapshot():
    # End to end: run the gate's own classification function over the
    # snapshot's cards directory (manifest present) and require the
    # helper to return the same set. This is the assertion that keeps
    # the helper and ts_parsing.get_all_console_card_types from drifting
    # apart, the same shape test_ts_parsing_golden.py pins for the
    # regex parsers.
    scripts_dir = os.path.join(
        os.path.dirname(_SNAPSHOT_DIR), "..", "..", "scripts"
    )
    sys.path.insert(0, os.path.abspath(scripts_dir))
    try:
        from validate_marketplace_lib import ts_parsing as tp
    finally:
        sys.path.remove(os.path.abspath(scripts_dir))
    gate_types = tp.get_all_console_card_types(_CARDS_DIR)
    assert gate_types == snapshot_console_types(), (
        "ts_parsing.get_all_console_card_types over the snapshot disagrees "
        "with snapshot_console_types() — the classification helper has "
        "drifted from the gate's contract; realign it (the gate wins)"
    )
