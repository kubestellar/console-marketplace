"""Real-tree invariant: a flagged placeholder preset pairs with a help-wanted entry.

The #1137 drift: ``cncf-kubeflow`` carried ``status: "available"`` in
``registry.json`` while its preset file was one `#1107`-class
entry - a card type console cannot render - and ``cncf-notary`` carried
the ``_placeholder``-worthy state with a half-applied help-wanted entry.
The maintainer-approved option-A ruling (#1108) makes the two sides a
pair: a preset that self-classifies via the ``_placeholder``/
``_help_wanted`` block (#499 contract) must not present as an available
tile, because the marketplace UI filters and badges on the registry
status while the preset renders the help-wanted banner - a user who
imports the tile gets the "Unknown card type" fallback with no warning
from the listing.

This module pins both directions against the live tree:

1. No preset carrying ``_placeholder: true`` may have a registry entry
   whose status is not ``help-wanted``.
2. No ``help-wanted`` registry entry for a card-preset may point at a
   preset file lacking the ``_placeholder`` flag (the banner text the
   status promises must exist).

Both were red on pre-fix main for ``cncf-kubeflow`` (direction 1) and
``cncf-notary`` (direction 2).
"""
from __future__ import annotations

import json

from tests.repo_paths import CARD_PRESETS, PRESETS, load_registry


def _preset_flags() -> dict[str, bool]:
    """Map preset file stem -> whether it carries _placeholder: true."""
    flags = {}
    for f in CARD_PRESETS + PRESETS:
        d = json.loads(f.read_text())
        flags[f.stem] = d.get("_placeholder") is True
    return flags


def test_flagged_preset_registry_entry_is_help_wanted():
    """A placeholder preset must not present as an available tile."""
    flags = _preset_flags()
    by_id = {e["id"]: e for e in load_registry()["presets"]}
    offenders = []
    for stem, flagged in flags.items():
        if not flagged:
            continue
        entry = by_id.get(stem)
        if entry is None:
            continue  # an unregistered preset file is consistency's error
        if entry.get("status") != "help-wanted":
            offenders.append(
                f"{stem}: preset carries _placeholder but registry says "
                f"status={entry.get('status')!r}"
            )
    assert not offenders, (
        "presets flagged _placeholder whose registry entries do not say "
        'status: "help-wanted" present a tile the UI lists as available '
        "while the preset renders the help-wanted banner (see #1137, "
        "#1108's option-A ruling): " + "; ".join(offenders)
    )


def test_help_wanted_card_preset_entry_points_at_a_flagged_preset():
    """A help-wanted entry must point at a preset carrying the banner."""
    flags = _preset_flags()
    offenders = []
    for entry in load_registry()["presets"]:
        if entry.get("status") != "help-wanted":
            continue
        if entry["id"] not in flags:
            continue  # non-preset entries (dashboards) are out of scope
        if not flags[entry["id"]]:
            offenders.append(
                f"{entry['id']}: registry says help-wanted but the preset "
                "file carries no _placeholder block"
            )
    assert not offenders, (
        'registry entries with status: "help-wanted" whose preset files '
        "lack the _placeholder block promise a banner the preset never "
        "renders (see #1137, #1108's option-A ruling): " + "; ".join(offenders)
    )
