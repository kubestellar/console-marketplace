"""Real-tree invariant: a registered card type must not stay a placeholder.

The ``#1093`` direction is gated by
``check_card_type_existence`` (a preset whose card type is implemented
NOWHERE renders as an empty card and must self-classify via
``_placeholder: true``). The inverse direction is not gated anywhere: a
preset whose ``card_type`` IS registered in console's golden registry
snapshot while the file still declares ``_placeholder: true`` ships a
help-wanted banner over a working card. That is the drift 31 CNCF
presets accumulated while their cards landed in console one by one
(each linked ``issues/<n>`` tracker closed) without the preset file or
the registry entry ever being updated.

This module pins both halves of the inverse direction against the live
tree, using the same golden snapshot
(``tests/fixtures/console_registry_snapshot/``, pinned to the same
console commit as ``.github/actions/checkout-console-pin``) that
``check_card_type_existence`` classifies against:

1. No preset whose ``card_type`` resolves in the snapshot may carry
   ``_placeholder: true`` (the file-level banner).
2. No registry entry whose preset's ``card_type`` resolves in the
   snapshot may stay ``status: help-wanted`` (the registry-level state
   the marketplace UI filters and badges on).

A preset that regresses to the flagged-but-implemented state fails here
at PR time (Python Unit Tests runs on ``tests/**`` path filters)
instead of shipping a help-wanted banner over a working card.
"""
from __future__ import annotations

import json

from tests.repo_paths import (
    CARD_PRESETS,
    PRESETS,
    load_registry,
    snapshot_console_types,
)


def _snapshot_console_types() -> set[str]:
    """Console's registered card types at the pin, gate-shaped.

    Delegates to :func:`tests.repo_paths.snapshot_console_types`: the
    manifest-first union the quality gate itself classifies against.
    The regex union this used to compute classified the 19
    ``makeUnifiedEntry``-registered types (``node_status``,
    ``replicaset_status``...) as console-unregistered, so a preset for
    one of them could keep a ``_placeholder: true`` banner or a
    ``help-wanted`` registry status while the gate rendered its card.
    """
    return snapshot_console_types()


def _preset_files() -> list:
    return sorted(CARD_PRESETS + PRESETS)


def test_no_implemented_card_type_stays_flagged_placeholder():
    """A preset whose card_type is registered in console must not carry
    the ``_placeholder`` flag - the card renders, so the placeholder
    banner over it is stale drift (#1093's inverse)."""
    console_types = _snapshot_console_types()
    assert console_types, "golden console snapshot is empty - regenerate it"

    offenders = []
    for preset_file in _preset_files():
        preset = json.loads(preset_file.read_text())
        card_type = preset.get("card_type")
        if not card_type:
            continue  # missing card_type is preset-schema's error to report
        if card_type not in console_types:
            continue  # unimplemented: the #1093 direction owns it
        if preset.get("_placeholder") is True:
            offenders.append(f"{preset_file.name}: `{card_type}`")
    assert not offenders, (
        "presets whose card_type IS registered in console's registry but "
        "which still declare `_placeholder: true` ship a help-wanted banner "
        "over a working card (the inverse of #1093): remove the "
        "`_placeholder`/`_help_wanted` block and flip the registry entry to "
        "available - " + "; ".join(offenders)
    )


def test_no_implemented_card_type_stays_help_wanted_in_registry():
    """A registry entry whose preset's card_type is registered in console
    must not stay ``status: help-wanted`` - the marketplace UI filters
    and badges on that status, hiding a working card behind the
    help-wanted lane."""
    console_types = _snapshot_console_types()
    assert console_types, "golden console snapshot is empty - regenerate it"

    card_type_by_id = {}
    for preset_file in _preset_files():
        preset = json.loads(preset_file.read_text())
        if preset.get("card_type"):
            card_type_by_id[preset_file.stem] = preset["card_type"]

    offenders = []
    registry = load_registry()
    for section in ("items", "presets"):
        for entry in registry.get(section, []):
            if entry.get("type") != "card-preset":
                continue
            card_type = card_type_by_id.get(entry.get("id", ""))
            if not card_type or card_type not in console_types:
                continue  # unimplemented or non-preset entry
            if entry.get("status") == "help-wanted":
                offenders.append(f"{entry['id']}: `{card_type}`")
    assert not offenders, (
        "registry entries whose preset card_type IS registered in console's "
        "registry but which still carry `status: \"help-wanted\"` hide a "
        "working card behind the help-wanted lane (the inverse of #1093): "
        "flip the entry to available and drop the help-wanted tag, or keep "
        "the entry out of the preset catalogue - " + "; ".join(offenders)
    )
