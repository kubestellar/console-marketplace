"""Tests for ``check_workflow_concurrency`` (issue #1140).

``.github/workflows/scorecard.yml``, ``marketplace-auto-qa.yml`` and
``stale.yml`` triggered on ``push``/``schedule`` with no top-level
``concurrency:`` group, so overlapping runs of the same workflow piled
up with nothing cancelling the stale ones (observed twice on OpenSSF
Scorecard push runs). The check landed with #1147 while the three files
were waived; the workflow half (#1159, adding the blocks) landed later
and emptied the skip-list. These tests cover the check in isolation,
pin the skip-list-empty state, and confirm it runs by default as part
of ``--mode static`` — the same layout the ``check_duplication`` and
``check_unified_controls`` tests use (see
``test_validate_marketplace_duplication.py`` and
``test_validate_marketplace_controls.py``).
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone

import pytest

from tests.conftest import load_validate_marketplace

_mod = load_validate_marketplace()


def _make_marketplace(tmp_path):
    """Minimal marketplace fixture: registry only, no workflows.

    The workflow-concurrency arm skips (with a note) when
    ``.github/workflows/`` is absent, so this base exercises the
    partial-checkout path; the per-test helpers below add workflow
    files on top of it.
    """
    base = tmp_path / "marketplace"
    base.mkdir()
    registry = {
        "presets": [], "themes": [], "dashboards": [],
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    }
    (base / "registry.json").write_text(json.dumps(registry))
    return base


def _make_workflow(base, name, source):
    """Write ``.github/workflows/<name>`` verbatim."""
    wf = base / ".github" / "workflows"
    wf.mkdir(parents=True, exist_ok=True)
    (wf / name).write_text(source)
    return wf / name


def _messages(records):
    return [m for _, m in records]


def _categories(records):
    return {c for c, _ in records}


# A push-triggered workflow with the repository's standard group.
GROUPED_PUSH = """\
name: Example
on:
  push:
    branches: [main]
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
permissions:
  contents: read
jobs:
  x:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
"""

# A push-triggered workflow with no group — the gap this check closes.
UNGROUPED_PUSH = """\
name: Example
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  x:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
"""

# A scheduled workflow with no group (the marketplace-auto-qa shape).
UNGROUPED_SCHEDULE = """\
name: Example
on:
  schedule:
    - cron: '0 6 * * *'
  workflow_dispatch:
permissions:
  contents: read
jobs:
  x:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
"""

# A pull_request-triggered workflow with no group: out of scope, since
# only the newest run per PR is ever relevant and none is expected to
# overlap a push run of the same workflow.
UNGROUPED_PR = """\
name: Example
on:
  pull_request:
    branches: [main]
permissions:
  contents: read
jobs:
  x:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
"""

# A workflow_dispatch-only workflow: out of scope (dispatch runs are
# initiated one at a time; there is no burst to cancel).
DISPATCH_ONLY = """\
name: Example
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  x:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
"""

# Flow-sequence trigger form: `on: [push]` with no group.
UNGROUPED_FLOW = "on: [push]\npermissions:\n  contents: read\njobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n"


class _skip_list:
    """Context manager swapping ``WORKFLOW_CONCURRENCY_SKIP`` for a test
    copy, so synthetic marketplaces do not trip the stale-waiver guards
    against the committed repository skip-list. Mirrors the
    ``_skip_list`` helper in ``test_validate_marketplace_controls.py``.
    """

    def __init__(self, mapping):
        self._mapping = dict(mapping)
        self._original = None

    def __enter__(self):
        self._original = dict(_mod.WORKFLOW_CONCURRENCY_SKIP)
        _mod.WORKFLOW_CONCURRENCY_SKIP.clear()
        _mod.WORKFLOW_CONCURRENCY_SKIP.update(self._mapping)
        return _mod.WORKFLOW_CONCURRENCY_SKIP

    def __exit__(self, *exc):
        _mod.WORKFLOW_CONCURRENCY_SKIP.clear()
        _mod.WORKFLOW_CONCURRENCY_SKIP.update(self._original)
        return False


class TestCheckWorkflowConcurrencyUnit:
    def test_notes_skip_when_workflows_dir_missing(self, tmp_path):
        """A synthetic/partial checkout without the workflows directory
        is skipped with a visible note, never an error."""
        base = _make_marketplace(tmp_path)
        r = _mod.Results()
        _mod.check_workflow_concurrency(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert any("skipping" in m for _, m in r.info)

    def test_ok_for_grouped_push_workflow(self, tmp_path):
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "grouped.yml", GROUPED_PUSH)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert any(
            "grouped.yml" in m and "concurrency group" in m
            for _, m in r.passes
        )

    def test_error_for_ungrouped_push_workflow(self, tmp_path):
        """The gate itself: a push-triggered workflow with no group and
        no skip-list entry fails the check."""
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "bare.yml", UNGROUPED_PUSH)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert "workflow-concurrency" in _categories(r.errors)
        assert any(
            "bare.yml" in m and "no top-level concurrency group" in m
            for m in _messages(r.errors)
        )

    def test_error_for_ungrouped_schedule_workflow(self, tmp_path):
        """The schedule trigger is in scope too (marketplace-auto-qa /
        stale shape)."""
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "nightly.yml", UNGROUPED_SCHEDULE)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert any("nightly.yml" in m for m in _messages(r.errors))

    def test_error_for_ungrouped_flow_sequence_trigger(self, tmp_path):
        """The ``on: [push]`` flow form is parsed, not just the mapping
        form."""
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "flow.yml", UNGROUPED_FLOW)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert any("flow.yml" in m for m in _messages(r.errors))

    def test_out_of_scope_triggers_are_ignored(self, tmp_path):
        """pull_request- and workflow_dispatch-only workflows without a
        group produce no error, no note, no pass."""
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "pr.yml", UNGROUPED_PR)
        _make_workflow(base, "dispatch.yml", DISPATCH_ONLY)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert not any(
            "pr.yml" in m or "dispatch.yml" in m
            for m in _messages(r.errors) + _messages(r.info)
        )

    def test_note_for_ungrouped_workflow_with_skip(self, tmp_path):
        """A skip-listed workflow emits a visible note citing its
        tracking issue and reason, not a silent pass."""
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "waivered.yml", UNGROUPED_SCHEDULE)
        with _skip_list({"waivered.yml": ("#9999", "tracked reason")}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert r.errors == [] and r.warnings == []
        assert any(
            "waivered.yml" in m and "#9999" in m and "tracked reason" in m
            for _, m in r.info
        )

    def test_error_for_stale_skip_on_grouped_workflow(self, tmp_path):
        """A workflow that has gained its group but kept its waiver must
        fail: the entry could hide a future regression."""
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "waivered.yml", GROUPED_PUSH)
        with _skip_list({"waivered.yml": ("#9999", "tracked reason")}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert any(
            "waivered.yml" in m and "skip-list entry" in m
            for m in _messages(r.errors)
        )

    def test_error_for_stale_skip_on_missing_workflow(self, tmp_path):
        """A waiver whose workflow file no longer exists must be
        deleted — it is a stale entry, not a permanent pass."""
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "grouped.yml", GROUPED_PUSH)
        with _skip_list({"gone.yml": ("#9999", "tracked reason")}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert any(
            "gone.yml" in m and "stale waiver" in m
            for m in _messages(r.errors)
        )

    def test_yaml_files_only(self, tmp_path):
        """Non-workflow files in the directory are ignored."""
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "notes.md", UNGROUPED_PUSH)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert r.errors == []
        assert not any("notes.md" in m for m in _messages(r.info))

    def test_unreadable_workflow_warns_and_skips(self, tmp_path, monkeypatch):
        """An OSError while reading a workflow file degrades to a
        warning for that file, not to an exception."""
        import builtins
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "locked.yml", UNGROUPED_PUSH)
        real_open = builtins.open

        def fake_open(path, *a, **kw):
            if str(path).endswith("locked.yml"):
                raise OSError("permission denied")
            return real_open(path, *a, **kw)

        monkeypatch.setattr(builtins, "open", fake_open)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert r.errors == []
        assert any("locked.yml" in m and "unreadable" in m
                   for _, m in r.warnings)


class TestCheckWorkflowConcurrencyWiredIntoStatic:
    def _run_main(self, monkeypatch, argv):
        import sys
        monkeypatch.setattr(sys, "argv", ["validate_marketplace.py", *argv])
        with pytest.raises(SystemExit) as excinfo:
            _mod.main()
        return excinfo.value.code

    def test_static_mode_runs_workflow_concurrency_by_default(
        self, monkeypatch, tmp_path
    ):
        """Regression guard for the gap this change closes: before this
        change, nothing in --mode static called
        check_workflow_concurrency, so a PR could add a push-triggered
        workflow without a concurrency group and the gate would never
        fire (issue #1140).
        """
        base = _make_marketplace(tmp_path)
        called = {}

        def fake_check_workflow_concurrency(base_arg, results):
            called["ran"] = True
            results.ok("workflow-concurrency", "stubbed")

        monkeypatch.setattr(
            _mod, "check_workflow_concurrency",
            fake_check_workflow_concurrency,
        )

        code = self._run_main(monkeypatch, [
            "--mode", "static",
            "--marketplace-path", str(base),
        ])
        assert code == 0
        assert called.get("ran") is True

    def test_static_mode_fails_when_arm_fails(self, monkeypatch, tmp_path):
        """A red workflow-concurrency arm must fail the run (exit 1),
        not just add a line to the report."""
        base = _make_marketplace(tmp_path)

        def fake_check_workflow_concurrency(base_arg, results):
            results.error(
                "workflow-concurrency",
                "`bare.yml` triggers on push/schedule with no group",
            )

        monkeypatch.setattr(
            _mod, "check_workflow_concurrency",
            fake_check_workflow_concurrency,
        )

        code = self._run_main(monkeypatch, [
            "--mode", "static",
            "--marketplace-path", str(base),
        ])
        assert code == 1


class TestSkipListInvariants:
    """Invariants on the committed skip-list itself, run against the
    real repository so a waiver stays shaped (issue + reason) and no
    entry can outlive its workflow. The list is empty since the
    workflow half of #1140 landed; these guards hold for any entry a
    future change re-introduces."""

    def _repo_root(self):
        return os.path.abspath(
            os.path.join(os.path.dirname(__file__), "..")
        )

    def test_skip_list_is_empty_after_1140_workflow_half(self):
        """The three #1140 gaps landed their groups, so no waiver may
        remain: a surviving entry would hide a regression the gate
        exists to catch."""
        assert _mod.WORKFLOW_CONCURRENCY_SKIP == {}

    def test_every_skip_entry_has_issue_and_reason(self):
        for workflow, (issue, reason) in _mod.WORKFLOW_CONCURRENCY_SKIP.items():
            assert issue.startswith("#"), (
                f"skip entry `{workflow}` must name a tracking issue"
            )
            assert len(reason.strip()) > 0, (
                f"skip entry `{workflow}` must state a reason"
            )

    def test_real_repo_run_is_clean_with_no_skips(self):
        """Running the arm against the real repository produces no
        errors, no warnings and no skip notes — the workflow half of
        #1140 landed (concurrency blocks on scorecard, marketplace-auto-qa
        and stale), so the gate holds with no waivers: every
        push/schedule-triggered workflow carries a group. The
        stale-waiver guard fires if a skip entry outlives its group."""
        r = _mod.Results()
        _mod.check_workflow_concurrency(self._repo_root(), r)
        assert r.errors == []
        assert r.warnings == []
        notes = [m for _, m in r.info if "skips the concurrency-group gate" in m]
        passes = [m for _, m in r.passes if "has a top-level concurrency group" in m]
        assert notes == []
        assert _mod.WORKFLOW_CONCURRENCY_SKIP == {}
        # Six at the #1147 landing; seven once the #1111 patrol workflow
        # (schedule-triggered, carries its own group) joined the tree;
        # ten once the workflow half of #1140 grouped the remaining
        # three (scorecard, marketplace-auto-qa, stale); eleven once
        # the #1356 shellcheck workflow (push-triggered, carries its
        # own group) joined the tree.
        assert len(passes) == 11

    def test_every_push_or_schedule_workflow_is_grouped_or_skipped(self):
        """No push/schedule-triggered workflow outside the skip-list may
        lack a group: this is the invariant that makes a new workflow
        land gated rather than as the fourth gap."""
        from validate_marketplace_lib.checks_workflows import (
            _read_on_block, _triggers, _has_top_level_concurrency,
        )
        import sys
        sys.path.insert(0, os.path.join(self._repo_root(), "scripts"))
        root = os.path.join(self._repo_root(), ".github", "workflows")
        for name in sorted(os.listdir(root)):
            if not name.endswith((".yml", ".yaml")):
                continue
            text = open(os.path.join(root, name), encoding="utf-8").read()
            if _triggers(_read_on_block(text)) & {"push", "schedule"}:
                assert (
                    _has_top_level_concurrency(text)
                    or name in _mod.WORKFLOW_CONCURRENCY_SKIP
                ), (
                    f"`{name}` triggers on push/schedule with no group and "
                    f"no skip-list entry — add the group or the entry"
                )


class TestParsingHelpers:
    """Direct unit tests for the two-shape ``on:``-block parser, so the
    mapping form, the flow form, and the degenerate forms are each
    pinned independently of the gate's walk."""

    def test_missing_on_block_returns_none(self):
        from validate_marketplace_lib.checks_workflows import _read_on_block
        assert _read_on_block("jobs:\n  x:\n") is None

    def test_missing_on_block_yields_no_triggers(self):
        from validate_marketplace_lib.checks_workflows import _triggers
        assert _triggers(None) == set()

    def test_flow_form_without_space_is_parsed(self):
        """``on:[push]`` (no space after the colon) is valid YAML and
        parses through the same single-line path as ``on: [push]``."""
        from validate_marketplace_lib.checks_workflows import (
            _read_on_block, _triggers,
        )
        text = "on:[push]\njobs:\n  x:\n"
        block = _read_on_block(text)
        assert block is not None
        assert _triggers(block) == {"push"}

    def test_on_block_ends_at_next_top_level_key(self):
        from validate_marketplace_lib.checks_workflows import _read_on_block
        text = (
            "name: x\n"
            "on:\n"
            "  push:\n"
            "    branches: [main]\n"
            "permissions:\n"
            "  contents: read\n"
        )
        block = _read_on_block(text)
        assert "permissions" not in block
        assert "push" in block

    def test_on_block_to_eof_when_no_following_key(self):
        from validate_marketplace_lib.checks_workflows import _read_on_block
        text = "on:\n  schedule:\n    - cron: '0 6 * * *'\n"
        assert "cron" in _read_on_block(text)

    def test_yml_named_directory_is_ignored(self, tmp_path):
        """A directory named like a workflow file (some actions
        checkouts keep one under .github/workflows/) is skipped by the
        walk, not treated as a workflow file."""
        base = _make_marketplace(tmp_path)
        nested = base / ".github" / "workflows" / "bundle.yml"
        nested.mkdir(parents=True)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert r.errors == []
        assert not any("bundle.yml" in m for m in _messages(r.info))

    def test_files_inside_subdirectory_are_not_walked(self, tmp_path):
        """Only the top level of .github/workflows/ is walked; a yml
        nested one level down is invisible to the gate."""
        base = _make_marketplace(tmp_path)
        nested = base / ".github" / "workflows" / "subdir"
        nested.mkdir(parents=True)
        (nested / "inner.yml").write_text(UNGROUPED_PUSH)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert r.errors == []
        assert not any("inner.yml" in m for m in _messages(r.info))

    def test_disabled_workflow_file_is_ignored(self, tmp_path):
        """A ``.disabled`` (or otherwise non-yml) file beside the
        workflows is not walked."""
        base = _make_marketplace(tmp_path)
        _make_workflow(base, "retired.yml.disabled", UNGROUPED_PUSH)
        with _skip_list({}):
            r = _mod.Results()
            _mod.check_workflow_concurrency(str(base), r)
        assert r.errors == []
