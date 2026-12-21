"""Ratchet-membership gate for the coverage report's ``--include`` patterns
(issue #1464; the kubestellar/homebrew-tap#816 class ported to this
repository, per that accepted gate proposal's maintainer ruling of
2026-12-04).

``python-unit-tests.yml`` enforces a hard ``--fail-under=100`` over
``scripts/*.py,scripts/validate_marketplace_lib/*.py`` - two flat patterns.
In coverage.py's glob semantics a single ``*`` does not cross a path
separator (the same rule GitHub ``paths:`` filters use, and the rule
``check_workflow_paths.glob_to_regex`` documents for this repository), so
those two patterns enumerate exactly two directories: a Python file in any
NEW ``scripts/`` subdirectory starts life outside the 100% gate, and
nothing fails, whatever its coverage. That is the tap#816 root cause in a
third shape - gate membership is opt-in, hand-enumerated - and the ruling's
fix polarity applies: membership becomes mandatory-by-default with an
explicit, named exclusion as the only escape hatch.

This suite pins the contract in both directions:

* **Membership** (the ruling's gate): every non-test ``scripts/**/*.py``
  module that exists on disk must be matched by at least one of the three
  ``--include`` pattern sets the workflow carries. A new nested module
  fails here the moment it lands, naming the module and the two files to
  edit. Modules may be excluded only by the literal ``EXCLUSIONS`` table
  below (module path -> one-line reason), never by convention.
* **Derivation** (the #1389 lesson): the patterns are parsed out of
  ``.github/workflows/python-unit-tests.yml`` at test time, never pasted,
  so the test cannot drift from the workflow it gates. The parsing helper
  also proves the workflow still carries its ``--include`` uses
  (report/html/json): dropping one from the workflow fails the parse
  before any membership question is asked.

The sibling suites already use the recursive spelling where a directory
tree is intended (node's ``--test-coverage-include='scripts/**'`` and
vitest's ``web/src/**``), so the Python side's flat pair is the outlier
this gate keeps honest until the workflow half lands (the one-line flip
to ``scripts/**/*.py`` recorded in the issue; that flip is in a workflow
file, which the filing lane's token cannot push).

Tree-local by construction: reads this repository's own ``scripts/`` tree
and workflow text; no network, no coverage execution. The glob semantics
are re-implemented here as a ``glob_to_regex``-compatible matcher rather
than imported from ``coverage`` - a pinned third-party dependency must not
be loadable-at-test-time for the ratchet to stay honest, and the
``GlobSemanticsTests`` cases pin the one rule the gate relies on
red-first.
"""
from __future__ import annotations

import re
import unittest
from pathlib import Path

from tests.repo_paths import REPO_ROOT

WORKFLOW_PATH = REPO_ROOT / ".github" / "workflows" / "python-unit-tests.yml"

# The workflow's coverage-report steps this gate derives its patterns from,
# in the order the job runs them. A step rename fails the presence arm
# loudly instead of silently skipping the gate.
COVERAGE_STEPS = (
    "Generate coverage report",
    "Check coverage threshold",
)


# The only modules exempt from mandatory ratchet membership. Per the
# tap#816 ruling's note 2: a literal allowlist (module path -> reason),
# not a filename convention, so every exemption is a diff line a reviewer
# can question. A module listed here whose file no longer exists fails
# the stale-entry arm, and a module listed here that the patterns DO
# match fails the dead-text arm.
EXCLUSIONS: dict[str, str] = {}


def _glob_to_regex(pattern: str) -> re.Pattern[str]:
    """Translate a coverage ``--include`` glob into a regex.

    A single ``*`` or ``?`` does not cross ``/``; ``**`` does - the rule
    ``check_workflow_paths.glob_to_regex`` documents for GitHub
    ``paths:`` filters and coverage.py applies to ``--include``. A ``**``
    between two separators matches zero or more segments (coverage.py's
    own ``GlobMatcher`` semantics: ``scripts/**/*.py`` matches
    ``scripts/mod.py``), so ``/**/`` renders as an optional segment run
    rather than a mandatory one.
    """
    out: list[str] = []
    i = 0
    while i < len(pattern):
        if pattern.startswith("**", i):
            if i > 0 and pattern[i - 1] == "/" and pattern.startswith("/", i + 2):
                # `/**/` collapses to an optional segment run.
                if out and out[-1] == re.escape("/"):
                    out.pop()
                out.append("(?:/.*)?")
                i += 3
                continue
            out.append(".*")
            i += 2
            continue
        c = pattern[i]
        if c == "*":
            out.append("[^/]*")
        elif c == "?":
            out.append("[^/]")
        else:
            out.append(re.escape(c))
        i += 1
    return re.compile("^" + "".join(out) + "$")


def _workflow_text() -> str:
    if not WORKFLOW_PATH.is_file():
        raise AssertionError(
            f"{WORKFLOW_PATH} is missing; this suite gates its --include patterns"
        )
    return WORKFLOW_PATH.read_text(encoding="utf-8")


def workflow_include_patterns() -> list[list[str]]:
    """Parse every ``--include='...'`` pattern set from the workflow text.

    Each ``--include`` flag carries one comma-separated pattern list;
    coverage's CLI splits that string on commas (``unshell_list``), so the
    returned list has one entry per flag found, each a list of patterns.
    The three coverage-report invocations (json, html, report) all carry
    the same list today; parsing each independently keeps the gate honest
    if they ever diverge.
    """
    text = _workflow_text()
    stripped = re.sub(r"(?m)^\s*#.*$", "", text)
    sets: list[list[str]] = []
    for value in re.findall(r"--include='([^']+)'", stripped):
        sets.append([p.strip() for p in value.split(",") if p.strip()])
    if not sets:
        raise AssertionError(
            "python-unit-tests.yml carries no --include='...' coverage "
            "patterns; the coverage gate's scope cannot be derived. "
            "Restore the --include flags on the coverage report/html/json "
            "steps or update this suite in the same change."
        )
    return sets


def scripts_python_modules() -> list[str]:
    """Every Python module under ``scripts/`` (repo-relative, posix)."""
    root = REPO_ROOT / "scripts"
    return sorted(p.relative_to(REPO_ROOT).as_posix() for p in root.rglob("*.py"))


def is_test_module(rel: str) -> bool:
    name = rel.rsplit("/", 1)[-1]
    return name.startswith("test_") or name.endswith("_test.py")


class GlobSemanticsTests(unittest.TestCase):
    """Pin the glob rule the membership gate relies on.

    These cases document (in red-first form) the exact blindness the
    issue reproduces: a single ``*`` does not match a path separator. If
    coverage.py ever changes this rule upstream, these cases fail before
    the real-repo arms can mislead anyone.
    """

    def test_single_star_matches_flat_but_not_nested(self):
        flat = _glob_to_regex("scripts/*.py")
        self.assertTrue(flat.match("scripts/mod.py"))
        self.assertFalse(flat.match("scripts/subdir/nested.py"))

    def test_double_star_matches_flat_and_nested(self):
        # coverage.py's own GlobMatcher treats `**` as matching zero or
        # more path segments, so the recursive spelling covers the flat
        # tree too (verified against coverage 7.6.10, the CI pin).
        rec = _glob_to_regex("scripts/**/*.py")
        self.assertTrue(rec.match("scripts/mod.py"))
        self.assertTrue(rec.match("scripts/subdir/nested.py"))
        self.assertTrue(rec.match("scripts/a/b/c/nested.py"))


class WorkflowParseTests(unittest.TestCase):
    """The workflow's --include sets are derivable and self-consistent."""

    def test_all_coverage_include_sets_agree(self):
        # html and json ride inside "Generate coverage report"; the
        # threshold check is its own step. All three must carry the same
        # set: a divergence means one report omits modules the gate
        # counts (the #1389 undercount shape, one report over).
        sets = workflow_include_patterns()
        self.assertGreaterEqual(len(sets), 3, "expected >= 3 --include uses")
        first = sets[0]
        for i, s in enumerate(sets[1:], start=1):
            self.assertEqual(
                first,
                s,
                f"--include use #{i + 1} differs from the first ({first} vs "
                f"{s}); every coverage report must scope the same module set",
            )

    def test_every_include_pattern_targets_scripts(self):
        for s in workflow_include_patterns():
            for p in s:
                self.assertTrue(
                    p.startswith("scripts/"),
                    f"pattern {p!r} does not target scripts/; the gate's "
                    "scope is the scripts/ tree",
                )


class MembershipGateTests(unittest.TestCase):
    """The tap#816 ruling's gate, against this repository's real tree.

    Every non-test Python module under ``scripts/`` must be matched by
    the workflow's ``--include`` patterns, unless it carries a literal,
    reasoned entry in ``EXCLUSIONS``.
    """

    def test_every_scripts_python_module_is_ratcheted(self):
        patterns = [
            _glob_to_regex(p) for s in workflow_include_patterns() for p in s
        ]
        modules = scripts_python_modules()
        self.assertTrue(modules, "scripts/ carries no Python modules; parsing broke?")
        missing = [
            m
            for m in modules
            if not is_test_module(m)
            and m not in EXCLUSIONS
            and not any(rx.match(m) for rx in patterns)
        ]
        self.assertEqual(
            missing,
            [],
            "scripts/ modules invisible to the 100% coverage gate "
            "(--include patterns do not match them; the flat 'scripts/*.py' "
            "spelling does not cross '/'). Either make the workflow's "
            "--include patterns recursive ('scripts/**/*.py', the recorded "
            "workflow half of the issue) or add a reasoned EXCLUSIONS entry "
            "in the same change: " + ", ".join(missing),
        )

    def test_exclusions_table_has_no_stale_entries(self):
        on_disk = set(scripts_python_modules())
        stale = sorted(e for e in EXCLUSIONS if e not in on_disk)
        self.assertEqual(
            stale,
            [],
            "EXCLUSIONS lists modules that no longer exist; remove the "
            "stale entries so the allowlist stays reviewable: "
            + ", ".join(stale),
        )

    def test_exclusions_are_actually_excluded(self):
        # The mirror arm: an EXCLUSIONS entry that the patterns DO match
        # is not an exclusion, it is dead text. A module matched by the
        # ratchet must not sit in the allowlist.
        patterns = [
            _glob_to_regex(p) for s in workflow_include_patterns() for p in s
        ]
        dead = sorted(e for e in EXCLUSIONS if any(rx.match(e) for rx in patterns))
        self.assertEqual(
            dead,
            [],
            "EXCLUSIONS entries already matched by the --include patterns "
            "(remove them; the allowlist is only for modules the gate "
            "cannot see): " + ", ".join(dead),
        )

    def test_test_modules_are_identified_by_both_conventions(self):
        self.assertTrue(is_test_module("scripts/test_foo.py"))
        self.assertTrue(is_test_module("scripts/subdir/foo_test.py"))
        self.assertFalse(is_test_module("scripts/mod.py"))
        self.assertFalse(is_test_module("scripts/validate_marketplace_lib/cli.py"))


class WorkflowStepPresenceTests(unittest.TestCase):
    """The coverage steps this gate parses still exist in the workflow."""

    def test_coverage_steps_present(self):
        text = _workflow_text()
        for step in COVERAGE_STEPS:
            self.assertIn(
                step,
                text,
                f"workflow step {step!r} is gone; this suite derives the "
                "--include patterns from it, so rename the suite in the "
                "same change",
            )


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
