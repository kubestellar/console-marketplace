"""Regression tests for the shared markdown escaper in
``scripts/step_summary_io.py`` (issue #1178's render-boundary rule).

``fuzz_summary.py``, ``validate_json_summary.py``,
``render_smoke_summary.py`` and ``auto_qa_report.py`` all write
PR-controlled strings into ``$GITHUB_STEP_SUMMARY`` (and, for
auto_qa_report, into the auto-filed [Auto-QA] issue bodies), and all now
route them through ``md_escape``. This module pins the escaper's own
contract, so a future edit to the entity table or the ordering fails
here rather than silently re-opening the class at four render boundaries:

- the entity table and the backslash-first, pipe-last ordering
  (kubestellar/console-kb #2637's break-out bug was an ordering bug);
- benign metacharacter-free strings pass through byte-identical, so the
  renderer output a reader sees is unchanged for every honest input;
- the table stays identical to ``validate_marketplace_lib.results``
  (issue #1178's fix), the other copy of the same rule - the two cannot
  drift apart.
"""
from __future__ import annotations

from scripts import step_summary_io
from scripts.validate_marketplace_lib.results import _MD_ESCAPE_ENTITIES


def test_entity_table_and_ordering_are_pinned():
    # Ordering is load-bearing: backslash must double FIRST (a raw
    # backslash surviving ahead of the pipe rule's `\|` output would
    # render as backslash + UNescaped pipe and split a table cell), and
    # the pipe escape must be LAST (the cell cannot split once brackets
    # and angles are inert). See kubestellar/console-kb #2637.
    assert step_summary_io.MD_ESCAPE_ENTITIES == (
        ("\\", "\\\\"),
        ("&", "&amp;"),
        ("<", "&lt;"),
        (">", "&gt;"),
        ("`", "&#96;"),
        ("[", "&#91;"),
        ("]", "&#93;"),
        ("|", "\\|"),
    )


def test_benign_strings_pass_through_byte_identical():
    for benign in (
        "dashboards/gitops-pipeline/dashboard.json: invalid JSON",
        "registry entry 'cncf-crossplane' has no matching file",
        "12 errors, plain message, 2026-12-08T08:13Z",
    ):
        assert step_summary_io.md_escape(benign) == benign


def test_hostile_string_has_no_live_markdown_left():
    hostile = 'ev`il|[b](https:evil.example) <i>&'
    escaped = step_summary_io.md_escape(hostile)
    # No live markdown syntax survives: the backtick, the bracket pair
    # and the angle brackets are all entity-encoded, and the pipe is
    # escaped. (A literal '&' can appear inside the entity syntax
    # itself, e.g. '&#96;' -- what must hold is that the input's own
    # trailing '&' doubled to '&amp;'.)
    assert "`" not in escaped
    assert "[b]" not in escaped
    assert "<i>" not in escaped
    assert "ev&#96;il" in escaped
    assert "\\|" in escaped
    assert "&lt;i&gt;" in escaped
    assert escaped.endswith("&amp;")


def test_backslash_first_ordering_holds_the_pipe_escape():
    # A backslash immediately before a pipe must not unescape the pipe:
    # the doubling happens first, so `\|` becomes `\\\|` and the final
    # rendered cell keeps its escaped pipe (console-kb #2637's bug).
    escaped = step_summary_io.md_escape("x\\|y")
    assert escaped == "x\\\\\\|y"


def test_matches_validate_marketplace_lib_results_copy():
    # issue #1178's fix landed the rule in
    # validate_marketplace_lib/results.py; step_summary_io carries the
    # same rule for the four scripts that import the writer. The two
    # tables must stay identical or the renderers drift apart.
    assert step_summary_io.MD_ESCAPE_ENTITIES == _MD_ESCAPE_ENTITIES
    hostile = 'ev`il|[b](https:evil.example) <i>'
    assert step_summary_io.md_escape(hostile) == (
        __import__(
            "scripts.validate_marketplace_lib.results", fromlist=["_md_escape"]
        )._md_escape(hostile)
    )
