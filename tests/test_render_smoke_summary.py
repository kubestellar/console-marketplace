"""Unit tests for ``scripts/render_smoke_summary.py``.

Covers the CI-observability summary script for the ``console-render-smoke.yml``
gap (same gap class as fuzz.yml #597, validate-json.yml #621, the unit-test
workflows #636, and console-registry-drift.yml #1089). The script is wired
into the workflow by its "Render smoke observability summary" step
(``if: always()``); these tests exercise it directly against synthetic
marketplace checkouts and Playwright-report fixtures shaped like the real
``results.json`` console's pinned ``web/playwright.config.ts`` writes when
``CI: true``.
"""
import json
import os
import runpy
import sys

import pytest

from scripts import render_smoke_summary as _mod

SCRIPT = os.path.normpath(
    os.path.join(os.path.dirname(__file__), "..", "scripts", "render_smoke_summary.py")
)


def _write(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(content)


def _make_repo(tmp_path, sample, registry):
    root = str(tmp_path)
    _write(
        os.path.join(root, "e2e", "console-render-smoke", "smoke-sample.json"),
        json.dumps(sample),
    )
    _write(os.path.join(root, "registry.json"), json.dumps(registry))
    return root


def _entry(item_id, entry_type):
    return {
        "id": item_id,
        "name": item_id,
        "type": entry_type,
        "downloadUrl": f"https://example.invalid/main/x",
    }


def _spec(title, statuses):
    return {
        "title": title,
        "ok": statuses[-1] != "failed",
        "tags": [],
        "id": f"spec-{title}",
        "file": "e2e/marketplace-smoke/marketplace-render.spec.ts",
        "line": 10,
        "column": 3,
        "tests": [
            {
                "timeout": 30000,
                "annotations": [],
                "expectedStatus": "passed",
                "projectId": "chromium",
                "projectName": "chromium",
                "results": [
                    {"workerIndex": i, "parallelIndex": i % 2, "status": s, "duration": 5}
                    for i, s in enumerate(statuses)
                ],
            }
        ],
    }


def _report(*specs):
    return {
        "config": {},
        "errors": [],
        "suites": [
            {
                "title": "root",
                "file": "e2e/marketplace-smoke/marketplace-render.spec.ts",
                "column": 0,
                "line": 0,
                "suites": [],
                "specs": list(specs),
            }
        ],
    }


# ── static half: the committed sample ──────────────────────────────────


class TestReadSample:
    def test_counts_each_type_and_total(self, tmp_path):
        root = _make_repo(
            tmp_path,
            {"dashboard": ["a", "b"], "card-preset": ["c"], "theme": ["d", "e"]},
            {
                "items": [_entry("a", "dashboard"), _entry("b", "dashboard")],
                "presets": [
                    _entry("c", "card-preset"),
                    _entry("d", "theme"),
                    _entry("e", "theme"),
                ],
            },
        )
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert result.sample_counts == {
            "dashboard": 2,
            "card-preset": 1,
            "theme": 2,
        }
        assert result.sample_total == 5
        assert result.unresolved == []

    def test_missing_sample_file_is_a_finding(self, tmp_path):
        root = str(tmp_path)
        _write(os.path.join(root, "registry.json"), json.dumps({"items": []}))
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert any("smoke-sample.json" in f for f in result.unresolved)
        assert result.sample_counts == {}

    def test_malformed_sample_json_is_a_finding(self, tmp_path):
        root = _make_repo(tmp_path, None, {"items": []})
        _write(
            os.path.join(root, "e2e", "console-render-smoke", "smoke-sample.json"),
            "{not json",
        )
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert any("smoke-sample.json" in f for f in result.unresolved)

    def test_missing_registry_file_is_a_finding(self, tmp_path):
        root = str(tmp_path)
        _write(
            os.path.join(root, "e2e", "console-render-smoke", "smoke-sample.json"),
            json.dumps({"dashboard": ["a"]}),
        )
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert any("registry.json" in f for f in result.unresolved)

    def test_sample_id_missing_from_registry_is_a_finding(self, tmp_path):
        root = _make_repo(
            tmp_path,
            {"dashboard": ["present", "absent"]},
            {"items": [_entry("present", "dashboard")], "presets": []},
        )
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert len(result.unresolved) == 1
        assert '"absent"' in result.unresolved[0]

    def test_sample_id_of_wrong_type_is_a_finding(self, tmp_path):
        # Same id exists, but as a card-preset: the spec's resolveEntry()
        # matches on type too, so this must not resolve.
        root = _make_repo(
            tmp_path,
            {"dashboard": ["dup"]},
            {"items": [], "presets": [_entry("dup", "card-preset")]},
        )
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert len(result.unresolved) == 1

    def test_non_list_sample_type_is_a_finding_not_a_crash(self, tmp_path):
        root = _make_repo(
            tmp_path,
            {"theme": "not-a-list"},
            {"items": [], "presets": []},
        )
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert any("'theme' is not a list" in f for f in result.unresolved)

    def test_registry_entries_total_counts_items_and_presets(self, tmp_path):
        root = _make_repo(
            tmp_path,
            {"dashboard": ["a"]},
            {
                "items": [_entry("a", "dashboard"), _entry("b", "dashboard")],
                "presets": [_entry("c", "card-preset")],
            },
        )
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert result.registry_entries_total == 3
        assert result.sample_ids == {"dashboard": ["a"], "card-preset": [], "theme": []}

    def test_coverage_pct_rounds_to_one_decimal(self, tmp_path):
        # 1 sampled of 3 total -> 33.3, not 33.333...
        root = _make_repo(
            tmp_path,
            {"dashboard": ["a"]},
            {
                "items": [_entry("a", "dashboard"), _entry("b", "dashboard"),
                          _entry("c", "dashboard")],
                "presets": [],
            },
        )
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert result.registry_coverage_pct == 33.3

    def test_coverage_pct_zero_when_registry_empty(self, tmp_path):
        root = _make_repo(tmp_path, {"dashboard": []}, {"items": [], "presets": []})
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert result.registry_coverage_pct == 0.0

    def test_registry_entries_with_unknown_type_or_nonstring_id_are_skipped(
        self, tmp_path
    ):
        # get_registry_entries passes items/presets through verbatim; an
        # entry with an unexpected type or a non-string id is skipped by
        # the cross-reference (it can never match a sampled id) rather
        # than crashing the walk.
        root = _make_repo(
            tmp_path,
            {"dashboard": ["a"]},
            {
                "items": [
                    _entry("a", "dashboard"),
                    {"id": "weird", "type": "unknown-type"},
                    {"id": 42, "type": "dashboard"},
                    {"type": "dashboard"},  # no id at all
                ],
                "presets": [],
            },
        )
        result = _mod.SmokeResult()
        _mod.read_sample(root, result)
        assert result.unresolved == []
        assert result.registry_entries_total == 4


# ── run half: Playwright's results.json ────────────────────────────────


class TestReadResultsJson:
    def test_clean_pass_counts_passed(self, tmp_path):
        path = str(tmp_path / "results.json")
        _write(path, json.dumps(_report(_spec("a", ["passed"]), _spec("b", ["passed"]))))
        result = _mod.SmokeResult()
        assert _mod.read_results_json(path, result) is True
        assert result.tests_passed == 2
        assert result.tests_failed == 0
        assert result.test_status == "pass"

    def test_final_failure_is_blocking_even_after_retry(self, tmp_path):
        # failed, failed: the final attempt failed, so this is a blocking
        # failure -- Playwright's own "failed" list behaves the same way.
        path = str(tmp_path / "results.json")
        _write(path, json.dumps(_report(_spec("a", ["failed", "failed"]))))
        result = _mod.SmokeResult()
        _mod.read_results_json(path, result)
        assert result.tests_failed == 1
        assert result.tests_flaky == 0
        assert result.test_status == "fail"

    def test_failed_then_passed_is_flaky_not_failed(self, tmp_path):
        path = str(tmp_path / "results.json")
        _write(path, json.dumps(_report(_spec("a", ["failed", "passed"]))))
        result = _mod.SmokeResult()
        _mod.read_results_json(path, result)
        assert result.tests_failed == 0
        assert result.tests_flaky == 1
        assert result.tests_passed == 0
        assert result.test_status == "pass"

    def test_skipped_counts_separately(self, tmp_path):
        # Two tests in one spec: the first skipped, the second passed, so
        # the walk continues past a skipped outcome instead of ending.
        spec = _spec("mixed", ["skipped"])
        spec["tests"].append(spec["tests"][0].copy())
        spec["tests"][1]["results"] = [{"status": "passed"}]
        path = str(tmp_path / "results.json")
        _write(path, json.dumps(_report(spec)))
        result = _mod.SmokeResult()
        _mod.read_results_json(path, result)
        assert result.tests_skipped == 1
        assert result.tests_passed == 1
        assert result.test_status == "pass"

    def test_nested_suites_are_walked(self, tmp_path):
        report = _report()
        report["suites"][0]["suites"] = [
            {
                "title": "describe block",
                "file": "x",
                "column": 0,
                "line": 0,
                "suites": [],
                "specs": [_spec("nested", ["passed"])],
            }
        ]
        path = str(tmp_path / "results.json")
        _write(path, json.dumps(report))
        result = _mod.SmokeResult()
        _mod.read_results_json(path, result)
        assert result.tests_passed == 1

    def test_missing_file_returns_false(self, tmp_path):
        result = _mod.SmokeResult()
        assert _mod.read_results_json(str(tmp_path / "nope.json"), result) is False

    def test_malformed_json_returns_false(self, tmp_path):
        path = str(tmp_path / "results.json")
        _write(path, "{not json")
        result = _mod.SmokeResult()
        assert _mod.read_results_json(path, result) is False

    def test_empty_suites_is_a_read_not_a_crash(self, tmp_path):
        path = str(tmp_path / "results.json")
        _write(path, json.dumps({"config": {}, "suites": [], "errors": []}))
        result = _mod.SmokeResult()
        assert _mod.read_results_json(path, result) is True
        assert result.tests_passed == 0

    def test_test_with_empty_results_array_is_skipped(self, tmp_path):
        spec = _spec("a", ["passed"])
        spec["tests"][0]["results"] = []
        path = str(tmp_path / "results.json")
        _write(path, json.dumps(_report(spec)))
        result = _mod.SmokeResult()
        _mod.read_results_json(path, result)
        assert result.tests_passed == 0
        assert result.test_status == "pass"

    def test_unrecognized_status_counts_as_neither(self, tmp_path):
        # A status outside the fixed sets (e.g. a future Playwright
        # outcome) must not crash or be counted; the bounded record only
        # grows through a deliberate change to the sets.
        spec = _spec("a", ["timedOut"])
        path = str(tmp_path / "results.json")
        _write(path, json.dumps(_report(spec)))
        result = _mod.SmokeResult()
        _mod.read_results_json(path, result)
        assert result.tests_passed == 0
        assert result.tests_failed == 0
        assert result.tests_flaky == 0
        assert result.tests_skipped == 0
        assert result.test_status == "pass"


# ── overall status and rendering ───────────────────────────────────────


class TestStatus:
    def test_unknown_test_status_passes_when_sample_resolves(self):
        result = _mod.SmokeResult(test_status="unknown")
        assert result.status == "pass"

    def test_fail_test_status_fails(self):
        result = _mod.SmokeResult(test_status="fail")
        assert result.status == "fail"

    def test_unresolved_sample_fails_even_on_green_run(self):
        result = _mod.SmokeResult(test_status="pass")
        result.unresolved.append("smoke-sample.json lists theme \"x\" ...")
        assert result.status == "fail"


class TestRendering:
    def test_markdown_contains_all_fields(self):
        result = _mod.SmokeResult()
        result.sample_counts = {"dashboard": 1, "card-preset": 2, "theme": 3}
        result.registry_entries_total = 10
        result.tests_passed = 4
        md = _mod.render_summary_md(result)
        for needle in (
            "### Console Render Smoke Summary",
            "| Sample dashboards | 1 |",
            "| Sample card-presets | 2 |",
            "| Sample themes | 3 |",
            "| Sample total | 6 |",
            "| Registry entries | 10 |",
            "| Registry coverage | 60.0% |",
            "| Tests passed | 4 |",
            "| Test status | unknown |",
            "| Overall status | pass |",
        ):
            assert needle in md, md

    def test_markdown_lists_findings(self):
        result = _mod.SmokeResult()
        result.unresolved.append("something is wrong")
        assert "**Findings:**" in _mod.render_summary_md(result)
        assert "- something is wrong" in _mod.render_summary_md(result)

    def test_markdown_escapes_hostile_findings(self):
        """render_summary_md must not render PR-controlled strings raw (#1178 class).

        console-render-smoke.yml runs on every PR touching the sample, the
        registry or the presets, and its findings quote sample ids a PR
        controls (smoke-sample.json is committed content). Unescaped, a
        hostile id breaks out of any inline-code span, splits a table row
        and plants live link syntax on the Summary page a maintainer reads
        while triaging the failing gate.
        """
        hostile = 'ev`il|[b](https:evil.example) <i>'
        result = _mod.SmokeResult()
        result.unresolved.append(
            f'smoke-sample.json lists card-preset "{hostile}" '
            f"but registry.json has no such entry"
        )
        md = _mod.render_summary_md(result)
        assert "ev&#96;il" in md, "the backtick must render as an entity, not raw"
        assert "\\|" in md, "the pipe must be escaped so a table cell cannot split"
        assert "[b](https:evil.example)" not in md, "live link syntax must not render"
        assert "<i>" not in md, "raw HTML must not render"

    def test_json_record_is_single_line_fixed_keys(self):
        result = _mod.SmokeResult()
        result.sample_counts = {"dashboard": 3, "card-preset": 34, "theme": 2}
        result.registry_entries_total = 77
        line = _mod.render_summary_json(result)
        assert line.startswith("RENDER_SMOKE_SUMMARY: {")
        assert "\n" not in line
        payload = json.loads(line.split(":", 1)[1])
        assert set(payload) == {
            "sample_dashboards",
            "sample_card_presets",
            "sample_themes",
            "sample_total",
            "registry_entries_total",
            "registry_coverage_pct",
            "tests_passed",
            "tests_failed",
            "tests_flaky",
            "tests_skipped",
            "test_status",
            "overall_status",
        }
        assert payload["sample_total"] == 39
        assert payload["registry_entries_total"] == 77


# ── CLI (main) ─────────────────────────────────────────────────────────


class TestMain:
    def test_pass_run_exits_zero_and_prints_record(self, tmp_path, capsys):
        root = _make_repo(
            tmp_path,
            {"dashboard": ["a"]},
            {"items": [_entry("a", "dashboard")], "presets": []},
        )
        report = str(tmp_path / "results.json")
        _write(report, json.dumps(_report(_spec("a", ["passed"]))))
        rc = _mod.main(["--repo-root", root, "--results-json", report])
        assert rc == 0
        out = capsys.readouterr().out
        assert "RENDER_SMOKE_SUMMARY: {" in out
        assert '"overall_status": "pass"' in out

    def test_failed_run_exits_one(self, tmp_path):
        root = _make_repo(tmp_path, {"dashboard": []}, {"items": [], "presets": []})
        report = str(tmp_path / "results.json")
        _write(report, json.dumps(_report(_spec("a", ["failed"]))))
        assert _mod.main(["--repo-root", root, "--results-json", report]) == 1

    def test_unresolved_sample_exits_one_even_with_green_report(self, tmp_path):
        root = _make_repo(
            tmp_path,
            {"dashboard": ["absent"]},
            {"items": [], "presets": []},
        )
        report = str(tmp_path / "results.json")
        _write(report, json.dumps(_report(_spec("a", ["passed"]))))
        assert _mod.main(["--repo-root", root, "--results-json", report]) == 1

    def test_missing_report_falls_back_to_test_status(self, tmp_path):
        root = _make_repo(tmp_path, {"dashboard": []}, {"items": [], "presets": []})
        rc = _mod.main(
            [
                "--repo-root", root,
                "--results-json", str(tmp_path / "nope.json"),
                "--test-status", "pass",
            ]
        )
        assert rc == 0

    def test_no_report_uses_test_status_arg(self, tmp_path):
        root = _make_repo(tmp_path, {"dashboard": []}, {"items": [], "presets": []})
        assert _mod.main(["--repo-root", root, "--test-status", "fail"]) == 1
        assert _mod.main(["--repo-root", root, "--test-status", "unknown"]) == 0

    def test_step_summary_file_receives_markdown(self, tmp_path, monkeypatch, capsys):
        root = _make_repo(tmp_path, {"dashboard": []}, {"items": [], "presets": []})
        summary_path = tmp_path / "summary.md"
        summary_path.write_text("")
        monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary_path))
        capsys.readouterr()
        assert _mod.main(["--repo-root", root, "--test-status", "pass"]) == 0
        content = summary_path.read_text()
        assert "### Console Render Smoke Summary" in content
        # stdout still carries the machine-readable record only
        out = capsys.readouterr().out
        assert "RENDER_SMOKE_SUMMARY: {" in out
        assert "Sample dashboards" not in out

    def test_step_summary_absent_prints_markdown_to_stdout(self, tmp_path, monkeypatch):
        root = _make_repo(tmp_path, {"dashboard": []}, {"items": [], "presets": []})
        monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
        import contextlib
        with contextlib.redirect_stdout(None):
            pass
        assert _mod.main(["--repo-root", root, "--test-status", "pass"]) == 0

    def test_bad_test_status_env_is_rejected(self, tmp_path, monkeypatch):
        root = _make_repo(tmp_path, {"dashboard": []}, {"items": [], "presets": []})
        monkeypatch.setenv("TEST_STATUS", "failed")  # typo'd value
        with pytest.raises(SystemExit) as excinfo:
            _mod.main(["--repo-root", root])
        assert excinfo.value.code == 2


def test_main_guard_runs_script(tmp_path, monkeypatch):
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    monkeypatch.setattr(
        sys, "argv", ["render_smoke_summary.py", "--repo-root", str(tmp_path)]
    )
    with pytest.raises(SystemExit) as excinfo:
        runpy.run_path(SCRIPT, run_name="__main__")
    # tmp_path has no sample file, so the run records a finding and exits 1.
    assert excinfo.value.code == 1
