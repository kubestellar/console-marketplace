"""Real-tree invariant: a preset console maps must install a card
console can render (issue #1145).

``tests/test_preset_implemented_not_placeholder_invariants.py`` (#1136)
keys on the preset payload's own ``card_type``: it only fires when that
id resolves in the golden console registry snapshot. It therefore
cannot catch the #1145 drift, where console's
``MARKETPLACE_TO_CARD_TYPE`` map (kubestellar/console#25218) already
treats a preset id as implemented under a *different* id than the
payload carries. That combination shipped two presets whose marketplace
tile said ``available`` while the install flow persisted an
unregistered ``card_type``:

- ``cncf-crossplane``: payload ``crossplane_status``, console maps it
  to the registered ``crossplane_managed_resources``
- ``cncf-opentelemetry``: payload ``opentelemetry_status``, console
  maps it to the registered ``otel_status``

Both payload ids are absent from console's registry, so the dashboard
rendered the "Unknown card type" fallback. The aliases live in the
other repo, so the only marketplace-side anchor for them is this table:
the console-registered id each of these preset ids resolves to. This
module pins that the payload, the registry entry, and (for the i18n
gate's preset-only arm) the locale key all agree with it.

The alias map is data that lives in kubestellar/console, so the table
below is intentionally a focused regression test naming both preset
ids rather than a data-driven sweep over every preset; the general
halves (a registered card type may not stay a placeholder, and its
registry entry may not stay help-wanted) are already covered by
``tests/test_preset_implemented_not_placeholder_invariants.py``, which
the card_type fix below makes fire for both presets.
"""
from __future__ import annotations

import json
import os

from tests.repo_paths import REPO_ROOT, load_registry

_SNAPSHOT_DIR = os.path.join(
    os.path.dirname(__file__), "fixtures", "console_registry_snapshot"
)


def _snapshot_console_types() -> set[str]:
    """Union of the three registry sources in the golden snapshot."""
    with open(os.path.join(_SNAPSHOT_DIR, "expected.json")) as f:
        expected = json.load(f)
    return set(expected["parse_card_registry"]) \
        | set(expected["parse_card_descriptors"]) \
        | set(expected["parse_sub_registry_categories"])


# registry id -> (preset path, card_type console registers, locale title)
# The alias values come from MARKETPLACE_TO_CARD_TYPE in
# kubestellar/console's web/src/hooks/useMarketplace/actions.ts.
ALIASED_PRESETS = {
    "cncf-crossplane": (
        "presets/cncf-crossplane.json",
        "crossplane_managed_resources",
    ),
    "cncf-opentelemetry": (
        "presets/cncf-opentelemetry.json",
        "otel_status",
    ),
}


def _preset_by_id() -> dict:
    presets = {}
    for entry in load_registry().get("presets", []):
        if entry.get("type") != "card-preset":
            continue
        presets[entry["id"]] = entry
    return presets


def test_aliased_preset_card_types_resolve_in_console_registry():
    """Every alias target must be a card type console actually
    registers - if console renames or drops it, this table (and the
    presets pointing at it) must follow."""
    console_types = _snapshot_console_types()
    assert console_types, "golden console snapshot is empty - regenerate it"

    unregistered = [
        f"{preset_id}: `{card_type}`"
        for preset_id, (_path, card_type) in sorted(ALIASED_PRESETS.items())
        if card_type not in console_types
    ]
    assert not unregistered, (
        "the card types this module pins as console-registered for the "
        "aliased presets are missing from the golden console registry "
        "snapshot - the presets and this table need the id console now "
        "registers: " + "; ".join(unregistered)
    )


def test_aliased_preset_payloads_carry_the_registered_card_type():
    """The preset payload must carry the id console maps it to, because
    ``installItem`` persists the payload's own ``card_type`` verbatim -
    a divergent id installs a card the dashboard renders as the
    "Unknown card type" fallback (#1145)."""
    offenders = []
    for preset_id, (path, card_type) in sorted(ALIASED_PRESETS.items()):
        preset = json.loads((REPO_ROOT / path).read_text())
        if preset.get("card_type") != card_type:
            offenders.append(f"{path}: `{preset.get('card_type')}`")
    assert not offenders, (
        "presets console aliases to a registered card type must carry that "
        "id in their payload - the install flow posts the payload's own "
        "card_type to the dashboard, so any other spelling installs an "
        "unregistered card (see #1145): " + "; ".join(offenders)
    )


def test_aliased_preset_registry_entries_are_available():
    """The registry entry must not stay help-wanted: console's
    ``reconcileImplementedCards()`` flips the tile to available on the
    strength of the alias map, so a help-wanted status here is a
    tile-vs-entry contradiction, and the help-wanted tag keeps a
    working card in the help-wanted lane."""
    entries = _preset_by_id()
    offenders = []
    for preset_id in sorted(ALIASED_PRESETS):
        entry = entries.get(preset_id)
        if entry is None:
            offenders.append(f"{preset_id}: no registry entry")
            continue
        if entry.get("status") != "available":
            offenders.append(f"{preset_id}: status `{entry.get('status')}`")
        if "help-wanted" in entry.get("tags", []):
            offenders.append(f"{preset_id}: still tagged help-wanted")
    assert not offenders, (
        "registry entries whose preset ids console maps to a registered "
        "card type must be available and untagged - the marketplace tile "
        "already says available on that basis (see #1145): "
        + "; ".join(offenders)
    )


def test_aliased_preset_locale_keys_follow_the_registered_card_type():
    """``check_i18n_keys`` checks the preset-only arm against the
    ``card_type`` spelling: a preset with no marketplace-local component
    needs a locale key under that id, so the locale must be renamed
    with the payload."""
    locale = json.loads(
        (REPO_ROOT / "web" / "src" / "locales" / "en" / "cards.json").read_text()
    )
    offenders = []
    for preset_id, (_path, card_type) in sorted(ALIASED_PRESETS.items()):
        if card_type not in locale:
            offenders.append(f"{preset_id}: no `{card_type}` key")
    assert not offenders, (
        "web/src/locales/en/cards.json must carry a key under the "
        "registered card_type for each aliased preset - the i18n gate has "
        "no other spelling to match a preset-only card against (see "
        "#1145): " + "; ".join(offenders)
    )
