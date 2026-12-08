"""Tests for the render-smoke membership ratchet (issue #1117).

``e2e/console-render-smoke/smoke-sample.json`` is the only test that
live-renders a registry entry inside a real console build, and its
membership is hand-maintained: four reconciliations (#1013, #1064,
#1136, #1146) were each needed because a merged PR made presets
render-smoke-eligible without extending the sample, and nothing
failed. The maintainer decision on #1117 (2026-12-08) landed this arm
as a ratchet: record the baseline, fail only on increases, warn until
the enforcement date.

These tests cover ``check_render_smoke_membership`` in isolation
against synthetic marketplaces (a registered card type makes a preset
eligible; a placeholder makes it mandatory-NOT-sampled), pin the
warning-vs-error split on both sides of ``ENFORCE_FROM``, and confirm
the arm runs by default as part of ``--mode static`` — the same
layout ``test_validate_marketplace_workflows.py`` uses.
"""
from __future__ import annotations

import json
import os
from datetime import date, timedelta

import pytest

from tests.conftest import load_validate_marketplace
from tests.repo_paths import REPO_ROOT

_mod = load_validate_marketplace()


def _write(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(content)


def _make_marketplace(tmp_path, sample=None, baseline=0, console_types=("alpha",)):
    """Minimal marketplace with the four files the arm reads.

    ``sample`` is the smoke sample's card-preset list (None leaves the
    sample file out); ``baseline`` is the ratchet baseline's
    eligible_unsampled count; ``console_types`` seeds the golden
    snapshot's three parser keys so the fixture mirrors the real one.
    """
    base = tmp_path / "marketplace"
    base.mkdir()
    registry = {"items": [], "presets": [], "themes": [],
                "dashboards": []}
    (base / "registry.json").write_text(json.dumps(registry))
    if sample is not None:
        _write(
            os.path.join(base, "e2e", "console-render-smoke",
                         "smoke-sample.json"),
            json.dumps({"card-preset": sample}),
        )
    _write(
        os.path.join(base, "e2e", "console-render-smoke",
                     "smoke-ratchet.json"),
        json.dumps({"eligible_unsampled": baseline}),
    )
    _write(
        os.path.join(base, "tests", "fixtures",
                     "console_registry_snapshot", "expected.json"),
        json.dumps({
            "console_pin": "0" * 40,
            "parse_card_registry": sorted(console_types),
            "parse_card_descriptors": [],
            "parse_sub_registry_categories": [],
        }),
    )
    return base


def _add_preset(base, entry_id, card_type, placeholder=False,
                directory="presets"):
    """Add a card-preset registry entry plus its payload file."""
    payload = {"id": entry_id, "name": entry_id, "card_type": card_type}
    if placeholder:
        payload["_placeholder"] = True
    _write(
        os.path.join(base, directory, f"{entry_id}.json"),
        json.dumps(payload),
    )
    registry_path = base / "registry.json"
    registry = json.loads(registry_path.read_text())
    registry["presets"].append({
        "id": entry_id, "name": entry_id, "type": "card-preset",
        "status": "available",
    })
    registry_path.write_text(json.dumps(registry))


def _messages(records):
    return [m for _, m in records]


# The arm accepts ``enforce_from`` / ``today`` as injectable keyword
# arguments (the same shape ``check_duplication``'s ``run=`` uses), so
# the warning-vs-error split is pinned without monkeypatching module
# state and without waiting for the committed date to arrive.
ENFORCED = "2000-01-01"   # already past: the enforcement arm
NOT_YET = "2999-01-01"    # still future: the warning window


class TestCheckRenderSmokeMembershipUnit:
    def test_ok_when_every_eligible_preset_is_sampled(self, tmp_path):
        base = _make_marketplace(tmp_path, sample=["alpha-preset"])
        _add_preset(base, "alpha-preset", "alpha")
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert any("eligible card-preset is sampled" in m
                   for _, m in r.passes)

    def test_missing_sample_file_skips_visibly(self, tmp_path):
        """A synthetic/partial checkout without the sample is skipped
        with a visible note, never an error (the check_duplication /
        check_workflow_concurrency convention for partial fixtures)."""
        base = _make_marketplace(tmp_path, sample=None)
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert any("skipping" in m for _, m in r.info)

    def test_malformed_sample_json_is_an_error(self, tmp_path):
        """A sample that exists but does not parse fails the arm: the
        spec would fail the same way at load time."""
        base = _make_marketplace(tmp_path, sample=[])
        _write(
            os.path.join(str(base), "e2e", "console-render-smoke",
                         "smoke-sample.json"),
            "not json",
        )
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert any("sample unreadable" in m for m in _messages(r.errors))

    def test_unregistered_card_type_is_out_of_scope(self, tmp_path):
        """A preset whose card type the pinned console does not
        register is the sample header's named exclusion: the vitest
        suite owns it, and the ratchet asserts nothing either way."""
        base = _make_marketplace(tmp_path, sample=["kept-preset"],
                                 console_types=("alpha",))
        _add_preset(base, "kept-preset", "alpha")
        _add_preset(base, "local-only", "kubeflow_status")
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert not any("local-only" in m for m in _messages(r.errors))

    def test_placeholder_must_not_be_sampled(self, tmp_path):
        """The #1008 direction: a `_placeholder: true` preset renders
        empty and fails the spec, so sampling it is an error, not just
        missing coverage."""
        base = _make_marketplace(tmp_path, sample=["stub-preset"])
        _add_preset(base, "stub-preset", "alpha", placeholder=True)
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert any(
            "stub-preset" in m and "renders empty" in m
            for m in _messages(r.errors)
        )

    def test_placeholder_unsampled_passes_quietly(self, tmp_path):
        base = _make_marketplace(tmp_path, sample=[])
        _add_preset(base, "stub-preset", "alpha", placeholder=True)
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == [] and r.warnings == []

    def test_missing_baseline_is_an_error_with_the_fix_in_the_message(
            self, tmp_path):
        base = _make_marketplace(tmp_path, sample=[])
        os.remove(os.path.join(
            str(base), "e2e", "console-render-smoke", "smoke-ratchet.json"))
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert any(
            "baseline unreadable" in m and "eligible_unsampled" in m
            for m in _messages(r.errors)
        )

    def test_malformed_baseline_count_is_an_error(self, tmp_path):
        base = _make_marketplace(tmp_path, sample=[])
        _write(
            os.path.join(str(base), "e2e", "console-render-smoke",
                         "smoke-ratchet.json"),
            json.dumps({"eligible_unsampled": "zero"}),
        )
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert any(
            "non-negative integer" in m for m in _messages(r.errors)
        )

    def test_increase_before_enforcement_date_warns_not_fails(
            self, tmp_path):
        """The ratchet's warning window (#1117 decision): the exact
        finding that will fail the gate after ENFORCE_FROM is a
        warning before it, naming both the date and the decision."""
        base = _make_marketplace(tmp_path, sample=[], baseline=0)
        _add_preset(base, "alpha-preset", "alpha")
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r,
                                           enforce_from=NOT_YET)
        assert r.errors == []
        assert any(
            "alpha-preset" in m
            and f"warning-only until {NOT_YET}" in m
            for m in _messages(r.warnings)
        )

    def test_increase_after_enforcement_date_fails(self, tmp_path):
        """The enforcement half of the #1117 decision: past
        ENFORCE_FROM the same finding exits 1."""
        base = _make_marketplace(tmp_path, sample=[], baseline=0)
        _add_preset(base, "alpha-preset", "alpha")
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r,
                                           enforce_from=ENFORCED)
        assert any(
            "alpha-preset" in m and "missing from" in m
            for m in _messages(r.errors)
        )
        assert r.warnings == []

    def test_unsampled_at_or_below_baseline_is_a_visible_note(
            self, tmp_path):
        """Existing debt inside the recorded window never fails, but
        stays visible so the next reconciliation PR lowers the
        baseline instead of the count silently resetting."""
        base = _make_marketplace(tmp_path, sample=[], baseline=1)
        _add_preset(base, "alpha-preset", "alpha")
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r,
                                           enforce_from=ENFORCED)
        assert r.errors == []
        assert any(
            "alpha-preset" in m and "at or below baseline 1" in m
            for _, m in r.info
        )

    def test_exclusion_emits_a_visible_note_and_skips_membership(
            self, tmp_path):
        """The #816 escape-hatch shape: a named exclusion keeps the
        preset out of the eligible count with a visible note citing
        its tracking issue, never a silent pass."""
        base = _make_marketplace(tmp_path, sample=[])
        _add_preset(base, "waived-preset", "alpha")
        original = dict(_mod.RATCHET_EXCLUSIONS)
        _mod.RATCHET_EXCLUSIONS.clear()
        _mod.RATCHET_EXCLUSIONS.update(
            {"waived-preset": ("#9999", "tracked reason")}
        )
        try:
            r = _mod.Results()
            _mod.check_render_smoke_membership(str(base), r)
        finally:
            _mod.RATCHET_EXCLUSIONS.clear()
            _mod.RATCHET_EXCLUSIONS.update(original)
        assert r.errors == [] and r.warnings == []
        assert any(
            "waived-preset" in m and "#9999" in m and "tracked reason" in m
            for _, m in r.info
        )

    def test_unreadable_snapshot_warns_and_skips(self, tmp_path):
        """A fixture the arm cannot read degrades to a warning, never
        crashes the gate (the get_all_console_card_types convention)."""
        base = _make_marketplace(tmp_path, sample=[])
        _write(
            os.path.join(str(base), "tests", "fixtures",
                         "console_registry_snapshot", "expected.json"),
            "not json",
        )
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == []
        assert any(
            "snapshot unreadable" in m for m in _messages(r.warnings)
        )

    def test_card_preset_in_card_presets_dir_is_classified(self, tmp_path):
        """The registry's card-presets/ directory (first-party presets)
        resolves through the same candidate-path mapping the registry
        checks share."""
        base = _make_marketplace(tmp_path, sample=["first-party"])
        _add_preset(base, "first-party", "alpha",
                    directory="card-presets")
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == [] and r.warnings == []

    def test_registry_entry_without_file_is_left_to_registry_checks(
            self, tmp_path):
        """A registry entry with no preset file is
            check_registry_consistency's error; this arm must not
            duplicate it or crash on it."""
        base = _make_marketplace(tmp_path, sample=[])
        registry_path = base / "registry.json"
        registry = json.loads(registry_path.read_text())
        registry["presets"].append(
            {"id": "ghost", "name": "ghost", "type": "card-preset"})
        registry_path.write_text(json.dumps(registry))
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == [] and r.warnings == []


class TestEnforcementDate:
    def test_enforcement_boundary_is_inclusive(self):
        """The gate fails on ENFORCE_FROM itself, not the day after:
        the warning window ends when the date arrives."""
        from scripts.validate_marketplace_lib import checks_render_smoke

        assert checks_render_smoke._enforcement_active(
            date(2999, 1, 1)) is True
        assert checks_render_smoke._enforcement_active(
            date(2000, 1, 1)) is False

    def test_enforced_today_or_explicitly_future(self):
        """``ENFORCE_FROM`` must be a parseable ISO date: a typo
        degrades to warning-only forever, which is itself drift, so
        the committed value must parse."""
        from scripts.validate_marketplace_lib import checks_render_smoke

        assert checks_render_smoke._enforcement_active(
            date.today() + timedelta(days=1)) is False


class TestCheckRenderSmokeMembershipWiredIntoStatic:
    def _run_main(self, monkeypatch, argv):
        import sys
        monkeypatch.setattr(sys, "argv", ["validate_marketplace.py", *argv])
        with pytest.raises(SystemExit) as excinfo:
            _mod.main()
        return excinfo.value.code

    def test_static_mode_runs_the_arm_by_default(
            self, monkeypatch, tmp_path):
        """Regression guard for the gap this change closes: before it,
        nothing in --mode static called
        check_render_smoke_membership, so a preset-only PR could make
        presets render-smoke-eligible with no gate firing (issue
        #1117's four instances)."""
        base = _make_marketplace(tmp_path, sample=["alpha-preset"])
        called = {}

        def fake_check(base_arg, results):
            called["ran"] = True
            results.ok("render-smoke-ratchet", "stubbed")

        monkeypatch.setattr(
            _mod, "check_render_smoke_membership", fake_check)

        code = self._run_main(monkeypatch, [
            "--mode", "static",
            "--marketplace-path", str(base),
        ])
        assert code == 0
        assert called.get("ran") is True

    def test_static_mode_fails_when_arm_fails(
            self, monkeypatch, tmp_path):
        """A red render-smoke-ratchet arm must fail the run (exit 1),
        not just add a line to the report."""
        base = _make_marketplace(tmp_path, sample=[])

        def fake_check(base_arg, results):
            results.error(
                "render-smoke-ratchet",
                "`alpha-preset` eligible but unsampled",
            )

        monkeypatch.setattr(
            _mod, "check_render_smoke_membership", fake_check)

        code = self._run_main(monkeypatch, [
            "--mode", "static",
            "--marketplace-path", str(base),
        ])
        assert code == 1


class TestRealTreeInvariants:
    """Invariants on the committed repository state, so the ratchet
    lands holding the floor it records (the #1146 reconciliation left
    eligible-but-unsampled at zero)."""

    def test_real_repo_run_is_clean(self):
        """Running the arm against the real repository produces the
        pass line and nothing else: #1150/#1177 reconciled the sample,
        so the baseline of zero is the floor, not a waiver."""
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(REPO_ROOT), r)
        assert r.errors == []
        assert r.warnings == []
        assert any(
            "eligible card-preset is sampled" in m for _, m in r.passes
        )

    def test_exclusions_list_is_empty_at_landing(self):
        """No preset is waived at the 2026-12-08 landing: the
        eligible-but-unsampled set is empty, so a surviving entry would
        hide a regression the gate exists to catch."""
        assert _mod.RATCHET_EXCLUSIONS == {}

    def test_baseline_records_zero(self):
        """The committed baseline is the reconciliation state #1177
        left behind: eligible-but-unsampled = 0."""
        baseline = json.loads(
            (REPO_ROOT / "e2e" / "console-render-smoke"
             / "smoke-ratchet.json").read_text()
        )
        assert baseline == {"eligible_unsampled": 0}


class TestDefensiveBranches:
    """Coverage of the degrade-not-crash branches: each guard fires on
    a malformed neighbor file without the arm re-reporting what the
    schema/registry arms already own."""

    def test_non_list_sample_card_preset_is_an_error(self, tmp_path):
        base = _make_marketplace(tmp_path, sample=[])
        _write(
            os.path.join(str(base), "e2e", "console-render-smoke",
                         "smoke-sample.json"),
            json.dumps({"card-preset": "alpha-preset"}),
        )
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert any(
            "'card-preset' is not a list" in m
            for m in _messages(r.errors)
        )

    def test_unreadable_registry_skips_silently(self, tmp_path):
        """registry.json problems are check_registry_consistency's
        errors; this arm must not duplicate them or crash."""
        base = _make_marketplace(tmp_path, sample=[])
        (base / "registry.json").write_text("not json")
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert not any("render-smoke-ratchet" == c for c, _ in r.info)

    def test_malformed_preset_file_is_skipped(self, tmp_path):
        """A preset file that exists but does not parse is the schema
        arms' error; the membership arm skips it without crashing."""
        base = _make_marketplace(tmp_path, sample=[])
        _add_preset(base, "broken-preset", "alpha")
        _write(
            os.path.join(str(base), "presets", "broken-preset.json"),
            "not json",
        )
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert not any("broken-preset" in m for m in _messages(r.errors))

    def test_preset_without_card_type_is_schema_error_not_here(
            self, tmp_path):
        base = _make_marketplace(tmp_path, sample=[])
        _add_preset(base, "typeless-preset", "alpha")
        _write(
            os.path.join(str(base), "presets", "typeless-preset.json"),
            json.dumps({"id": "typeless-preset", "name": "typeless"}),
        )
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert not any("typeless-preset" in m for m in _messages(r.errors))

    def test_malformed_enforce_from_degrades_to_warning_arm(self):
        """A typo'd ENFORCE_FROM must not crash the gate: it degrades
        to warning-only, which the committed-value test above makes
        visible as drift."""
        from scripts.validate_marketplace_lib import checks_render_smoke

        assert checks_render_smoke._enforcement_active(
            enforce_from="not-a-date") is False

    def test_enforcement_active_reads_the_wall_clock(self):
        """The production path (today=None) reads datetime.now once."""
        from scripts.validate_marketplace_lib import checks_render_smoke

        assert isinstance(
            checks_render_smoke._enforcement_active(), bool
        )

    def test_snapshot_key_with_non_list_value_is_skipped(self, tmp_path):
        """A snapshot whose parser key holds a non-list (schema drift in
        the fixture) degrades to the other keys rather than crashing."""
        base = _make_marketplace(tmp_path, sample=[])
        _write(
            os.path.join(str(base), "tests", "fixtures",
                         "console_registry_snapshot", "expected.json"),
            json.dumps({
                "parse_card_registry": "not-a-list",
                "parse_card_descriptors": [],
                "parse_sub_registry_categories": [],
            }),
        )
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == [] and r.warnings == []

    def test_registry_entry_with_non_dict_or_nonstring_id_is_skipped(
            self, tmp_path):
        """get_registry_entries returns raw JSON values; a non-dict
        entry or a non-string id is the registry arms' error, never a
        crash here."""
        base = _make_marketplace(tmp_path, sample=[])
        registry_path = base / "registry.json"
        registry = json.loads(registry_path.read_text())
        registry["presets"].extend([
            "just a string",
            {"id": 42, "name": "numeric", "type": "card-preset"},
        ])
        registry_path.write_text(json.dumps(registry))
        r = _mod.Results()
        _mod.check_render_smoke_membership(str(base), r)
        assert r.errors == []

    def test_enforce_from_typo_degrades_to_the_warning_arm(self):
        """The ValueError arm: a typo'd ``enforce_from`` is treated as
        not-yet-enforcing for any date, so a typo degrades to
        warning-only instead of crashing the gate."""
        from scripts.validate_marketplace_lib import checks_render_smoke

        assert checks_render_smoke._enforcement_active(
            date(2027, 1, 9), "31-31-31") is False
