"""Tests for ``check_unified_controls`` (Marketplace v2 requirement 3).

Requirement 3 of docs/MARKETPLACE-V2-ACCEPTANCE.md moves from Open to
Gated when this arm lands: a card family that lists, filters, sorts, or
paginates its rows must use the shared controls header, with an
explicit skip-list entry (tracking issue + reason) as the only
documented escape hatch. These tests cover the check in isolation and
confirm it runs by default as part of ``--mode static`` — the same
layout the ``check_duplication`` tests use (see
``test_validate_marketplace_duplication.py``).
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone

import pytest

from tests.conftest import load_validate_marketplace

_mod = load_validate_marketplace()


def _make_marketplace(tmp_path):
    """Minimal marketplace fixture: registry only, no card families.

    The unified-controls arm skips (with a note) when
    ``web/src/components/cards/`` is absent, so this base exercises the
    partial-checkout path; the per-test helpers below add family
    directories on top of it.
    """
    base = tmp_path / "marketplace"
    base.mkdir()
    registry = {
        "presets": [], "themes": [], "dashboards": [],
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    }
    (base / "registry.json").write_text(json.dumps(registry))
    return base


def _make_family(base, name, index_source=None):
    """Create ``web/src/components/cards/<name>/index.tsx``.

    ``index_source=None`` creates the directory with no source file at
    all (the not-a-card-family path); a string is written verbatim as
    the entry file.
    """
    fam = base / "web" / "src" / "components" / "cards" / name
    fam.mkdir(parents=True, exist_ok=True)
    if index_source is not None:
        (fam / "index.tsx").write_text(index_source)
    return fam


def _messages(records):
    return [m for _, m in records]


def _categories(records):
    return {c for c, _ in records}


# Production source that references the shared header (conforming).
CONFORMING_SOURCE = (
    "import { ResourceControlsHeader } from '../shared/ResourceControlsHeader'\n"
    "export function Card() {\n"
    "  return <ResourceControlsHeader />\n"
    "}\n"
)

# Production source that renders only the search/pagination half — the
# exact shape of the four skip-listed families.
NONCONFORMING_SOURCE = (
    "import { CardSearchInput, CardPaginationFooter } "
    "from '../../../lib/cards/CardComponents'\n"
    "export function Card() {\n"
    "  return <><CardSearchInput /><CardPaginationFooter /></>\n"
    "}\n"
)


def _run_main(monkeypatch, argv):
    import sys
    monkeypatch.setattr(sys, "argv", ["validate_marketplace.py", *argv])
    with pytest.raises(SystemExit) as excinfo:
        _mod.main()
    return excinfo.value.code


class _skip_list:
    """Context manager swapping ``UNIFIED_CONTROLS_SKIP`` for a test copy.

    The committed skip-list names the four real repository families; a
    synthetic marketplace does not contain them, so leaving the real list
    active would trip the stale-waiver hygiene check in every unit test.
    Restoring the original mapping in ``__exit__`` (and on exception)
    keeps the real list intact for the ``TestSkipListInvariants`` tests
    below, which run the arm against the repository itself.
    """

    def __init__(self, mapping):
        self._mapping = dict(mapping)
        self._original = None

    def __enter__(self):
        self._original = dict(_mod.UNIFIED_CONTROLS_SKIP)
        _mod.UNIFIED_CONTROLS_SKIP.clear()
        _mod.UNIFIED_CONTROLS_SKIP.update(self._mapping)
        return _mod.UNIFIED_CONTROLS_SKIP

    def __exit__(self, *exc):
        _mod.UNIFIED_CONTROLS_SKIP.clear()
        _mod.UNIFIED_CONTROLS_SKIP.update(self._original)
        return False


class TestCheckUnifiedControlsUnit:
    def test_notes_skip_when_cards_dir_missing(self, tmp_path):
        """A synthetic/partial checkout without the cards directory is
        skipped with a visible note, never an error."""
        base = _make_marketplace(tmp_path)
        r = _mod.Results()
        _mod.check_unified_controls(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert any("skipping" in m for _, m in r.info)

    def test_ok_for_conforming_family(self, tmp_path):
        base = _make_marketplace(tmp_path)
        _make_family(base, "example_status", CONFORMING_SOURCE)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert any(
            "example_status" in m and "uses shared controls" in m
            for _, m in r.passes
        )

    def test_error_for_nonconforming_family_without_skip(self, tmp_path):
        """The gate itself: an undocumented re-implementation of the
        controls header fails the check."""
        base = _make_marketplace(tmp_path)
        _make_family(base, "example_status", NONCONFORMING_SOURCE)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        cats = _categories(r.errors)
        assert "unified-controls" in cats
        assert any("example_status" in m for m in _messages(r.errors))

    def test_note_for_nonconforming_family_with_skip(self, tmp_path):
        """A skip-listed family emits a visible note citing its tracking
        issue, not a silent pass."""
        base = _make_marketplace(tmp_path)
        _make_family(base, "skipped_status", NONCONFORMING_SOURCE)
        with _skip_list({"skipped_status": ("#9999", "tracked reason")}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert any(
            "skipped_status" in m and "#9999" in m and "tracked reason" in m
            for _, m in r.info
        )

    def test_error_for_stale_skip_on_conforming_family(self, tmp_path):
        """A family that has adopted the shared controls but kept its
        waiver must fail: the entry could hide a future regression."""
        base = _make_marketplace(tmp_path)
        _make_family(base, "skipped_status", CONFORMING_SOURCE)
        with _skip_list({"skipped_status": ("#9999", "tracked reason")}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert any(
            "skipped_status" in m and "skip-list entry" in m
            for m in _messages(r.errors)
        )

    def test_error_for_stale_skip_on_missing_family(self, tmp_path):
        """A waiver whose family directory no longer exists must be
        deleted — it is a stale entry, not a permanent pass."""
        base = _make_marketplace(tmp_path)
        _make_family(base, "example_status", CONFORMING_SOURCE)
        with _skip_list({"deleted_status": ("#9999", "tracked reason")}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert any(
            "deleted_status" in m and "stale waiver" in m
            for m in _messages(r.errors)
        )

    def test_family_without_source_files_is_skipped(self, tmp_path):
        """A directory with no production .ts/.tsx is not a card family:
        no error, no pass, no note for it."""
        base = _make_marketplace(tmp_path)
        fam = _make_family(base, "empty_dir")
        (fam / "notes.md").write_text("not a card family\n")
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert not any("empty_dir" in m for _, m in r.passes)
        assert not any("empty_dir" in m for _, m in r.info)

    def test_test_files_do_not_count_as_conformance(self, tmp_path):
        """A family whose only reference to the shared header lives in a
        test file must NOT pass: tests assert on the symbols by
        definition, so counting them would green-light a card whose
        production source re-implements the controls."""
        base = _make_marketplace(tmp_path)
        fam = _make_family(base, "example_status", NONCONFORMING_SOURCE)
        (fam / "index.test.tsx").write_text(
            "import { ResourceControlsHeader } from '../shared'\n"
            "it('renders', () => {})\n"
        )
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert any("example_status" in m for m in _messages(r.errors))

    def test_underscore_tests_dir_is_excluded(self, tmp_path):
        """The ``__tests__/`` sub-directory is excluded by path, not just
        by filename marker — mirrors the ts-unit-tests layout where
        openyurt_status keeps its suites in ``__tests__/``."""
        base = _make_marketplace(tmp_path)
        fam = _make_family(base, "example_status", NONCONFORMING_SOURCE)
        tests_dir = fam / "__tests__"
        tests_dir.mkdir()
        (tests_dir / "Card.test.tsx").write_text(
            "import { ResourceControlsHeader } from '../../shared'\n"
            "it('renders', () => {})\n"
        )
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert any("example_status" in m for m in _messages(r.errors))

    def test_header_reference_in_child_source_counts(self, tmp_path):
        """Conformance is family-wide, not entry-file-only: a card that
        moved its header into a child component still conforms."""
        base = _make_marketplace(tmp_path)
        fam = _make_family(base, "example_status", NONCONFORMING_SOURCE)
        (fam / "Controls.tsx").write_text(
            "import { CardControlsHeader } "
            "from '../../../lib/cards/CardComponents'\n"
            "export const Controls = () => <CardControlsHeader />\n"
        )
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert r.errors == []
        assert any(
            "example_status" in m and "uses shared controls" in m
            for _, m in r.passes
        )

    def test_shared_and_ui_dirs_are_excluded(self, tmp_path):
        """``shared/`` and ``ui/`` are helpers, not card families: they
        must not be walked (their contents reference the symbols by
        definition, and their absence from the walk is what keeps the
        skip-list hygiene check honest)."""
        base = _make_marketplace(tmp_path)
        _make_family(base, "shared", CONFORMING_SOURCE)
        _make_family(base, "ui", CONFORMING_SOURCE)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert not any("shared" in m for _, m in r.passes)
        assert not any("ui" in m for _, m in r.passes)

    def test_non_source_files_are_ignored(self, tmp_path):
        """A family with only non-.ts/.tsx files is not a card family."""
        base = _make_marketplace(tmp_path)
        fam = _make_family(base, "docs_only")
        (fam / "demoData.json").write_text("{}\n")
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert not any("docs_only" in m for _, m in r.info)

    def test_unreadable_source_file_is_skipped(self, tmp_path, monkeypatch):
        """An OSError while reading a source file degrades to skipping
        that file, not to an exception (best-effort walk, same as
        ``_card_t_namespaces``)."""
        import builtins
        base = _make_marketplace(tmp_path)
        fam = _make_family(base, "example_status", NONCONFORMING_SOURCE)
        (fam / "Controls.tsx").write_text(
            "import { CardControlsHeader } from '../../../lib/cards'\n"
        )
        real_open = builtins.open

        def fake_open(path, *a, **kw):
            if str(path).endswith("Controls.tsx"):
                raise OSError("permission denied")
            return real_open(path, *a, **kw)

        monkeypatch.setattr(builtins, "open", fake_open)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_unified_controls(str(base), r)
        # The unreadable file was skipped, so the family stays
        # non-conforming (the entry file has no header symbol).
        assert any("example_status" in m for m in _messages(r.errors))


class TestCheckUnifiedControlsWiredIntoStatic:
    def test_static_mode_runs_unified_controls_by_default(self, monkeypatch, tmp_path):
        """Regression guard for the gap this change closes: before this
        change, nothing in --mode static called check_unified_controls,
        so a PR could re-implement the controls header on a new card
        family without the gate ever firing (requirement 3 was Open).
        """
        base = _make_marketplace(tmp_path)
        called = {}

        def fake_check_unified_controls(base_arg, results):
            called["ran"] = True
            results.ok("unified-controls", "stubbed")

        monkeypatch.setattr(_mod, "check_unified_controls",
                            fake_check_unified_controls)

        code = _run_main(monkeypatch, [
            "--mode", "static",
            "--marketplace-path", str(base),
        ])
        assert code == 0
        assert called.get("ran") is True

    def test_static_mode_fails_when_arm_fails(self, monkeypatch, tmp_path):
        """A red unified-controls arm must fail the run (exit 1), not
        just add a line to the report."""
        base = _make_marketplace(tmp_path)

        def fake_check_unified_controls(base_arg, results):
            results.error("unified-controls", "`example_status` re-implements")

        monkeypatch.setattr(_mod, "check_unified_controls",
                            fake_check_unified_controls)

        code = _run_main(monkeypatch, [
            "--mode", "static",
            "--marketplace-path", str(base),
        ])
        assert code == 1


class TestSkipListInvariants:
    """Invariants on the committed skip-list itself.

    Requirement 3's definition of done: the six existing card families
    either conform or carry explicit skip-list entries with reasons.
    These tests pin that state on the real repository so a new card
    family cannot land un-gated and a skip entry cannot lose its
    tracking issue.
    """

    def _cards_root(self):
        root = os.path.join(
            os.path.dirname(__file__), "..",
            "web", "src", "components", "cards",
        )
        return os.path.abspath(root)

    def test_every_skip_entry_has_issue_and_reason(self):
        for family, (issue, reason) in _mod.UNIFIED_CONTROLS_SKIP.items():
            assert issue.startswith("#"), (
                f"skip entry `{family}` must name a tracking issue"
            )
            assert len(reason.strip()) > 0, (
                f"skip entry `{family}` must state a reason"
            )

    def test_six_local_families_conform_or_skip(self):
        """The six card families with local components all conform — the
        state the acceptance doc's definition of done for requirement 3
        requires after the #1079 checklist's final item adopted the
        shared header in the last four families."""
        cards_root = self._cards_root()
        families = {
            d for d in os.listdir(cards_root)
            if os.path.isdir(os.path.join(cards_root, d))
            and d not in ("shared", "ui")
        }
        conforming = {
            f for f in families
            if f not in _mod.UNIFIED_CONTROLS_SKIP
        }
        # kubeflow_status and openkruise_status use ResourceControlsHeader.
        assert {"kubeflow_status", "openkruise_status"} <= conforming
        # The other four local families adopted a shared controls header
        # in the #1079 checklist's final item and their skip entries were
        # deleted with it.
        assert {
            "buildpacks-status", "coredns_status",
            "notary_status", "openyurt_status",
        } <= conforming
        # No family is both: skip entries for conforming families are
        # reported as errors by the check itself; this pins the same
        # invariant at unit level.
        assert conforming.isdisjoint(set(_mod.UNIFIED_CONTROLS_SKIP))

    def test_real_repo_run_is_clean(self):
        """Running the arm against the real repository produces no
        errors and no warnings — the gate lands green, with zero skip
        notes and all local families passing."""
        repo_root = os.path.abspath(
            os.path.join(os.path.dirname(__file__), "..")
        )
        r = _mod.Results()
        _mod.check_unified_controls(repo_root, r)
        assert r.errors == []
        assert r.warnings == []
        notes = [m for _, m in r.info if "skips shared controls" in m]
        passes = [m for _, m in r.passes if "uses shared controls" in m]
        assert len(notes) == 0
        assert len(passes) == 6
