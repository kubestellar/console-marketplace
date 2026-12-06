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


class TestPresetMetadataDegenerateInputs:
    """Defensive branches of ``check_preset_metadata_consistency``.

    Each branch mirrors a sibling arm's existing finding, so the arm
    itself must stay silent (no error, no pass) rather than double-
    report: a broken registry is ``check_registry_consistency``'s
    finding, a missing preset file is ``check_registry_consistency``'s,
    and an unparsable preset file is ``check_json_syntax``'s.
    """

    def _run(self, base):
        results = Results()
        check_preset_metadata_consistency(str(base), results)
        return results

    def test_invalid_registry_json_returns_silently(self, tmp_path):
        # A registry that does not parse is check_registry_consistency's
        # finding; the arm must not raise or double-report.
        (tmp_path / "registry.json").write_text("{not json")
        results = self._run(tmp_path)
        assert results.errors == [] and results.passes == []

    def test_missing_registry_returns_silently(self, tmp_path):
        # load_json reports FileNotFound the same way; partial checkouts
        # must not crash the whole gate.
        results = self._run(tmp_path)
        assert results.errors == [] and results.passes == []

    def test_non_card_preset_entries_are_ignored(self, tmp_path):
        # theme-preset / dashboard entries share the presets[] list; only
        # card-preset entries with string ids are in scope.
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [
                {"id": "a-theme", "type": "theme-preset", "name": "T"},
                {"id": 42, "type": "card-preset", "name": "N"},
            ],
        }))
        results = self._run(tmp_path)
        assert results.errors == []
        assert any("Checked 0" in m for _, m in results.passes)

    def test_missing_preset_file_is_skipped(self, tmp_path):
        # The registry names a preset whose file does not exist under
        # presets/ or card-presets/; file existence is the registry-
        # consistency arm's finding, not this arm's.
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "ghost-card", "type": "card-preset",
                "name": "Ghost", "description": "d",
            }],
        }))
        results = self._run(tmp_path)
        assert results.errors == []
        assert any("Checked 0" in m for _, m in results.passes)

    def test_unparsable_preset_file_is_skipped(self, tmp_path):
        # A preset file that fails to parse is check_json_syntax's
        # finding; the arm must skip it without crashing.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "broken-card.json").write_text("{nope")
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "broken-card", "type": "card-preset",
                "name": "Broken", "description": "d",
            }],
        }))
        results = self._run(tmp_path)
        assert results.errors == []
        assert any("Checked 0" in m for _, m in results.passes)

    def test_non_dict_preset_file_is_skipped(self, tmp_path):
        # A preset file that parses to a JSON array is shape-invalid;
        # that is the schema arm's finding, so this arm skips it.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "list-card.json").write_text("[1, 2]")
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "list-card", "type": "card-preset",
                "name": "List", "description": "d",
            }],
        }))
        results = self._run(tmp_path)
        assert results.errors == []
        assert any("Checked 0" in m for _, m in results.passes)

    def test_preset_file_found_in_card_presets_dir(self, tmp_path):
        # The path search must fall through presets/ to card-presets/,
        # the same two-directory rule the registry-consistency arm uses.
        (tmp_path / "card-presets").mkdir()
        (tmp_path / "card-presets" / "first-party.json").write_text(
            json.dumps({
                "format": "kc-card-preset-v1",
                "card_type": "first_party_status",
                "title": "First Party", "config": {},
            })
        )
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "first-party", "type": "card-preset",
                "name": "First Party", "description": "d",
            }],
        }))
        results = self._run(tmp_path)
        assert not results.errors, results.errors
        assert any("Checked 1" in m for _, m in results.passes)

    def test_locale_file_that_fails_to_parse_is_ignored(self, tmp_path):
        # An unparsable cards.json is the i18n gate's finding; the arm
        # must treat the locale as empty rather than crash.
        _write_conforming_tree(tmp_path)
        locale_dir = tmp_path / "web" / "src" / "locales" / "en"
        locale_dir.mkdir(parents=True)
        (locale_dir / "cards.json").write_text("{bad")
        results = self._run(tmp_path)
        assert not results.errors, results.errors

    def test_locale_file_that_is_a_list_is_ignored(self, tmp_path):
        # A non-dict cards.json is equally the i18n gate's finding.
        _write_conforming_tree(tmp_path)
        locale_dir = tmp_path / "web" / "src" / "locales" / "en"
        locale_dir.mkdir(parents=True)
        (locale_dir / "cards.json").write_text("[]")
        results = self._run(tmp_path)
        assert not results.errors, results.errors

    def test_locale_entry_not_a_dict_is_skipped(self, tmp_path):
        # cards.json maps card_type to an object; a bare string entry is
        # malformed locale data (the i18n gate's finding), and this arm
        # must not crash on it.
        _write_conforming_tree(tmp_path)
        locale_dir = tmp_path / "web" / "src" / "locales" / "en"
        locale_dir.mkdir(parents=True)
        (locale_dir / "cards.json").write_text(
            json.dumps({"demo_status": "not an object"})
        )
        results = self._run(tmp_path)
        assert not results.errors, results.errors

    def test_locale_title_not_a_string_is_skipped(self, tmp_path):
        # A non-string title is malformed locale data; the arm must not
        # crash comparing it against the preset file's title.
        _write_conforming_tree(tmp_path)
        locale_dir = tmp_path / "web" / "src" / "locales" / "en"
        locale_dir.mkdir(parents=True)
        (locale_dir / "cards.json").write_text(
            json.dumps({"demo_status": {"title": 99}})
        )
        results = self._run(tmp_path)
        assert not results.errors, results.errors

    def test_preset_without_card_type_skips_locale_comparison(
            self, tmp_path):
        # A preset with no card_type cannot be looked up in the locale
        # at all; only the registry-vs-file comparisons apply.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "typeless.json").write_text(json.dumps({
            "format": "kc-card-preset-v1",
            "title": "Typeless", "config": {},
        }))
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "typeless", "type": "card-preset",
                "name": "Typeless", "description": "d",
            }],
        }))
        locale_dir = tmp_path / "web" / "src" / "locales" / "en"
        locale_dir.mkdir(parents=True)
        (locale_dir / "cards.json").write_text(json.dumps({}))
        results = self._run(tmp_path)
        assert not results.errors, results.errors
        assert any("Checked 1" in m for _, m in results.passes)

    def test_missing_locale_file_is_not_an_error(self, tmp_path):
        # A tree without web/src/locales/en/cards.json (the partial-
        # checkout path) skips the third site entirely.
        _write_conforming_tree(tmp_path)
        results = self._run(tmp_path)
        assert not results.errors, results.errors
        assert any("Checked 1" in m for _, m in results.passes)

    def test_non_string_preset_title_skips_name_comparison(self, tmp_path):
        # A preset file whose title is not a string (or absent) cannot
        # be compared to the registry name; the schema arm owns shape.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "numbered.json").write_text(json.dumps({
            "format": "kc-card-preset-v1", "card_type": "n_status",
            "title": 7, "config": {},
        }))
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "numbered", "type": "card-preset",
                "name": "Numbered", "description": "d",
            }],
        }))
        results = self._run(tmp_path)
        # The numeric title is not equal to the registry name, but the
        # isinstance guard means no error fires here.
        assert not any("does not match the preset file's title" in m
                       for _, m in results.errors), results.errors

    def test_non_string_registry_name_skips_name_comparison(self, tmp_path):
        # A registry entry whose name is not a string is the schema
        # arm's finding.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "named.json").write_text(json.dumps({
            "format": "kc-card-preset-v1", "card_type": "s_status",
            "title": "Named", "config": {},
        }))
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "named", "type": "card-preset",
                "name": {"nested": "object"}, "description": "d",
            }],
        }))
        results = self._run(tmp_path)
        assert not any("does not match the preset file's title" in m
                       for _, m in results.errors), results.errors

    def test_empty_preset_description_skips_comparison(self, tmp_path):
        # An empty-string description in the preset file is treated as
        # absent, matching how the registry-only descriptions behave.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "blank-desc.json").write_text(json.dumps({
            "format": "kc-card-preset-v1", "card_type": "b_status",
            "title": "Blank", "description": "", "config": {},
        }))
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "blank-desc", "type": "card-preset",
                "name": "Blank", "description": "registry wording",
            }],
        }))
        results = self._run(tmp_path)
        assert not any("description" in m for _, m in results.errors), (
            results.errors
        )

    def test_preset_only_description_skips_comparison(self, tmp_path):
        # The mirror of the 63-CNCF-preset case: the preset file carries
        # a description the registry does not. Nothing to compare.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "file-only.json").write_text(json.dumps({
            "format": "kc-card-preset-v1", "card_type": "f_status",
            "title": "File Only", "description": "file wording",
            "config": {},
        }))
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "file-only", "type": "card-preset",
                "name": "File Only",
            }],
        }))
        results = self._run(tmp_path)
        assert not any("description" in m for _, m in results.errors), (
            results.errors
        )

    def test_empty_registry_description_skips_comparison(self, tmp_path):
        # An empty-string registry description is treated as absent.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "reg-blank.json").write_text(json.dumps({
            "format": "kc-card-preset-v1", "card_type": "r_status",
            "title": "Reg Blank", "description": "file wording",
            "config": {},
        }))
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "reg-blank", "type": "card-preset",
                "name": "Reg Blank", "description": "",
            }],
        }))
        results = self._run(tmp_path)
        assert not any("description" in m for _, m in results.errors), (
            results.errors
        )

    def test_equal_descriptions_on_both_sites_pass(self, tmp_path):
        # Both sites carry the same wording: no error, no warning.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "agreeing.json").write_text(json.dumps({
            "format": "kc-card-preset-v1", "card_type": "a_status",
            "title": "Agreeing", "description": "shared wording",
            "config": {},
        }))
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "agreeing", "type": "card-preset",
                "name": "Agreeing", "description": "shared wording",
            }],
        }))
        results = self._run(tmp_path)
        assert not any("description" in m for _, m in results.errors), (
            results.errors
        )

    def test_non_string_preset_title_skips_locale_comparison(
            self, tmp_path):
        # The locale carries a valid string title but the preset file's
        # title is not a string: the comparison is skipped, not crashed.
        (tmp_path / "presets").mkdir()
        (tmp_path / "presets" / "titled.json").write_text(json.dumps({
            "format": "kc-card-preset-v1", "card_type": "t_status",
            "title": 7, "config": {},
        }))
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
            "presets": [{
                "id": "titled", "type": "card-preset",
                "name": "Titled", "description": "d",
            }],
        }))
        locale_dir = tmp_path / "web" / "src" / "locales" / "en"
        locale_dir.mkdir(parents=True)
        (locale_dir / "cards.json").write_text(
            json.dumps({"t_status": {"title": "Titled"}})
        )
        results = self._run(tmp_path)
        assert not any("cards.json locale title" in m
                       for _, m in results.errors), results.errors

    def test_registry_without_presets_key_checks_nothing(self, tmp_path):
        # A registry with no presets list (or an empty one) leaves both
        # iteration loops unentered: zero checked, still an ok record.
        (tmp_path / "registry.json").write_text(json.dumps({
            "version": "2.0.0", "items": [],
        }))
        results = self._run(tmp_path)
        assert results.errors == []
        assert any("Checked 0" in m for _, m in results.passes)


def _write_conforming_tree(tmp_path):
    """Write a one-preset tree whose registry and preset file agree.

    The locale-comparison tests overwrite cards.json with malformed
    shapes, so the base tree ships without one.
    """
    (tmp_path / "presets").mkdir()
    (tmp_path / "presets" / "demo-card.json").write_text(json.dumps({
        "format": "kc-card-preset-v1", "card_type": "demo_status",
        "title": "Demo Card", "config": {},
    }))
    (tmp_path / "registry.json").write_text(json.dumps({
        "version": "2.0.0", "items": [],
        "presets": [{
            "id": "demo-card", "type": "card-preset",
            "name": "Demo Card", "description": "d",
        }],
    }))
