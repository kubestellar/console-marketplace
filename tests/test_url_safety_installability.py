"""Installable-target gate for card-preset downloadUrls (issue #1134).

Covers ``check_installability`` in ``url_safety.py``: the fetched
payload's parseability, the ``kc-card-preset-v1`` schema shape, the
resolution of the payload's ``card_type`` against console's card
registry, and the visible skips (offline, fetch failure, non-SHA pins)
that mirror ``check_pinned_content``'s degrade rules.

The ``TestDashboardInstallability`` class covers the dashboard arm
(issue #1434): every ``cards[].card_type`` in a dashboard payload must
resolve in console's registry, with SHA-pinned dashboards fetched like
presets and ``main``-tracking ones resolved against the working-tree
``<id>/dashboard.json``.
"""
from __future__ import annotations

import json
import sys
import os as _os

import pytest

from tests.conftest import load_validate_marketplace

_mod = load_validate_marketplace()

# The implementation package is reachable via the hyphenated shim's own
# path bootstrap (same pattern as test_url_safety_pinned_content.py).
import sys as _sys
_sys.path.insert(0, _os.path.join(_os.path.dirname(__file__), "..", "scripts"))

check_installability = _mod.check_installability
Results = _mod.Results

PIN = "56de485a64b85316429ad5d82db018a12c1df2fd"


def _url(rel):
    return (f"https://raw.githubusercontent.com/kubestellar/"
            f"console-marketplace/{PIN}/{rel}")


def _make_base(tmp_path, entries):
    base = tmp_path / "marketplace"
    base.mkdir()
    registry = {"items": [], "presets": entries, "updatedAt": "2026-01-01T00:00:00Z"}
    (base / "registry.json").write_text(json.dumps(registry))
    return base


def _make_console(tmp_path, card_types):
    """A minimal console checkout whose published manifest resolves `card_types`.

    Uses console's ``card-registry-manifest.json`` (the schema-versioned
    contract ``get_all_console_card_types`` prefers) so the fixture does
    not depend on the TS-regex fallback's snake_case extraction rules.
    """
    console = tmp_path / "console"
    cards_dir = console / "web/src/components/cards"
    cards_dir.mkdir(parents=True)
    (cards_dir / "card-registry-manifest.json").write_text(
        json.dumps({"schemaVersion": 1, "cardTypes": sorted(card_types)}))
    return console


def _payload(card_type="pods", title="Pods", fmt="kc-card-preset-v1"):
    return json.dumps({"format": fmt, "card_type": card_type, "title": title})


@pytest.fixture
def base_and_console(tmp_path):
    base = _make_base(
        tmp_path,
        entries=[{"id": "pods", "type": "card-preset",
                  "downloadUrl": _url("card-presets/pods.json")}],
    )
    console = _make_console(tmp_path, {"pods", "cluster_health"})
    return base, console


class TestCheckInstallability:
    def test_installable_payload_records_ok(self, base_and_console):
        base, console = base_and_console
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (_payload().encode(), None))
        assert any(cat == "installability" for cat, _ in results.passes)
        assert not any(cat == "installability" for cat, _ in results.errors)

    def test_unresolvable_card_type_records_error(self, base_and_console):
        """The failure the epic's requirement exists to prevent: a payload
        whose card_type is absent from console's registry installs as an
        empty card, so it must fail the check, not pass it."""
        base, console = base_and_console
        results = Results()
        check_installability(
            str(base), results, str(console),
            fetch=lambda url: (_payload(card_type="ghost_card").encode(), None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("not found in console card registry" in m for m in errs)

    def test_wrong_format_records_error(self, base_and_console):
        base, console = base_and_console
        results = Results()
        check_installability(
            str(base), results, str(console),
            fetch=lambda url: (_payload(fmt="kc-dashboard-v1").encode(), None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("format must be 'kc-card-preset-v1'" in m for m in errs)

    def test_missing_card_type_and_title_record_errors(self, base_and_console):
        base, console = base_and_console
        results = Results()
        payload = json.dumps({"format": "kc-card-preset-v1"})
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("missing or empty 'card_type'" in m for m in errs)
        assert any("missing or empty 'title'" in m for m in errs)

    def test_unparseable_payload_records_error(self, base_and_console):
        base, console = base_and_console
        results = Results()
        check_installability(
            str(base), results, str(console),
            fetch=lambda url: (b"{not json", None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("not parseable JSON" in m for m in errs)

    def test_non_object_payload_records_error(self, base_and_console):
        base, console = base_and_console
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (b"[1, 2, 3]", None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("not a JSON object" in m for m in errs)

    def test_fetch_failure_degrades_to_warning_not_error(self, base_and_console):
        base, console = base_and_console
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (None, "offline: network check skipped"))
        warns = [msg for cat, msg in results.warnings if cat == "installability"]
        assert any("could not fetch payload" in m for m in warns)
        assert not any(cat == "installability" for cat, _ in results.errors)

    def test_non_sha_pin_is_skipped_visibly(self, tmp_path):
        base = _make_base(
            tmp_path,
            entries=[{"id": "live", "type": "card-preset",
                      "downloadUrl": "https://raw.githubusercontent.com/kubestellar/"
                                     "console-marketplace/main/card-presets/live.json"}],
        )
        console = _make_console(tmp_path, {"pods"})
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (_payload().encode(), None))
        warns = [msg for cat, msg in results.warnings if cat == "installability"]
        assert any("not SHA-pinned" in m for m in warns)
        assert not any(cat == "installability" for cat, _ in results.errors)

    def test_non_preset_entries_are_ignored(self, base_and_console):
        """Themes and dashboards are not the installability contract's
        surface; only card-preset entries are checked."""
        base, console = base_and_console
        registry = json.loads((base / "registry.json").read_text())
        registry["presets"].append(
            {"id": "midnight", "type": "theme",
             "downloadUrl": _url("themes/midnight-blue.json")})
        (base / "registry.json").write_text(json.dumps(registry))
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (_payload().encode(), None))
        # Only the pods entry produced findings; the theme produced none.
        msgs = [msg for cat, msg in results.passes if cat == "installability"]
        assert all("midnight" not in m for m in msgs)

    def test_empty_console_registry_records_error(self, tmp_path):
        base = _make_base(
            tmp_path,
            entries=[{"id": "pods", "type": "card-preset",
                      "downloadUrl": _url("card-presets/pods.json")}],
        )
        empty_console = tmp_path / "console-empty"
        (empty_console / "web/src/components/cards").mkdir(parents=True)
        results = Results()
        check_installability(str(base), results, str(empty_console),
                             fetch=lambda url: (_payload().encode(), None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("cannot resolve payload card_types" in m for m in errs)

    def test_placeholder_payload_card_type_warns_not_errors(self, tmp_path):
        """A payload whose card_type is unregistered but declares
        ``_placeholder: true`` follows the same ruling as
        check_card_type_existence's fallback: recognized dynamic-card
        pattern, warning not error."""
        base = _make_base(
            tmp_path,
            entries=[{"id": "kubeflow", "type": "card-preset",
                      "downloadUrl": _url("presets/cncf-kubeflow.json")}],
        )
        console = _make_console(tmp_path, {"pod_issues"})
        results = Results()
        payload = json.dumps({"format": "kc-card-preset-v1",
                              "card_type": "kubeflow_status",
                              "title": "Kubeflow",
                              "config": {}, "_placeholder": True})
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        warns = [msg for cat, msg in results.warnings if cat == "installability"]
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("recognized placeholder/local-component pattern" in m
                   for m in warns)
        assert not errs

    def test_local_component_dir_card_type_warns_not_errors(self, tmp_path):
        """A payload whose card_type has a marketplace-local component
        directory is a local implementation, not an error - the same
        classification check_card_type_existence applies."""
        base = _make_base(
            tmp_path,
            entries=[{"id": "kubeflow", "type": "card-preset",
                      "downloadUrl": _url("card-presets/kubeflow.json")}],
        )
        # No _placeholder flag in the payload...
        console = _make_console(tmp_path, {"pod_issues"})
        # ...but the marketplace carries a local component directory.
        comp_dir = base / "web/src/components/cards/kubeflow_status"
        comp_dir.mkdir(parents=True)
        results = Results()
        payload = json.dumps({"format": "kc-card-preset-v1",
                              "card_type": "kubeflow_status",
                              "title": "Kubeflow", "config": {}})
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        warns = [msg for cat, msg in results.warnings if cat == "installability"]
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("recognized placeholder/local-component pattern" in m
                   for m in warns)
        assert not errs

    def test_non_string_card_type_list_records_error_not_crash(self, tmp_path):
        """Fetched bytes are untrusted: a payload whose card_type is a
        list (truthy, so it passes the tree-side schema gate's shape
        check) must be an installability error, not a TypeError that
        aborts the whole nightly run (issue review: unhashable type)."""
        base = _make_base(
            tmp_path,
            entries=[{"id": "weird", "type": "card-preset",
                      "downloadUrl": _url("presets/weird.json")}],
        )
        console = _make_console(tmp_path, {"pods"})
        results = Results()
        payload = json.dumps({"format": "kc-card-preset-v1",
                              "card_type": ["pods"], "title": "Weird"})
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("card_type must be a string, got list" in m for m in errs)

    def test_non_string_card_type_int_records_error_not_crash(self, tmp_path):
        """The int variant of the same malformed payload: it passes the
        truthy schema shape, then raised `join() argument must be str`
        before the type guard existed."""
        base = _make_base(
            tmp_path,
            entries=[{"id": "weird", "type": "card-preset",
                      "downloadUrl": _url("presets/weird.json")}],
        )
        console = _make_console(tmp_path, {"pods"})
        results = Results()
        payload = json.dumps({"format": "kc-card-preset-v1",
                              "card_type": 5, "title": "Weird"})
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("card_type must be a string, got int" in m for m in errs)

    def test_empty_non_string_card_type_is_left_to_schema_issues(self, tmp_path):
        """A falsy non-string card_type (None, empty list) is already
        reported by the 'missing or empty card_type' shape issue; the
        type guard must not add a second, noisier message for it."""
        base = _make_base(
            tmp_path,
            entries=[{"id": "weird", "type": "card-preset",
                      "downloadUrl": _url("presets/weird.json")}],
        )
        console = _make_console(tmp_path, {"pods"})
        results = Results()
        payload = json.dumps({"format": "kc-card-preset-v1",
                              "card_type": [], "title": "Weird"})
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("missing or empty 'card_type'" in m for m in errs)
        assert not any("card_type must be a string" in m for m in errs)

    def test_offline_kwarg_skips_visibly(self, tmp_path):
        """The ``offline=`` degrade rule mirrors check_pinned_content's:
        with no injected fetch, an explicitly-offline caller must get the
        visible skip warning, not a network call (closes the uncovered
        ``if offline is None:`` false arm — the coverage gate requires
        it)."""
        base = _make_base(
            tmp_path,
            entries=[{"id": "pods", "type": "card-preset",
                      "downloadUrl": _url("card-presets/pods.json")}],
        )
        console = _make_console(tmp_path, {"pods"})
        results = Results()
        check_installability(str(base), results, str(console), offline=True)
        warns = [msg for cat, msg in results.warnings
                 if cat == "installability"]
        assert any("could not fetch payload" in m and "offline" in m
                   for m in warns)
        assert not any(cat == "installability" for cat, _ in results.errors)

    def test_placeholder_entry_is_not_also_counted_installable(self, tmp_path):
        """A placeholder entry warns that it installs as an empty card;
        it must not ALSO record a per-entry ok and be counted in the
        closing 'verified installable' summary (the fetch-failure and
        non-SHA branches continue; so must this one)."""
        base = _make_base(
            tmp_path,
            entries=[{"id": "kubeflow", "type": "card-preset",
                      "downloadUrl": _url("presets/cncf-kubeflow.json")}],
        )
        console = _make_console(tmp_path, {"pod_issues"})
        results = Results()
        payload = json.dumps({"format": "kc-card-preset-v1",
                              "card_type": "kubeflow_status",
                              "title": "Kubeflow",
                              "config": {}, "_placeholder": True})
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        msgs = [msg for cat, msg in results.passes if cat == "installability"]
        assert not any("kubeflow" in m for m in msgs)
        assert not any("verified installable" in m for m in msgs)

    def test_malformed_registry_json_returns_silently(self, tmp_path):
        """A registry.json that does not parse is json-syntax's error to
        report; the fetch checks return without findings, exactly as
        check_pinned_content and check_download_urls do."""
        base = _make_base(
            tmp_path,
            entries=[{"id": "pods", "type": "card-preset",
                      "downloadUrl": _url("card-presets/pods.json")}],
        )
        (base / "registry.json").write_text("{not json")
        console = _make_console(tmp_path, {"pods"})
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (_payload().encode(), None))
        assert not any(cat == "installability"
                       for cat, _ in results.errors)
        assert not any(cat == "installability"
                       for cat, _ in results.passes)


def _dashboard_payload(card_types):
    return json.dumps({
        "format": "kc-dashboard-v1",
        "name": "Dash",
        "cards": [{"card_type": ct, "config": {},
                   "position": {"x": 0, "y": 0, "w": 6, "h": 4}}
                  for ct in card_types],
    })


def _make_dashboard_base(tmp_path, dashboards, presets=()):
    """A marketplace base whose registry carries the given dashboards.

    ``dashboards`` is a list of (id, url) pairs; for each, a working-tree
    ``dashboards/<id>/dashboard.json`` is written only when the id
    appears in ``tree_files`` (callers use this to model the
    main-tracking arm and the missing-file arm).
    """
    base = tmp_path / "marketplace"
    base.mkdir()
    registry = {"items": dashboards, "presets": list(presets),
                "updatedAt": "2026-01-01T00:00:00Z"}
    (base / "registry.json").write_text(json.dumps(registry))
    return base


def _write_tree_dashboard(base, entry_id, card_types):
    dash_dir = base / "dashboards" / entry_id
    dash_dir.mkdir(parents=True)
    (dash_dir / "dashboard.json").write_text(
        _dashboard_payload(card_types))


class TestDashboardInstallability:
    """The dashboard arm added by issue #1434: dashboards' cards[].card_type
    lists resolve against console's registry through the same check the
    card-preset loop uses."""

    def _entry(self, entry_id, url):
        return {"id": entry_id, "type": "dashboard", "downloadUrl": url}

    def test_resolved_dashboard_records_ok(self, tmp_path):
        """A SHA-pinned dashboard whose every cards[].card_type resolves
        in console's registry is verified installable, exactly like a
        preset."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry("sre", _url("dashboards/sre/dashboard.json"))])
        console = _make_console(tmp_path, {"cluster_health", "top_pods"})
        results = Results()
        payload = _dashboard_payload(["cluster_health", "top_pods"])
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        msgs = [msg for cat, msg in results.passes if cat == "installability"]
        assert any("'sre': all 2 card types resolve" in m for m in msgs)
        assert not any(cat == "installability" for cat, _ in results.errors)

    def test_unresolvable_dashboard_card_type_records_error(self, tmp_path):
        """The failure the arm exists to prevent (issue #1434): a console
        card-type removal/rename leaves a dashboard's card as an empty
        slot with every other gate green - the installability check must
        fail it, naming the offending cards[] index and type."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry("sre", _url("dashboards/sre/dashboard.json"))])
        console = _make_console(tmp_path, {"cluster_health"})
        results = Results()
        payload = _dashboard_payload(["cluster_health", "ghost_card"])
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("cards[1] card_type 'ghost_card' not found in console "
                   "card registry" in m for m in errs)
        assert not any(cat == "installability" for cat, _ in results.passes)

    def test_unparseable_dashboard_payload_records_error(self, tmp_path):
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry("sre", _url("dashboards/sre/dashboard.json"))])
        console = _make_console(tmp_path, {"cluster_health"})
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (b"{not json", None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("'sre': payload is not parseable JSON" in m for m in errs)

    def test_fetch_failure_degrades_to_warning_not_error(self, tmp_path):
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry("sre", _url("dashboards/sre/dashboard.json"))])
        console = _make_console(tmp_path, {"cluster_health"})
        results = Results()
        check_installability(
            str(base), results, str(console),
            fetch=lambda url: (None, "offline: network check skipped"))
        warns = [msg for cat, msg in results.warnings if cat == "installability"]
        assert any("could not fetch payload" in m for m in warns)
        assert not any(cat == "installability" for cat, _ in results.errors)

    def test_main_ref_dashboard_resolves_against_working_tree(self, tmp_path):
        """The submission dwell window: a main-tracking entry's payload is
        never fetched (the existing non-SHA skip warning fires for the
        preset arm), but the dashboard arm reads the working-tree
        ``<id>/dashboard.json`` - the file ``main`` serves and the next
        re-pin hashes - so a bad card_type is caught during the window."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry(
                "gpu", "https://raw.githubusercontent.com/kubestellar/"
                        "console-marketplace/main/dashboards/gpu/dashboard.json")])
        _write_tree_dashboard(base, "gpu", ["gpu_inventory", "gpu_overview"])
        console = _make_console(tmp_path, {"gpu_inventory", "gpu_overview"})
        results = Results()
        fetched = []

        def _fetch(url):
            fetched.append(url)
            return (b"{}", None)

        check_installability(str(base), results, str(console), fetch=_fetch)
        # The main-tracking entry is resolved from the tree, not fetched.
        assert not any("gpu" in u for u in fetched)
        msgs = [msg for cat, msg in results.passes if cat == "installability"]
        assert any("'gpu': all 2 card types resolve" in m for m in msgs)
        assert not any(cat == "installability" for cat, _ in results.errors)

    def test_main_ref_dashboard_unresolvable_tree_type_records_error(self, tmp_path):
        """The red arm of the tree resolution: a main-tracking dashboard
        whose tree file names a console-removed card_type fails the check
        today, not at the next re-pin."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry(
                "gpu", "https://raw.githubusercontent.com/kubestellar/"
                        "console-marketplace/main/dashboards/gpu/dashboard.json")])
        _write_tree_dashboard(base, "gpu", ["gpu_inventory", "ghost_card"])
        console = _make_console(tmp_path, {"gpu_inventory"})
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (b"{}", None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("cards[1] card_type 'ghost_card' not found in console "
                   "card registry" in m for m in errs)

    def test_local_component_dir_card_type_is_not_an_error(self, tmp_path):
        """The same local-component ruling as the preset arm: a
        marketplace-local component directory for the card type is a
        local implementation, not an installability failure."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry(
                "gpu", "https://raw.githubusercontent.com/kubestellar/"
                        "console-marketplace/main/dashboards/gpu/dashboard.json")])
        _write_tree_dashboard(base, "gpu", ["gpu_inventory", "local_status"])
        comp_dir = base / "web/src/components/cards/local_status"
        comp_dir.mkdir(parents=True)
        console = _make_console(tmp_path, {"gpu_inventory"})
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (b"{}", None))
        assert not any(cat == "installability" for cat, _ in results.errors)
        msgs = [msg for cat, msg in results.passes if cat == "installability"]
        assert any("'gpu': all 2 card types resolve" in m for m in msgs)

    def test_malformed_dashboard_cards_are_left_to_schema_checks(self, tmp_path):
        """A payload whose cards array is missing/not-a-list, or whose
        entries are non-objects / non-string card_types, is
        check_dashboard_schema's error to report; the dashboard arm
        skips those shapes without duplicating the findings."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry("sre", _url("dashboards/sre/dashboard.json"))])
        console = _make_console(tmp_path, {"cluster_health"})
        results = Results()
        # cards present but entries malformed: card 0 is not a dict,
        # card 1 has a non-string card_type, card 2 resolves fine.
        payload = json.dumps({
            "format": "kc-dashboard-v1", "name": "Dash",
            "cards": ["not-a-dict", {"card_type": 5}, {"card_type": "cluster_health"}],
        })
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        assert not any(cat == "installability" for cat, _ in results.errors)
        msgs = [msg for cat, msg in results.passes if cat == "installability"]
        assert any("'sre': all 3 card types resolve" in m for m in msgs)

    def test_missing_cards_array_is_left_to_schema_checks(self, tmp_path):
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry("sre", _url("dashboards/sre/dashboard.json"))])
        console = _make_console(tmp_path, {"cluster_health"})
        results = Results()
        payload = json.dumps({"format": "kc-dashboard-v1", "name": "Dash"})
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (payload.encode(), None))
        assert not any(cat == "installability" for cat, _ in results.errors)
        assert not any("'sre'" in m for cat, m in results.passes
                       if cat == "installability")

    def test_missing_tree_file_for_main_ref_is_left_to_consistency(self, tmp_path):
        """A main-tracking dashboard whose tree file does not exist gets
        no installability finding: check_registry_consistency owns the
        file-existence error."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry(
                "gpu", "https://raw.githubusercontent.com/kubestellar/"
                        "console-marketplace/main/dashboards/gpu/dashboard.json")])
        console = _make_console(tmp_path, {"gpu_inventory"})
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (b"{}", None))
        assert not any(cat == "installability" for cat, _ in results.errors)
        assert not any("gpu" in m for cat, m in results.passes
                       if cat == "installability")

    def test_unparseable_tree_file_for_main_ref_is_left_to_json_syntax(self, tmp_path):
        """A main-tracking dashboard whose tree file is not parseable JSON
        is check_json_syntax's error to report; the dashboard arm skips
        it without a duplicate finding."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry(
                "gpu", "https://raw.githubusercontent.com/kubestellar/"
                        "console-marketplace/main/dashboards/gpu/dashboard.json")])
        dash_dir = base / "dashboards" / "gpu"
        dash_dir.mkdir(parents=True)
        (dash_dir / "dashboard.json").write_text("{not json")
        console = _make_console(tmp_path, {"gpu_inventory"})
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (b"{}", None))
        assert not any(cat == "installability" for cat, _ in results.errors)
        assert not any("gpu" in m for cat, m in results.passes
                       if cat == "installability")

    def test_non_object_dashboard_payload_records_error(self, tmp_path):
        """A SHA-pinned dashboard whose fetched payload is a JSON array
        is not a dashboard object; the arm reports it like the preset
        loop's non-object branch does."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry("sre", _url("dashboards/sre/dashboard.json"))])
        console = _make_console(tmp_path, {"cluster_health"})
        results = Results()
        check_installability(str(base), results, str(console),
                             fetch=lambda url: (b"[1, 2, 3]", None))
        errs = [msg for cat, msg in results.errors if cat == "installability"]
        assert any("'sre': payload is not a JSON object" in m for m in errs)

    def test_summary_line_counts_both_entry_types(self, tmp_path):
        """The closing ok names both arms' counts (presets and dashboards)
        so the auto-qa grouped summary keeps one installability line."""
        base = _make_dashboard_base(
            tmp_path,
            dashboards=[self._entry("sre", _url("dashboards/sre/dashboard.json"))],
            presets=[{"id": "pods", "type": "card-preset",
                      "downloadUrl": _url("card-presets/pods.json")}])
        console = _make_console(tmp_path, {"pods", "cluster_health"})
        results = Results()
        dash = _dashboard_payload(["cluster_health"])

        def _fetch(url):
            if "dashboards/" in url:
                return (dash.encode(), None)
            return (_payload().encode(), None)

        check_installability(str(base), results, str(console), fetch=_fetch)
        msgs = [msg for cat, msg in results.passes if cat == "installability"]
        assert any("1 card-preset payload and 1 dashboard payload verified "
                   "installable" in m for m in msgs)
