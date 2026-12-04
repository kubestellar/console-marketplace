"""Unit tests for ``scripts/registry_drift_summary.py``.

Covers the standalone CI-observability summary script for the
``console-registry-drift.yml`` gap: pinned-vs-live parse-count comparison
against synthetic console checkouts shaped like the real
``cardRegistry.ts`` / ``cardRegistry.*.ts`` / ``cardDescriptors.registry.ts``
files, the shrink/empty verdicts, the ``::error::`` annotations, summary
rendering, ``run_summary_heredoc`` / ``main``, and the ``__main__`` guard.
"""
import json
import os
import runpy
import sys

import pytest

from scripts import registry_drift_summary as _mod

# ── fixtures shaped like console's real cards sources ──────────────────

REGISTRY_TS = """// cardRegistry.ts (fixture, shaped like console's real file)
import { safeLazy } from '../../lib/safeLazy'

const ClusterHealth = safeLazy(() => import('./ClusterHealth'), 'ClusterHealth')
const PodIssues = safeLazy(() => import('./PodIssues'), 'PodIssues')

export const RAW_CARD_COMPONENTS: Record<string, unknown> = Object.assign({
  cluster_health: ClusterHealth,
  pod_issues: PodIssues,
}, {})

const _UNIFIED_ONLY_TYPES = ['weather', 'stock_market_ticker']
"""

CATEGORY_TS = """// cardRegistry.cluster.ts (fixture)
import type { CardRegistryCategory } from './cardRegistry.types'

export const clusterCategory: CardRegistryCategory = {
  category: 'cluster',
  components: {
    cluster_health: ClusterHealth,
    pod_issues: safeLazy(() => import('./PodIssues'), 'PodIssues'),
    pod_logs: safeLazy(() => import('./PodLogs'), 'PodLogs'),
  },
  defaultWidths: {
    cluster_health: 6, pod_issues: 6, pod_logs: 12,
  },
}
"""

DESCRIPTORS_TS = """/**
 * Card Descriptor Registrations (fixture)
 */
export const DESCRIPTORS = [
  {
    id: 'weather',
  },
  {
    id: 'stock_market_ticker',
  },
  {
    id: 'nats_status',
  },
]
"""


def _write(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(content)


def _make_console(root, name, registry_ts=REGISTRY_TS, categories=None,
                  descriptors_ts=DESCRIPTORS_TS):
    """Build a synthetic console checkout with the cards directory the
    workflow's counts() closure walks."""
    croot = os.path.join(str(root), name)
    cards = os.path.join(croot, "web", "src", "components", "cards")
    _write(os.path.join(cards, "cardRegistry.ts"), registry_ts)
    for fname, content in (categories if categories is not None
                           else {"cardRegistry.cluster.ts": CATEGORY_TS}).items():
        _write(os.path.join(cards, fname), content)
    _write(os.path.join(cards, "cardDescriptors.registry.ts"), descriptors_ts)
    return croot


# ── parse counts ───────────────────────────────────────────────────────


class TestParseCounts:
    def test_counts_match_the_three_parse_functions(self, tmp_path):
        # parse_card_registry walks cardRegistry.ts AND the
        # cardRegistry.*.ts category files: 2 inline Object.assign keys +
        # 2 unified-only types + 3 category-file keys = 5.
        # parse_sub_registry_categories finds the same 3 snake_case keys,
        # and parse_card_descriptors finds 3 `id:` lines.
        croot = _make_console(tmp_path, "console")
        counts = _mod._parse_counts(croot)
        assert counts == {
            "parse_card_registry": 5,
            "parse_sub_registry_categories": 3,
            "parse_card_descriptors": 3,
        }

    def test_cards_dir_joins_the_workflow_subpath(self, tmp_path):
        # The workflow's counts() walks <checkout>/web/src/components/cards;
        # the same path must be used here or the summary drifts from the
        # check it reports on.
        assert _mod._cards_dir("/x/console-pinned") == os.path.join(
            "/x/console-pinned", "web", "src", "components", "cards"
        )

    def test_missing_cards_dir_yields_zero_counts(self, tmp_path):
        # An empty checkout directory must degrade to zero counts (never
        # raise), matching how the parsers themselves treat missing files.
        croot = os.path.join(str(tmp_path), "empty")
        os.makedirs(croot, exist_ok=True)
        counts = _mod._parse_counts(croot)
        assert counts == {
            "parse_card_registry": 0,
            "parse_sub_registry_categories": 0,
            "parse_card_descriptors": 0,
        }


# ── comparison and verdicts ────────────────────────────────────────────


class TestCompare:
    def test_equal_checkouts_pass(self, tmp_path):
        pinned = _make_console(tmp_path, "pinned")
        live = _make_console(tmp_path, "live")
        result = _mod.compare(pinned, live)
        assert result.pinned == result.live
        assert result.shrank is False
        assert result.empty is False
        assert result.status == "pass"
        assert result.findings == []

    def test_shrunk_live_fails(self, tmp_path):
        pinned = _make_console(tmp_path, "pinned")
        shrunk_registry = REGISTRY_TS.replace(
            "  pod_issues: PodIssues,\n", ""
        ).replace(
            ", 'stock_market_ticker'", ""
        )
        live = _make_console(tmp_path, "live", registry_ts=shrunk_registry)
        result = _mod.compare(pinned, live)
        # parse_card_registry returns a SET: pinned is the union of
        # {cluster_health, pod_issues} inline + {weather,
        # stock_market_ticker} unified + the 3 category-file keys (of which
        # cluster_health/pod_issues repeat) = 5; the shrunk live side loses
        # pod_issues (still in the category file) and stock_market_ticker
        # (nowhere else) = 4.
        assert result.live["parse_card_registry"] == 4
        assert result.pinned["parse_card_registry"] == 5
        assert result.shrank is True
        assert result.empty is False
        assert result.status == "fail"
        assert any(
            "parse_card_registry: pinned=5 live=4" in f for f in result.findings
        )

    def test_empty_live_fails_even_when_pinned_also_empty(self, tmp_path):
        # live == 0 fails the workflow's rule regardless of pinned: that is
        # the "regex matched nothing on console main" half of the guard.
        empty_registry = "// no Object.assign and no unified types here\n"
        empty_category = "export const x = {}\n"
        empty_descriptors = "export const DESCRIPTORS: unknown[] = []\n"
        pinned = _make_console(
            tmp_path, "pinned", registry_ts=empty_registry,
            categories={"cardRegistry.cluster.ts": empty_category},
            descriptors_ts=empty_descriptors,
        )
        live = _make_console(
            tmp_path, "live", registry_ts=empty_registry,
            categories={"cardRegistry.cluster.ts": empty_category},
            descriptors_ts=empty_descriptors,
        )
        result = _mod.compare(pinned, live)
        assert result.shrank is False
        assert result.empty is True
        assert result.status == "fail"
        assert len(result.findings) == 3

    def test_growth_passes(self, tmp_path):
        # Console adding cards must not fail the drift check.
        pinned = _make_console(tmp_path, "pinned")
        grown = REGISTRY_TS.replace(
            "const _UNIFIED_ONLY_TYPES = ['weather', 'stock_market_ticker']",
            "const _UNIFIED_ONLY_TYPES = ['weather', 'stock_market_ticker',"
            " 'nats_status']",
        )
        live = _make_console(tmp_path, "live", registry_ts=grown)
        result = _mod.compare(pinned, live)
        # nats_status exists nowhere else, so the union genuinely grows.
        assert result.live["parse_card_registry"] == 6
        assert result.pinned["parse_card_registry"] == 5
        assert result.status == "pass"
        assert result.findings == []

    def test_roots_are_recorded(self, tmp_path):
        pinned = _make_console(tmp_path, "pinned")
        live = _make_console(tmp_path, "live")
        result = _mod.compare(pinned, live)
        assert result.pinned_root == pinned
        assert result.live_root == live


# ── summary rendering ──────────────────────────────────────────────────


class TestRendering:
    def test_markdown_table_lists_all_three_checks(self, tmp_path):
        result = _mod.compare(
            _make_console(tmp_path, "pinned"), _make_console(tmp_path, "live")
        )
        md = _mod.render_summary_md(result)
        assert "### Console Registry Drift Summary" in md
        for name, _fn in _mod.PARSE_CHECKS:
            assert f"`{name}`" in md
        assert "| Overall status | pass |" in md
        # No findings section on a passing comparison.
        assert "**Findings:**" not in md

    def test_markdown_lists_findings_on_failure(self, tmp_path):
        result = _mod.compare(
            _make_console(tmp_path, "pinned"),
            _make_console(tmp_path, "live", registry_ts="// empty\n"),
        )
        md = _mod.render_summary_md(result)
        assert "**Findings:**" in md
        assert "parse_card_registry" in md

    def test_json_record_is_single_line_fixed_keys(self, tmp_path):
        result = _mod.compare(
            _make_console(tmp_path, "pinned"), _make_console(tmp_path, "live")
        )
        line = _mod.render_summary_json(result)
        assert line.startswith("REGISTRY_DRIFT_SUMMARY: ")
        record = json.loads(line[len("REGISTRY_DRIFT_SUMMARY: "):])
        assert set(record) == {
            "pinned_root", "live_root", "checks", "shrank", "empty",
            "overall_status",
        }
        assert set(record["checks"]) == {name for name, _ in _mod.PARSE_CHECKS}
        assert record["overall_status"] == "pass"
        assert record["shrank"] is False
        assert record["empty"] is False


# ── run_summary_heredoc entry point ────────────────────────────────────


class TestRunSummaryHeredoc:
    def test_pass_prints_log_lines_and_json_and_exits_zero(
        self, tmp_path, capsys, monkeypatch
    ):
        monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
        code = _mod.run_summary_heredoc(
            _make_console(tmp_path, "pinned"), _make_console(tmp_path, "live")
        )
        out = capsys.readouterr().out
        assert code == 0
        # The three log lines the workflow step always printed.
        assert "parse_card_registry: pinned=5 live=5" in out
        assert "parse_sub_registry_categories: pinned=3 live=3" in out
        assert "parse_card_descriptors: pinned=3 live=3" in out
        # The machine-readable record.
        assert "REGISTRY_DRIFT_SUMMARY: " in out

    def test_fail_prints_error_annotations_and_exits_one(
        self, tmp_path, capsys, monkeypatch
    ):
        monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
        code = _mod.run_summary_heredoc(
            _make_console(tmp_path, "pinned"),
            _make_console(tmp_path, "live", registry_ts="// empty\n"),
        )
        out = capsys.readouterr().out
        assert code == 1
        assert "::error::parse_card_registry" in out
        assert "REGISTRY_DRIFT_SUMMARY: " in out
        assert '"overall_status": "fail"' in out

    def test_step_summary_file_receives_markdown(
        self, tmp_path, capsys, monkeypatch
    ):
        summary_file = tmp_path / "step-summary.md"
        summary_file.write_text("### Prior summary\n", encoding="utf-8")
        monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_file))
        code = _mod.run_summary_heredoc(
            _make_console(tmp_path, "pinned"), _make_console(tmp_path, "live")
        )
        capsys.readouterr()
        assert code == 0
        content = summary_file.read_text(encoding="utf-8")
        assert content.startswith("### Prior summary\n")
        assert "### Console Registry Drift Summary" in content

    def test_step_summary_absent_prints_markdown_to_stdout(
        self, tmp_path, capsys, monkeypatch
    ):
        monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
        _mod.run_summary_heredoc(
            _make_console(tmp_path, "pinned"), _make_console(tmp_path, "live")
        )
        out = capsys.readouterr().out
        assert "### Console Registry Drift Summary" in out


# ── main() and the __main__ guard ──────────────────────────────────────

SCRIPT = os.path.normpath(
    os.path.join(os.path.dirname(__file__), "..", "scripts", "registry_drift_summary.py")
)


def test_main_requires_both_roots(monkeypatch):
    monkeypatch.setattr(sys, "argv", ["registry_drift_summary.py"])
    with pytest.raises(SystemExit) as excinfo:
        _mod.main()
    assert excinfo.value.code == 2  # argparse usage error


def test_main_guard_runs_script(tmp_path, monkeypatch):
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "registry_drift_summary.py",
            "--pinned-root", _make_console(tmp_path, "pinned"),
            "--live-root", _make_console(tmp_path, "live"),
        ],
    )
    with pytest.raises(SystemExit) as excinfo:
        runpy.run_path(SCRIPT, run_name="__main__")
    assert excinfo.value.code in (0, 1)
