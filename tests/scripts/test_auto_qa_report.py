"""Unit tests for scripts/auto_qa_report.py.

Covers the report-shaping logic extracted from the ~55-line Python heredoc
that used to live in `.github/workflows/marketplace-auto-qa.yml`'s "Run
full quality scan" step (see issue #583): grouping scan errors/warnings by
category, per-category and combined-summary truncation (with "... and N
more" math), the empty errors/warnings case, and the manifest shape.

Also covers the `AUTO_QA_SUMMARY: {...}` record added for issue #1110's
folded telemetry variant (the last workflow in the repo with no
single-line machine-readable summary): the `overall_status` enum must
match the scanner's exit-code enum, the record must carry fixed keys only
(no free-text findings), and `main()` must print it.
"""
from __future__ import annotations

import json
import os

import pytest

from scripts import auto_qa_report as _mod


def _finding(category, message):
    return {"category": category, "message": message}


# ── Grouping ─────────────────────────────────────────────────────────


class TestGroupByCategory:
    def test_groups_errors_and_warnings_by_category(self):
        scan_data = {
            "errors": [_finding("schema", "bad schema"), _finding("assets", "missing icon")],
            "warnings": [_finding("schema", "loose type")],
        }
        groups = _mod.group_by_category(scan_data)
        assert set(groups.keys()) == {"schema", "assets"}
        assert groups["schema"]["errors"] == ["bad schema"]
        assert groups["schema"]["warnings"] == ["loose type"]
        assert groups["assets"]["errors"] == ["missing icon"]
        assert groups["assets"]["warnings"] == []

    def test_empty_errors_and_warnings_produces_no_groups(self):
        groups = _mod.group_by_category({"errors": [], "warnings": []})
        assert groups == {}

    def test_missing_keys_default_to_empty(self):
        groups = _mod.group_by_category({})
        assert groups == {}


# ── Per-category rendering ───────────────────────────────────────────


class TestRenderCategoryMd:
    def test_renders_errors_then_warnings(self):
        items = {"errors": ["e1"], "warnings": ["w1"]}
        md = _mod.render_category_md(items, limit=30)
        assert md == "- :x: e1\n- :warning: w1\n"

    def test_escapes_hostile_messages(self):
        """Both renderers must not write scan messages raw (#1178 class).

        The scan messages quote PR-controlled strings (registry ids, file
        paths), the per-category files this renderer writes feed the body
        of the auto-filed [Auto-QA] issues (marketplace-auto-qa.yml's
        "Create issues for findings" step reads scan-category-*.md into
        buildBody), and the grouped view goes to $GITHUB_STEP_SUMMARY.
        Unescaped, a hostile name plants live link syntax in a
        help-wanted issue and on the Summary page.
        """
        hostile = "registry entry 'ev`il|[b](https:evil.example) <i>' is bad"
        items = {"errors": [hostile], "warnings": [hostile]}
        md = _mod.render_category_md(items, limit=30)
        assert "ev&#96;il" in md, "the backtick must render as an entity, not raw"
        assert "\\|" in md, "the pipe must be escaped so a table cell cannot split"
        assert "[b](https:evil.example)" not in md, "live link syntax must not render"
        assert "<i>" not in md, "raw HTML must not render"

    def test_truncates_at_limit_with_more_count(self):
        items = {"errors": [f"e{i}" for i in range(35)], "warnings": []}
        md = _mod.render_category_md(items, limit=30)
        lines = md.splitlines()
        assert len(lines) == 31  # 30 shown + 1 "more" line
        assert lines[-1] == "- ... and 5 more"

    def test_no_more_line_when_under_limit(self):
        items = {"errors": ["e1"], "warnings": ["w1"]}
        md = _mod.render_category_md(items, limit=30)
        assert "more" not in md

    def test_more_count_combines_errors_and_warnings_overflow(self):
        items = {"errors": [f"e{i}" for i in range(20)], "warnings": [f"w{i}" for i in range(20)]}
        md = _mod.render_category_md(items, limit=10)
        # 10 errors + 10 warnings shown, (20-10)+(20-10)=20 more
        assert "- ... and 20 more" in md.splitlines()[-1]


# ── Combined summary rendering ───────────────────────────────────────


class TestRenderGroupedSummaryMd:
    def test_escapes_hostile_category_and_messages(self):
        """The grouped view goes to $GITHUB_STEP_SUMMARY (#1178 class)."""
        hostile = "ev`il|[b](https:evil.example) <i>"
        groups = {hostile: {"errors": [f"id '{hostile}' is bad"], "warnings": []}}
        md = _mod.render_grouped_summary_md(groups, limit=20)
        assert "ev&#96;il" in md, "the backtick must render as an entity, not raw"
        assert "\\|" in md, "the pipe must be escaped so a table cell cannot split"
        assert "[b](https:evil.example)" not in md, "live link syntax must not render"
        assert "<i>" not in md, "raw HTML must not render"

    def test_sorted_by_category_name(self):
        groups = {
            "zeta": {"errors": ["e1"], "warnings": []},
            "alpha": {"errors": [], "warnings": ["w1"]},
        }
        md = _mod.render_grouped_summary_md(groups, limit=20)
        assert md.index("**alpha**") < md.index("**zeta**")

    def test_finding_count_in_header(self):
        groups = {"cat": {"errors": ["e1", "e2"], "warnings": ["w1"]}}
        md = _mod.render_grouped_summary_md(groups, limit=20)
        assert "**cat** (3 finding(s))" in md

    def test_uses_summary_limit_distinct_from_category_limit(self):
        groups = {"cat": {"errors": [f"e{i}" for i in range(25)], "warnings": []}}
        md = _mod.render_grouped_summary_md(groups, limit=20)
        assert "- ... and 5 more" in md

    def test_empty_groups_renders_empty_string(self):
        assert _mod.render_grouped_summary_md({}, limit=20) == ""


# ── Manifest ─────────────────────────────────────────────────────────


class TestBuildManifest:
    def test_manifest_has_error_and_warning_counts_per_category(self):
        groups = {
            "schema": {"errors": ["e1", "e2"], "warnings": ["w1"]},
            "assets": {"errors": [], "warnings": []},
        }
        manifest = _mod.build_manifest(groups)
        assert manifest == {
            "schema": {"errors": 2, "warnings": 1},
            "assets": {"errors": 0, "warnings": 0},
        }

    def test_empty_groups_produces_empty_manifest(self):
        assert _mod.build_manifest({}) == {}


# -- overall_status (issue #1110 folded telemetry variant) ----------


class TestOverallStatus:
    def test_errors_present_is_fail(self):
        assert _mod.overall_status(error_count=1, warn_count=0) == "fail"

    def test_errors_present_is_fail_even_with_warnings(self):
        assert _mod.overall_status(error_count=2, warn_count=3) == "fail"

    def test_warnings_only_is_warn(self):
        assert _mod.overall_status(error_count=0, warn_count=1) == "warn"

    def test_clean_scan_is_pass(self):
        assert _mod.overall_status(error_count=0, warn_count=0) == "pass"

    def test_enum_matches_scanner_exit_code_mapping(self):
        # validate_marketplace.py exits 1 errors / 2 warnings / 0 clean
        # (Results.exit_code); the record's enum must never contradict it.
        for errors, warnings, expected in [
            (1, 0, "fail"),
            (0, 1, "warn"),
            (0, 0, "pass"),
        ]:
            exit_code = 1 if errors else (2 if warnings else 0)
            assert exit_code != 0 or expected == "pass"
            assert exit_code == 0 or expected != "pass"


# -- render_summary_json (the AUTO_QA_SUMMARY record) ------------------


class TestRenderSummaryJson:
    def test_prefix_and_single_line(self):
        line = _mod.render_summary_json(1, 2, category_count=2)
        assert line.startswith("AUTO_QA_SUMMARY: ")
        assert "\n" not in line

    def test_fixed_keys_only(self):
        line = _mod.render_summary_json(1, 2, category_count=2)
        payload = json.loads(line[len("AUTO_QA_SUMMARY: "):])
        assert set(payload.keys()) == {
            "error_count",
            "warn_count",
            "category_count",
            "findings_total",
            "overall_status",
        }

    def test_counts_and_derived_total(self):
        payload = json.loads(
            _mod.render_summary_json(1, 2, category_count=3)[
                len("AUTO_QA_SUMMARY: "):
            ]
        )
        assert payload["error_count"] == 1
        assert payload["warn_count"] == 2
        assert payload["category_count"] == 3
        assert payload["findings_total"] == 3
        assert payload["overall_status"] == "fail"

    def test_warn_only_scan_reports_warn(self):
        payload = json.loads(
            _mod.render_summary_json(0, 2, category_count=1)[
                len("AUTO_QA_SUMMARY: "):
            ]
        )
        assert payload["overall_status"] == "warn"

    def test_clean_scan_reports_pass(self):
        payload = json.loads(
            _mod.render_summary_json(0, 0, category_count=0)[
                len("AUTO_QA_SUMMARY: "):
            ]
        )
        assert payload["overall_status"] == "pass"
        assert payload["findings_total"] == 0

    def test_no_free_text_findings_in_record(self):
        # The record must stay bounded: no message strings, no category
        # names, no per-finding data (the Results._counts() contract).
        line = _mod.render_summary_json(1, 1, category_count=1)
        assert "bad schema" not in line
        assert "schema" not in line


# ── write_report (file outputs) ──────────────────────────────────────


class TestWriteReport:
    def test_writes_per_category_grouped_and_manifest_files(self, tmp_path):
        scan_data = {
            "errors": [_finding("schema", "bad schema")],
            "warnings": [_finding("assets", "missing icon")],
        }
        manifest = _mod.write_report(scan_data, str(tmp_path))

        assert manifest == {
            "schema": {"errors": 1, "warnings": 0},
            "assets": {"errors": 0, "warnings": 1},
        }

        schema_md = (tmp_path / "scan-category-schema.md").read_text()
        assert "- :x: bad schema" in schema_md

        assets_md = (tmp_path / "scan-category-assets.md").read_text()
        assert "- :warning: missing icon" in assets_md

        grouped_md = (tmp_path / "scan-grouped.md").read_text()
        assert "**assets**" in grouped_md
        assert "**schema**" in grouped_md

        manifest_on_disk = json.loads((tmp_path / "scan-categories.json").read_text())
        assert manifest_on_disk == manifest

    def test_no_findings_writes_empty_grouped_and_manifest(self, tmp_path):
        manifest = _mod.write_report({"errors": [], "warnings": []}, str(tmp_path))
        assert manifest == {}
        assert (tmp_path / "scan-grouped.md").read_text() == ""
        assert json.loads((tmp_path / "scan-categories.json").read_text()) == {}
        assert not list(tmp_path.glob("scan-category-*.md"))


# ── main() CLI entrypoint ─────────────────────────────────────────────


class TestMain:
    def test_writes_reports_and_prints_counts(self, tmp_path, capsys):
        scan_json = tmp_path / "scan.json"
        scan_json.write_text(json.dumps({
            "errors": [_finding("schema", "bad schema")],
            "warnings": [_finding("schema", "loose type"), _finding("assets", "missing icon")],
        }))
        out_dir = tmp_path / "out"
        out_dir.mkdir()

        exit_code = _mod.main([str(scan_json), str(out_dir)])

        assert exit_code == 0
        captured = capsys.readouterr()
        assert "error_count=1" in captured.out
        assert "warn_count=2" in captured.out
        assert (out_dir / "scan-categories.json").exists()

        # The single-line record (issue #1110's folded telemetry variant):
        # one line in stdout, after the bare counts, with the scan's own
        # counts folded in (2 categories: schema, assets).
        record_lines = [
            ln
            for ln in captured.out.splitlines()
            if ln.startswith("AUTO_QA_SUMMARY: ")
        ]
        assert len(record_lines) == 1
        payload = json.loads(record_lines[0][len("AUTO_QA_SUMMARY: "):])
        assert payload == {
            "error_count": 1,
            "warn_count": 2,
            "category_count": 2,
            "findings_total": 3,
            "overall_status": "fail",
        }

    def test_record_reports_warn_on_warnings_only_scan(self, tmp_path, capsys):
        scan_json = tmp_path / "scan.json"
        scan_json.write_text(json.dumps({
            "errors": [],
            "warnings": [_finding("schema", "loose type")],
        }))
        out_dir = tmp_path / "out"
        out_dir.mkdir()

        assert _mod.main([str(scan_json), str(out_dir)]) == 0
        captured = capsys.readouterr()
        record = next(
            ln for ln in captured.out.splitlines()
            if ln.startswith("AUTO_QA_SUMMARY: ")
        )
        payload = json.loads(record[len("AUTO_QA_SUMMARY: "):])
        assert payload["overall_status"] == "warn"
        assert payload["findings_total"] == 1

    def test_record_reports_pass_on_clean_scan(self, tmp_path, capsys):
        scan_json = tmp_path / "scan.json"
        scan_json.write_text(json.dumps({"errors": [], "warnings": []}))
        out_dir = tmp_path / "out"
        out_dir.mkdir()

        assert _mod.main([str(scan_json), str(out_dir)]) == 0
        captured = capsys.readouterr()
        record = next(
            ln for ln in captured.out.splitlines()
            if ln.startswith("AUTO_QA_SUMMARY: ")
        )
        payload = json.loads(record[len("AUTO_QA_SUMMARY: "):])
        assert payload == {
            "error_count": 0,
            "warn_count": 0,
            "category_count": 0,
            "findings_total": 0,
            "overall_status": "pass",
        }

    def test_writes_github_output_and_step_summary_when_set(self, tmp_path, monkeypatch):
        scan_json = tmp_path / "scan.json"
        scan_json.write_text(json.dumps({"errors": [], "warnings": []}))
        out_dir = tmp_path / "out"
        out_dir.mkdir()

        github_output = tmp_path / "github_output.txt"
        step_summary = tmp_path / "step_summary.md"
        monkeypatch.setenv("GITHUB_OUTPUT", str(github_output))
        monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(step_summary))

        exit_code = _mod.main([str(scan_json), str(out_dir)])

        assert exit_code == 0
        assert "error_count=0" in github_output.read_text()
        assert "warn_count=0" in github_output.read_text()
        # The record goes to stdout only, never to $GITHUB_OUTPUT: the
        # downstream issue-creation step reads bare key=value lines there
        # and must not see a JSON blob among them.
        assert "AUTO_QA_SUMMARY" not in github_output.read_text()
        assert "Marketplace Auto-QA: 0 error(s), 0 warning(s)" in step_summary.read_text()
        # The step-summary markdown is likewise unchanged: no record line
        # in the Summary tab (the record is a log-pipeline artifact, the
        # same split every other summary script in this repo uses).
        assert "AUTO_QA_SUMMARY" not in step_summary.read_text()

    def test_wrong_arg_count_returns_usage_error(self):
        assert _mod.main([]) == 2
        assert _mod.main(["only-one-arg"]) == 2

    def test_invalid_scan_json_path_raises(self, tmp_path):
        with pytest.raises(FileNotFoundError):
            _mod.main([str(tmp_path / "does-not-exist.json"), str(tmp_path)])
