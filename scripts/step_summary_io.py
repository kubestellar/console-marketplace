#!/usr/bin/env python3
"""Shared ``$GITHUB_STEP_SUMMARY`` writer and markdown escaper for the
CI-observability scripts.

``scripts/fuzz_summary.py``, ``scripts/validate_json_summary.py``, and
``scripts/auto_qa_report.py`` each independently re-implemented the same
6-line "append to ``$GITHUB_STEP_SUMMARY`` when set, else print" block.
This module extracts that single helper so the three scripts share one
implementation instead of three copies that can drift out of sync.

``md_escape`` is the render-boundary escaping rule the #1178 gate class
established: every renderer that writes PR-controlled strings (file
paths from the tree, registry ids, sample ids) into a markdown artifact
passes them through one escape helper first. It lives here, beside the
writer every renderer already imports, so a renderer cannot gain the
writer without gaining the escaper; ``validate_marketplace_lib.results``
keeps its own copy of the rule (issue #1178's fix) and the pinned
entity-table test here keeps the two from drifting apart.
"""
from __future__ import annotations

import os

# The entity table mirrors ``_MD_ESCAPE_ENTITIES`` in
# ``validate_marketplace_lib/results.py`` (issue #1178) and the landed
# bash helpers the same class fixed elsewhere (kubestellar/homebrew-tap
# ``scripts/lib_emit_summary.sh`` md_escape_field, kubestellar/console
# ``scripts/lib_md_escape.sh``, this repo's own
# ``scripts/startup_failure_patrol.sh`` md_escape_field). The
# backslash-first, pipe-last ordering is load-bearing: GFM reads ``\\x``
# as an escape for x, so a raw backslash surviving ahead of the pipe
# rule's ``\\|`` output would render as backslash + UNescaped pipe and
# split a table cell (the kubestellar/console-kb #2637 bug).
MD_ESCAPE_ENTITIES = (
    ("\\", "\\\\"),
    ("&", "&amp;"),
    ("<", "&lt;"),
    (">", "&gt;"),
    ("`", "&#96;"),
    ("[", "&#91;"),
    ("]", "&#93;"),
    ("|", "\\|"),
)


def md_escape(value: str) -> str:
    """Render ``value`` as inert markdown content.

    Entities render as the literal characters on GitHub, so a reader still
    sees the original path or id; the markdown metacharacters themselves
    cannot break out of a code span, split a table row, or plant live
    link syntax. Benign strings (no metacharacters) pass through
    byte-identical, which the regression tests pin.
    """
    for old, new in MD_ESCAPE_ENTITIES:
        value = value.replace(old, new)
    return value


def write_step_summary(markdown: str) -> None:
    """Append ``markdown`` to ``$GITHUB_STEP_SUMMARY`` if set, else print it."""
    step_summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if step_summary:
        with open(step_summary, "a", encoding="utf-8") as fh:
            fh.write(markdown)
    else:
        print(markdown)
