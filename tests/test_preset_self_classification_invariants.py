"""Real-tree invariant: every unregistered card type must self-classify.

``check_card_type_existence`` (#1093) downgrades the ``_status`` suffix
fallback from a pass to a warn when a preset's card type is absent from
console's registry AND the preset carries no ``_placeholder: true`` flag
AND no marketplace-local component directory exists. That warn is what
the nightly Auto-QA scan turns into a ``[Auto-QA] Card Type Existence``
issue (for example #1107, filed for ``metal3_status``): the triply
unimplemented preset renders as a permanently empty card.

The unit tests in ``test_cross_repo_card_types.py`` pin the *classifier*
on synthetic fixtures; nothing pins the *live tree* against it. This
module does, without requiring a console checkout: it classifies every
``presets/*.json`` / ``card-presets/*.json`` against the golden console
registry snapshot (``tests/fixtures/console_registry_snapshot/``, pinned
to the same console commit as ``.github/actions/checkout-console-pin``)
plus this repo's own component directory, and asserts the warn set is
empty — i.e. every preset the gate would warn on has, after #1107, either
the ``_placeholder``/``_help_wanted`` block or a local implementation.

A preset that regresses to the triply-unimplemented state fails here at
PR time (Python Unit Tests runs on ``tests/**`` path filters) instead of
surfacing as the next nightly Auto-QA issue.
"""
from __future__ import annotations

import json
import os

from tests.repo_paths import (
    CARD_PRESETS,
    PRESETS,
    REPO_ROOT,
    snapshot_console_types,
)

_SNAPSHOT_DIR = os.path.join(
    os.path.dirname(__file__), "fixtures", "console_registry_snapshot"
)


def _snapshot_console_types() -> set[str]:
    """Console's registered card types at the pin, gate-shaped.

    Delegates to :func:`tests.repo_paths.snapshot_console_types`: the
    manifest-first union the quality gate itself classifies against, so
    a preset for one of the 19 ``makeUnifiedEntry``-registered types
    (``node_status`` among them) self-classifies as registered here the
    same way the gate's ``check_card_type_existence`` classifies it.
    """
    return snapshot_console_types()


def test_every_preset_card_type_self_classifies():
    """No preset may be simultaneously unregistered, unflagged, and
    unimplemented — that is the empty-card state #1093 made visible."""
    console_types = _snapshot_console_types()
    assert console_types, "golden console snapshot is empty — regenerate it"

    offenders = []
    for preset_file in sorted(CARD_PRESETS + PRESETS):
        preset = json.loads(preset_file.read_text())
        card_type = preset.get("card_type")
        if not card_type:
            continue  # missing card_type is preset-schema's error to report
        if card_type in console_types:
            continue  # registered: the gate passes it regardless of flags
        if preset.get("_placeholder") is True:
            continue  # self-declared placeholder (#499 contract)
        comp_dir = REPO_ROOT / "web" / "src" / "components" / "cards" / card_type
        if comp_dir.is_dir():
            continue  # marketplace-local implementation
        offenders.append(f"{preset_file.name}: `{card_type}`")
    assert not offenders, (
        "presets whose card_type is registered in neither console's registry "
        "nor this repo's component library, and which carry no `_placeholder` "
        "flag, render as permanently empty cards (see #1093, #499): add the "
        "`_placeholder`/`_help_wanted` block, implement the card locally, or "
        "drop the preset — " + "; ".join(offenders)
    )


def test_snapshot_and_pin_agree_on_console_commit():
    """The golden snapshot must track the same console commit the CI
    workflows check out; a stale snapshot would misclassify presets
    against an outdated registry and quietly drift from what
    ``card-quality-gate`` sees."""
    with open(os.path.join(_SNAPSHOT_DIR, "expected.json")) as f:
        snapshot_pin = json.load(f)["console_pin"]
    action = (REPO_ROOT / ".github" / "actions" / "checkout-console-pin"
              / "action.yml").read_text()
    assert f"ref: {snapshot_pin}" in action, (
        f"snapshot records console pin {snapshot_pin} but "
        f"checkout-console-pin/action.yml pins a different commit — "
        f"regenerate the snapshot (see its README)"
    )
