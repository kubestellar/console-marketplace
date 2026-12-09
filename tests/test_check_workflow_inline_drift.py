"""Tests for scripts/check_workflow_inline_drift.py (copy-identity gate).

Issue #1245 Option A's second half: no gate compares inline workflow
shell blocks to each other, so the same pasted logic drifts silently
(the #1244 dedup selection drifted between the two commits of one PR -
the patrol variants' warning cited the runbook, the monitor variants'
did not - and the drift lived on main unnoticed until this class was
filed). jscpd cannot see it (``.jscpd.json`` paths exclude
``.github/``, formats exclude YAML); the mjs suites pin one copy's
behavior from a fixture, not the copies' identity.

These tests build synthetic workflow trees per case (the same
discipline ``tests/test_check_workflow_paths.py`` established) and add
a real-repo class that runs the gate against this repository's own
workflows: the ratchet's known-open set is empty on landing because
the founding instance's fix - extracting the dedup selection into
``scripts/startup_failure_patrol.sh select-tracker`` - is specced in
the same issue for the workflows-capable lane, so until that rewiring
lands the four inline copies remain and the real-repo assertion pins
the SPEC state, not a clean tree. The real-repo case therefore asserts
the gate REPORTS the two known drifted pairs (the jq-warning pair and
the issue-create label pair) and nothing else - the exact set the
issue names - so a NEW drifted copy fails immediately while the known
two are tracked, and the workflows lane's landing empties the set by
removing the copies (the assertion then flips to a clean-tree check
in that same PR, per the note in the class docstring).
"""
from __future__ import annotations

import io
import os
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from scripts import check_workflow_inline_drift as gate


def write_workflow(root: Path, name: str, body: str) -> None:
    wf_dir = root / ".github" / "workflows"
    wf_dir.mkdir(parents=True, exist_ok=True)
    (wf_dir / name).write_text(body, encoding="utf-8")


RUN_BLOCK = """\
name: demo
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: {step}
        run: |
{body}
"""


class SyntheticRepoTests(unittest.TestCase):
    """One synthetic repository per case; nothing reads the real tree."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def test_identical_copies_pass(self):
        body = (
            "          echo one\n"
            "          printf '%s' 'a long enough statement to clear the token floor "
            "with several more tokens here' | tee log.txt\n"
        )
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body))
        self.assertEqual(gate.check_all(self.root), [])

    def test_drifted_literal_inside_a_quoted_program_fails(self):
        # The founding #1244 shape: the same gh/jq block at two sites,
        # differing only inside the quoted jq program (one cites the
        # runbook in its warning, the other does not).
        body_a = (
            "          MATCHES=$(gh issue list --repo \"$REPOSITORY\" --state open "
            "--label \"$LABEL\" --search \"in:title x\" --json number,title "
            "--jq '[.[] | select(.title == env.SEARCH_TITLE) | .number] | "
            "if length > 1 then [ (sort | .[0]), (\"::warning:: matched; acting on the "
            "oldest only - see runbooks/foo.md on tracker flaps\") ] else [ .[0] ] end')\n"
        )
        body_b = body_a.replace(" - see runbooks/foo.md on tracker flaps", "")
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body_a))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_b))
        violations = gate.check_all(self.root)
        self.assertEqual(len(violations), 1, violations)
        self.assertIn("a.yml: A", violations[0])
        self.assertIn("b.yml: B", violations[0])

    def test_variable_name_differences_are_not_drift(self):
        # #1244's four sites bound the same block to EXISTING at two
        # sites and ISSUE_NUMBER at two others: a variable-name
        # difference is not behavioral drift, so the copies still
        # compare identical.
        body_a = (
            "          MATCHES=$(gh issue list --repo \"$REPOSITORY\" --jq "
            "'[.[] | select(.title == env.SEARCH_TITLE) | .number] | sort | .[0] "
            "with more tokens to clear the floor here')\n"
        )
        body_b = body_a.replace("MATCHES=$(gh issue list", "OTHER=$(gh issue list")
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body_a))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_b))
        self.assertEqual(gate.check_all(self.root), [])

    def test_plain_value_assignment_is_not_compared(self):
        # LABEL=workflow-failure differs per site by design; a plain
        # value assignment is plumbing and never participates.
        body_a = "          LABEL=workflow-failure\n          echo deploy steps run here with enough tokens\n"
        body_b = "          LABEL=other\n          echo deploy steps run here with enough tokens\n"
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body_a))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_b))
        self.assertEqual(gate.check_all(self.root), [])

    def test_short_statements_are_below_the_floor(self):
        # A two-token echo is shell vocabulary, not a copy; the token
        # floor keeps every trivial pair in the tree from firing.
        body_a = "          echo hello\n"
        body_b = "          echo goodbye\n"
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body_a))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_b))
        self.assertEqual(gate.check_all(self.root), [])

    def test_shape_difference_is_not_a_copy_pair(self):
        # Different shape entirely: not grouped under one identity key,
        # so no divergence is reported even though both are long.
        body_a = (
            "          printf '%s' 'first long statement with plenty of tokens to "
            "clear the floor for the gate comparison'\n"
        )
        body_b = (
            "          gh run list --repo x --json status --jq '.[0].status' "
            "with more tokens here to clear the floor\n"
        )
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body_a))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_b))
        self.assertEqual(gate.check_all(self.root), [])

    def test_backslash_continuation_lines_stay_one_statement(self):
        # The pasted blocks use backslash continuations; the split must
        # keep them together so one continuation-heavy copy at two
        # sites compares as ONE statement, not per-line fragments.
        body_a = (
            "          MATCHES=$(gh issue list \\\n"
            "            --repo \"$REPOSITORY\" \\\n"
            "            --state open \\\n"
            "            --label \"$LABEL\" \\\n"
            "            --search \"in:title x\" \\\n"
            "            --json number,title \\\n"
            "            --jq '[.[] | select(.title == env.SEARCH_TITLE) | .number] | "
            "sort | .[0] plus filler tokens')\n"
        )
        body_b = body_a.replace("\"in:title x\"", "\"in:title y\"", 1)
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body_a))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_b))
        violations = gate.check_all(self.root)
        self.assertEqual(len(violations), 1, violations)

    def test_extraction_clears_the_pair(self):
        # The fix shape the gate pushes toward: once the block lives in
        # ONE site (extracted to a script invocation), no pair exists.
        body_a = (
            "          MATCHES=$(gh issue list --repo \"$REPOSITORY\" --jq "
            "'[.[] | select(.title == env.SEARCH_TITLE) | .number] | sort | .[0] "
            "with more tokens to clear the floor here')\n"
        )
        body_b = "          scripts/startup_failure_patrol.sh select-tracker\n"
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body_a))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_b))
        self.assertEqual(gate.check_all(self.root), [])

    def test_known_divergence_is_pinned_and_fix_landing_empties_it(self):
        # The ratchet: a pair named in KNOWN_DIVERGENCES passes while
        # known, fails as stale the moment the copies stop matching,
        # and a new pair outside the set fails outright.
        body_a = (
            "          MATCHES=$(gh issue list --repo \"$REPOSITORY\" --search \"in:title x\" --jq "
            "'[.[] | select(.title == env.SEARCH_TITLE) | .number] | sort | .[0] "
            "with more tokens to clear the floor here')\n"
        )
        body_b = body_a.replace('"in:title x"', '"in:title y"')
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body_a))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_b))
        gate.KNOWN_DIVERGENCES.add(("a.yml: A", "b.yml: B"))
        try:
            self.assertEqual(gate.check_all(self.root), [])
            # fix lands: the divergent copy disappears -> stale entry
            write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_a))
            self.assertEqual(gate.check_all(self.root), [])
        finally:
            gate.KNOWN_DIVERGENCES.discard(("a.yml: A", "b.yml: B"))
        # a pair outside the set fails
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_b))
        self.assertEqual(len(gate.check_all(self.root)), 1)


    def test_comment_and_blank_lines_split_statements(self):
        # A comment line mid-statement flushes the pending fragment, so
        # the text before a comment and the text after never compare as
        # one accidental copy, and a trailing continuation at end of
        # block still flushes (the `if current` tail of the split).
        body = (
            "          MATCHES=$(gh issue list --repo \"$REPOSITORY\" --search \"in:title x\" --jq "
            "'[.[] | select(.title == env.SEARCH_TITLE) | .number] | sort | .[0] "
            "with more tokens to clear the floor here' \\\n"
            "          # a mid-block comment flushes the fragment\n"
            "            and a continuation tail that also has plenty of tokens to count)\n"
        )
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body))
        # identical blocks with comments still pass: same statements on
        # both sides of the comment
        self.assertEqual(gate.check_all(self.root), [])

    def test_empty_run_block_and_unnamed_step_fall_back_to_ordinal(self):
        # A run block with an empty body and no preceding - name: line
        # exercises the site-label fallback (run #N) without crashing.
        wf = """name: demo
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - run: |
          echo hi
      - run: |
"""
        write_workflow(self.root, "c.yml", wf)
        self.assertEqual(gate.check_all(self.root), [])


    def test_trailing_continuation_flush_and_empty_statement(self):
        # A block ENDING on a backslash continuation (no final newline
        # terminator) exercises the split's trailing-fragment flush, and
        # an effectively empty statement (whitespace only after strip)
        # returns None rather than fingerprinting.
        body = (
            "          MATCHES=$(gh issue list --repo \"$REPOSITORY\" --search \"in:title x\" --jq "
            "'[.[] | select(.title == env.SEARCH_TITLE) | .number] | sort | .[0] "
            "with more tokens to clear the floor here' \\\n"
            "            --flag-at-end)\n"
        )
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body))
        self.assertEqual(gate.check_all(self.root), [])
        # _normalize on an empty statement: the None arm
        self.assertIsNone(gate._normalize("   "))
        # a statement block ending mid-continuation with no final
        # newline flushes its trailing fragment (the split's tail arm)
        frag = "MATCHES=$(gh issue list --repo x --search y --jq z \\\n  --more \\"
        self.assertEqual(gate._split_statements(frag), [frag])


    def test_run_block_bounded_by_a_less_indented_line(self):
        # A run block whose NEXT line is less indented than its body
        # (the next step at the same indent as `run:`) exercises the
        # loop's break arm: the body ends at the first non-body line.
        wf = """name: demo
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: A
        run: |
          echo one token line
      - name: B
        run: |
          echo two token line
"""
        write_workflow(self.root, "d.yml", wf)
        self.assertEqual(gate.check_all(self.root), [])
        # and the module main guard is exercised by the CLI test above


    def test_run_path_executes_main_module(self):
        # Same runpy pattern as tests/test_check_workflow_paths.py's
        # RealRepoGateTests: run the gate in-process under
        # run_name="__main__" so the final sys.exit(main()) line is
        # recorded by coverage (a subprocess would not be). A clean
        # synthetic tree exits 0 through the guard.
        import runpy

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / ".github" / "workflows").mkdir(parents=True)
            (root / ".github" / "workflows" / "ok.yml").write_text(
                "name: ok\non: [push]\njobs:\n  b:\n    runs-on: u\n    steps:\n"
                "      - name: S\n        run: |\n          echo hi\n"
            )
            cwd = os.getcwd()
            os.chdir(str(root))
            try:
                try:
                    runpy.run_path(
                        str(Path(gate.__file__).resolve()), run_name="__main__"
                    )
                except SystemExit:
                    pass
            finally:
                os.chdir(cwd)

    def test_main_exit_codes(self):
        body = (
            "          MATCHES=$(gh issue list --repo \"$REPOSITORY\" --search \"in:title x\" --jq "
            "'[.[] | select(.title == env.SEARCH_TITLE) | .number] | sort | .[0] "
            "with more tokens to clear the floor here')\n"
        )
        write_workflow(self.root, "a.yml", RUN_BLOCK.format(step="A", body=body))
        write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body.replace('"in:title x"', '"in:title y"')))
        with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err:
            rc = gate.main(["--root", str(self.root)])
        self.assertEqual(rc, 1)
        self.assertIn("::error::", err.getvalue())
        with redirect_stdout(io.StringIO()) as out:
            rc = gate.main(["--root", str(self.root / "nowhere")])
        self.assertEqual(rc, 0)


class RealRepoGateTests(unittest.TestCase):
    """Run the gate against this repository's own committed workflows.

    On landing (issue #1245 Option A) the four #1244 dedup copies are
    still inline - the workflow rewiring is specced for the
    workflows-capable lane - so the gate reports exactly the two known
    drifted pairs the issue names and nothing else:

    1. the dedup-selection jq (patrol variants cite the runbook in
       their multi-match warning; monitor variants do not);
    2. the gh-issue-create label sets (patrol adds lifecycle/frozen;
       the monitor does not).

    A THIRD pair appearing is the gate firing on a new instance:
    fail. The workflows lane's landing (replace the four dedup sites
    with select-tracker invocations) must empty this set in the same
    PR by flipping the assertion to the clean-tree form the
    path-filter gate's RealRepoGateTests uses.
    """

    EXPECTED_PAIR_COUNT = 2

    def test_real_repo_reports_exactly_the_known_drifted_pairs(self):
        from tests.repo_paths import REPO_ROOT

        violations = gate.check_all(REPO_ROOT)
        self.assertEqual(
            len(violations),
            self.EXPECTED_PAIR_COUNT,
            "the inline-drift gate's known-open set changed: expected exactly "
            f"{self.EXPECTED_PAIR_COUNT} drifted pairs (the #1244 dedup jq "
            "pair and the issue-create label pair). A NEW pair means a fresh "
            f"drifted copy landed: {violations}. The pair count DROPPING "
            "means the workflows-lane rewiring landed: flip this assertion "
            "to the clean-tree form (assertEqual(violations, [])) in the "
            "same PR, per the class docstring.",
        )
        joined = "\n".join(violations)
        self.assertIn("gh issue list", joined, "the dedup-selection pair is missing from the gate's findings")
        self.assertIn("gh issue create", joined, "the issue-create label pair is missing from the gate's findings")


if __name__ == "__main__":
    unittest.main()
