"""Invariants tying a card preset's display name/description across its
three sites, plus unit tests for the `check_preset_metadata_consistency`
validator arm (issue #1124).

The three sites (see the validator docstring for the full contract):

  1. `registry.json` `presets[].name`/`description` - the marketplace
     tile the console renders.
  2. The preset file's `title`/`description` - what the installed card's
     header shows.
  3. `web/src/locales/en/cards.json` `<card_type>.title` - a mirror copy
     consumed only by the i18n gate's preset-only branch.

Before the #1124 gate arm, nothing compared the values: the registry
shipped `cncf-cilium` as "Cilium Status" on the tile and "Cilium" on the
installed card, four CNCF presets carried differently-worded descriptions
on the two sites, and five locale titles disagreed with the preset files
they mirror. These tests pin the corrected state and the validator's
behavior so the class cannot return.
"""

import json

import pytest

from tests.repo_paths import REGISTRY_PATH, REPO_ROOT
from tests.validate_helpers import Results, _mod

CARDS_LOCALE_PATH = REPO_ROOT / "web/src-legacy-placeholder"


def _load(path):
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


@pytest.fixture(scope="module")
def registry():
    return _load(REGISTRY_PATH)


@pytest.fixture(scope="module")
def cards_locale():
    return _load(REPO_ROOT / "web" / "src" / "locales" / "en" / "cards.json")


def _preset_file(entry):
    for d in ("presets", "card-presets"):
        p = REPO_ROOT / d / f"{entry['id']}.json"
        if p.is_file():
            return p
    return None


def _card_preset_entries(registry):
    return [e for e in registry.get("presets", [])
            if e.get("type") == "card-preset"]


def test_registry_preset_names_match_preset_file_titles(registry):
    """Tile name must equal the installed card's title (site 1 vs 2)."""
    mismatched = []
    for entry in _card_preset_entries(registry):
        preset_file = _preset_file(entry)
        if preset_file is None:
            continue  # reachability is a sibling suite's finding
        preset = _load(preset_file)
        if preset.get("title") != entry.get("name"):
            mismatched.append(
                (entry["id"], entry.get("name"), preset.get("title"))
            )
    assert not mismatched, (
        "registry preset entries whose tile name does not match the "
        f"preset file's installed-card title: {mismatched}"
    )


def test_registry_preset_descriptions_match_when_both_carried(registry):
    """When both sites carry a description, they must agree (site 1 vs 2).

    Descriptions that exist only in the registry (63 CNCF presets) are
    out of scope: there is nothing to disagree with.
    """
    mismatched = []
    for entry in _card_preset_entries(registry):
        preset_file = _preset_file(entry)
        if preset_file is None:
            continue
        preset = _load(preset_file)
        file_desc = preset.get("description")
        reg_desc = entry.get("description")
        if (isinstance(file_desc, str) and file_desc
                and isinstance(reg_desc, str) and reg_desc
                and file_desc != reg_desc):
            mismatched.append((entry["id"], reg_desc, file_desc))
    assert not mismatched, (
        "registry preset entries whose description differs from the "
        f"preset file's description: {mismatched}"
    )


def test_locale_titles_match_unambiguous_preset_titles(registry, cards_locale):
    """cards.json title must mirror the preset file's title (site 3 vs 2).

    A card_type shared by two differently-titled presets (cluster_health,
    kubeflow_status) cannot have a single card_type-keyed locale title and
    is skipped; every other locale title must agree with the one preset
    that carries it.
    """
    titles_by_card_type = {}
    for entry in _card_preset_entries(registry):
        preset_file = _preset_file(entry)
        if preset_file is None:
            continue
        preset = _load(preset_file)
        ct = preset.get("card_type")
        if isinstance(ct, str):
            titles_by_card_type.setdefault(ct, set()).add(preset.get("title"))

    mismatched = []
    for entry in _card_preset_entries(registry):
        preset_file = _preset_file(entry)
        if preset_file is None:
            continue
        preset = _load(preset_file)
        ct = preset.get("card_type")
        if len(titles_by_card_type.get(ct, set())) != 1:
            continue  # ambiguous: two presets, two titles, one locale key
        locale_entry = cards_locale.get(ct)
        if not isinstance(locale_entry, dict):
            continue  # missing locale copy is the i18n gate's finding
        if locale_entry.get("title") != preset.get("title"):
            mismatched.append(
                (entry["id"], ct, locale_entry.get("title"),
                 preset.get("title"))
            )
    assert not mismatched, (
        "cards.json locale titles that disagree with the preset files "
        f"they mirror: {mismatched}"
    )


# ── unit tests for the validator arm itself ──────────────────────────

check_preset_metadata_consistency = _mod.check_preset_metadata_consistency


def _make_tree(tmp_path, presets, locale=None, registry_name=None):
    """Build a minimal marketplace tree with one card-preset entry."""
    (tmp_path / "presets").mkdir()
    preset_id, preset_payload = presets[0]
    (tmp_path / "presets" / f"{preset_id}.json").write_text(
        json.dumps(preset_payload)
    )
    entry = {
        "id": preset_id,
        "type": "card-preset",
        "name": registry_name if registry_name is not None
        else preset_payload.get("title"),
        "description": "registry description",
    }
    registry = {"version": "2.0.0", "items": [], "presets": [entry]}
    (tmp_path / "registry.json").write_text(json.dumps(registry))
    if locale is not None:
        locale_dir = tmp_path / "web" / "src" / "locales" / "en"
        locale_dir.mkdir(parents=True)
        (locale_dir / "cards.json").write_text(json.dumps(locale))
    return tmp_path


def test_validator_passes_when_all_sites_agree(tmp_path):
    preset = ("demo-card", {
        "format": "kc-card-preset-v1", "card_type": "demo_status",
        "title": "Demo Card", "config": {},
    })
    tree = _make_tree(tmp_path, [preset],
                      locale={"demo_status": {"title": "Demo Card"}})
    results = Results()
    check_preset_metadata_consistency(str(tree), results)
    assert not results.errors, f"unexpected errors: {results.errors}"
    assert any(cat == "preset-metadata" for cat, _ in results.passes)


def test_validator_fails_on_tile_name_vs_title_drift(tmp_path):
    # Red-first shape of the cncf-cilium finding: tile "Cilium Status",
    # installed card "Cilium".
    preset = ("demo-card", {
        "format": "kc-card-preset-v1", "card_type": "demo_status",
        "title": "Cilium", "config": {},
    })
    tree = _make_tree(tmp_path, [preset], registry_name="Cilium Status")
    results = Results()
    check_preset_metadata_consistency(str(tree), results)
    assert any("does not match the preset file's title" in m
               for _, m in results.errors), results.errors


def test_validator_fails_on_description_drift(tmp_path):
    # Red-first shape of the cncf-cubefs finding: both sides carry a
    # differently-worded description.
    preset = ("demo-card", {
        "format": "kc-card-preset-v1", "card_type": "demo_status",
        "title": "Demo Card", "description": "file wording",
        "config": {},
    })
    tree = _make_tree(tmp_path, [preset])
    results = Results()
    check_preset_metadata_consistency(str(tree), results)
    assert any("does not match the preset file's description" in m
               for _, m in results.errors), results.errors


def test_validator_allows_registry_only_description(tmp_path):
    # The 63 CNCF presets carry a description only in registry.json; the
    # arm must not force a back-fill to turn on.
    preset = ("demo-card", {
        "format": "kc-card-preset-v1", "card_type": "demo_status",
        "title": "Demo Card", "config": {},
    })
    tree = _make_tree(tmp_path, [preset])
    results = Results()
    check_preset_metadata_consistency(str(tree), results)
    assert not any("description" in m for _, m in results.errors), (
        results.errors
    )


def test_validator_fails_on_locale_title_drift(tmp_path):
    # Red-first shape of the pod_issues finding: locale "Pod Issues"
    # against preset "Pod Health Monitor".
    preset = ("demo-card", {
        "format": "kc-card-preset-v1", "card_type": "pod_issues",
        "title": "Pod Health Monitor", "config": {},
    })
    tree = _make_tree(tmp_path, [preset],
                      locale={"pod_issues": {"title": "Pod Issues"}})
    results = Results()
    check_preset_metadata_consistency(str(tree), results)
    assert any("cards.json locale title" in m for _, m in results.errors), (
        results.errors
    )


def test_validator_skips_ambiguous_shared_card_type(tmp_path):
    # cluster_health is shared by two differently-titled presets; the
    # card_type-keyed locale key cannot mirror both, so neither is
    # compared against it.
    for i, (pid, title) in enumerate(
        [("cluster-overview", "Cluster Overview"),
         ("cncf-kubernetes", "Kubernetes Cluster Health")]
    ):
        (tmp_path / "presets").mkdir(exist_ok=True)
        (tmp_path / "presets" / f"{pid}.json").write_text(json.dumps({
            "format": "kc-card-preset-v1", "card_type": "cluster_health",
            "title": title, "config": {},
        }))
        entry = {"id": pid, "type": "card-preset", "name": title,
                 "description": "d"}
        reg_key = "registry.json"
        if i == 0:
            (tmp_path / reg_key).write_text(json.dumps(
                {"version": "2.0.0", "items": [], "presets": [entry]}))
        else:
            existing = json.loads((tmp_path / reg_key).read_text())
            existing["presets"].append(entry)
            (tmp_path / reg_key).write_text(json.dumps(existing))
    locale_dir = tmp_path / "web" / "src" / "locales" / "en"
    locale_dir.mkdir(parents=True)
    (locale_dir / "cards.json").write_text(json.dumps(
        {"cluster_health": {"title": "Cluster Health"}}))
    results = Results()
    check_preset_metadata_consistency(str(tmp_path), results)
    assert not results.errors, results.errors
