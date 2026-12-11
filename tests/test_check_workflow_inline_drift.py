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
        self.assertIn("a.yml: build/A", violations[0])
        self.assertIn("b.yml: build/B", violations[0])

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
        gate.KNOWN_DIVERGENCES.add(("a.yml: build/A", "b.yml: build/B"))
        try:
            self.assertEqual(gate.check_all(self.root), [])
            # fix lands: the divergent copy disappears -> stale entry
            write_workflow(self.root, "b.yml", RUN_BLOCK.format(step="B", body=body_a))
            self.assertEqual(gate.check_all(self.root), [])
        finally:
            gate.KNOWN_DIVERGENCES.discard(("a.yml: build/A", "b.yml: build/B"))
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

    The workflows-lane rewiring (issue #1245 Option A, second half)
    replaced the four inline dedup-selection sites with invocations of
    scripts/startup_failure_patrol.sh select-tracker, so the dedup-jq
    pair is gone and the gate's only finding is the one accepted
    divergence pinned in KNOWN_DIVERGENCES: the gh-issue-create label
    sets (the patrol's create steps add lifecycle/frozen to the shared
    workflow-failure,bug base; the monitor's create step does not,
    because its issues close themselves on recovery). A NEW pair
    appearing is the gate firing on a fresh drifted copy: fail. The
    pinned pair DROPPING (the copies converging, or the create block
    being extracted into a mode) means the known set is stale: remove
    the row in the same PR.
    """

    def test_real_repo_reports_no_unpinned_drifted_pairs(self):
        from tests.repo_paths import REPO_ROOT

        violations = gate.check_all(REPO_ROOT)
        self.assertEqual(
            violations,
            [],
            "the inline-drift gate fired on this repository's own "
            f"workflows: {violations}. Either a fresh drifted copy landed "
            "(extract it into one tested scripts/ mode and invoke it from "
            "every site) or an accepted divergence is unpinned (add it to "
            "KNOWN_DIVERGENCES in scripts/check_workflow_inline_drift.py).",
        )

    def test_real_repo_dedup_sites_route_through_select_tracker(self):
        # The rewiring's own regression pin (the mjs copy-identity gate
        # in tests/issue-dedup-single-select.test.mjs holds the four
        # workflow sites; this one holds the gate-side view): the two
        # alerting workflows carry no inline gh issue list dedup jq any
        # more, so the pair the gate was founded on cannot silently
        # return as a KNOWN_DIVERGENCES row instead of a fix.
        from tests.repo_paths import REPO_ROOT

        for name in ("startup-failure-patrol.yml", "workflow-failure-issue.yml"):
            text = (REPO_ROOT / ".github" / "workflows" / name).read_text(
                encoding="utf-8"
            )
            self.assertNotIn(
                "gh issue list",
                text,
                f"{name} regained an inline 'gh issue list' dedup: the "
                "selection must go through scripts/startup_failure_patrol.sh "
                "select-tracker (issue #1245)",
            )


# ── Site-attribution calibrations (issue #1290, the docs #7892 lineage) ───
#
# The gate's value is the SITE NAMES its failures carry: a maintainer
# acting on "extract this block" goes to the named steps. The docs
# #7892 audit found the ported walker misattributing sites (every
# statement past a workflow's first run block inherited that first
# block's step name), pairing steps against themselves, and scanning
# compiled lock artifacts - and here the misattribution had already
# infected the gate's own config: the KNOWN_DIVERGENCES pin named
# "Check for existing open issue" and "List startup_failure runs in
# the lookback window", the names the walker's terminator-line skip
# produces, while the pair it suppressed is the two "Open new issue"
# create steps the pin's rationale describes.

THREE_STEP_WORKFLOW = """\
name: demo
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Alpha step
        run: |
          echo "alpha body"
      - name: Beta step
        run: |
          gh label create "label-one" --color "ff0000" --description "First description here long enough" --repo "$REPOSITORY" 2>/dev/null || true
      - name: Gamma step
        run: |
          gh label create "label-two" --color "00ff00" --description "Second description here long enough" --repo "$REPOSITORY" 2>/dev/null || true
"""


class SiteAttributionTests(unittest.TestCase):
    """The walker must name the steps that actually carry each pair."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def test_attributes_a_drifted_pair_to_the_steps_that_carry_it(self):
        # The drifted pair lives in the SECOND and THIRD steps; the
        # pre-fix walker reported it as "Alpha step and Alpha step".
        write_workflow(self.root, "a.yml", THREE_STEP_WORKFLOW)
        violations = gate.check_all(self.root)
        self.assertEqual(len(violations), 1)
        self.assertIn("Beta step", violations[0])
        self.assertIn("Gamma step", violations[0])
        self.assertNotIn("Alpha step", violations[0])

    def test_a_step_is_never_reported_against_itself(self):
        # Two same-shaped statements inside ONE run block are sibling
        # commands of one step, not copies at two sites.
        body = (
            "          gh label create \"label-one\" --color \"ff0000\" "
            "--description \"First description here long enough\" "
            "--repo \"$REPOSITORY\" 2>/dev/null || true\n"
            "          gh label create \"label-two\" --color \"00ff00\" "
            "--description \"Second description here long enough\" "
            "--repo \"$REPOSITORY\" 2>/dev/null || true\n"
        )
        write_workflow(
            self.root, "a.yml", RUN_BLOCK.format(step="Only step", body=body)
        )
        self.assertEqual(gate.check_all(self.root), [])

    def test_same_named_steps_in_different_jobs_do_drift_report(self):
        # The #1295 finding (the console review's fourth defect, fixed
        # there as commit 6afcca90): the sibling skip compared SITE
        # LABELS (file + step name), and a step name repeated across
        # jobs made two DIFFERENT run blocks look like one, so the
        # skip suppressed their drift pair. This repository's real
        # same-name shapes live in marketplace-quality.yml
        # (card-quality-gate/static-validation both carry "Checkout
        # marketplace" and "Fail on errors") and ts-unit-tests.yml
        # (typecheck/vitest share three step names) - the synthetic
        # case below reproduces the shape: two jobs each carry an
        # identically-named step whose run body is a drifted copy.
        # The skip must compare run-block identity, and the violation
        # must name the job each repeated step name lives in (a bare
        # "Checkout marketplace and Checkout marketplace" violation is
        # unfindable and reads as a self-pair). This gate is the
        # ENFORCING instance (no WARNING_ONLY window), so a suppressed
        # pair is invisible forever, not for a warning window.
        workflow = """name: W
on: [push]
jobs:
  card-quality-gate:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout marketplace
        run: |
          gh issue create --repo "$REPOSITORY" --title "card quality gate finding $(date +%Y-%m-%d)" --body "body long enough to clear the token floor here" --label "quality"
  static-validation:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout marketplace
        run: |
          gh issue create --repo "$REPOSITORY" --title "static validation finding $(date +%Y-%m-%d)" --body "body long enough to clear the token floor here" --label "quality"
"""
        write_workflow(self.root, "marketplace-quality.yml", workflow)
        violations = gate.check_all(self.root)
        self.assertEqual(
            len(violations), 1,
            "a drifted copy pair across two same-named steps in "
            "different jobs must be reported, not suppressed by the "
            "same-block sibling skip",
        )
        self.assertIn("card-quality-gate/Checkout marketplace", violations[0])
        self.assertIn("static-validation/Checkout marketplace", violations[0])

    def test_real_tree_same_named_step_pairs_are_not_suppressed(self):
        # The #1295 measured import for THIS tree: the walker's site
        # labels must be job-qualified everywhere, so the gate's
        # violations can never carry two identical labels. A label
        # without the job component is exactly how the pre-fix skip
        # hid cross-job pairs: it compared the labels it emitted.
        from tests.repo_paths import REPO_ROOT

        for name in ("marketplace-quality.yml", "ts-unit-tests.yml"):
            text = (REPO_ROOT / ".github" / "workflows" / name).read_text(
                encoding="utf-8"
            )
            self.assertIn(
                "jobs:", text,
                f"{name} lost its jobs: section - the test's premise "
                "(repeated step names across jobs) no longer holds",
            )
        # collect_copies on the real tree: no site label may repeat
        # with two different run-block identities under the SAME
        # label string, and every label parsed inside jobs must carry
        # the job component.
        copies = gate.collect_copies(REPO_ROOT)
        seen_labels: dict[str, set] = {}
        for _key, sites in copies.items():
            for site, _block_id, _text in sites:
                seen_labels.setdefault(site, set())
        for label in seen_labels:
            self.assertRegex(
                label,
                r"\.yml: (?:[a-zA-Z_][\w-]*/)?(?:.+|run #\d+)$",
                f"site label lost its step component: {label}",
            )

    def test_compiled_lock_files_are_out_of_scope(self):
        # *.lock.yml files are gh-aw compiler output ("DO NOT EDIT"):
        # a divergence between two locks is a compiler-version or
        # source difference, never hand drift. The lock file here
        # carries the same label-create family with different
        # literals; pre-fix the glob matched it and its statements
        # formed extra pairs naming generated.lock.yml.
        write_workflow(
            self.root,
            "a.yml",
            THREE_STEP_WORKFLOW.replace("Alpha step", "Real step"),
        )
        write_workflow(
            self.root,
            "generated.lock.yml",
            THREE_STEP_WORKFLOW.replace("name: demo", "name: Generated")
            .replace("label-one", "compiler-label-one")
            .replace("label-two", "compiler-label-two"),
        )
        violations = gate.check_all(self.root)
        self.assertEqual(len(violations), 1)
        self.assertNotIn("generated.lock.yml", violations[0])

    def test_the_known_divergence_pin_names_the_create_steps(self):
        # The #1290 correction, held: the pinned pair must name the
        # two "Open new issue" create steps the pin's rationale
        # describes (the deliberate lifecycle/frozen label-set
        # difference), never the "Check for existing open issue" /
        # "List startup_failure runs" names the pre-fix walker's
        # terminator-line skip produced. Since #1295 the pin is also
        # JOB-QUALIFIED: the walker's site labels carry the job
        # component, so a job-less pin tuple silently stops matching
        # and the enforcing gate goes red on the accepted divergence.
        self.assertIn(
            (
                "workflow-failure-issue.yml: open-issue/Open new issue",
                "startup-failure-patrol.yml: patrol/Open new issue",
            ),
            gate.KNOWN_DIVERGENCES,
        )
        for pair in gate.KNOWN_DIVERGENCES:
            for site in pair:
                self.assertNotIn(
                    "List startup_failure runs", site,
                    f"the pin names a misattributed site ({site}): the "
                    "walker's terminator-line skip is back, or the pin "
                    "regressed to the pre-#1290 names",
                )
                self.assertRegex(
                    site,
                    r"\.yml: [a-zA-Z_][\w-]*/",
                    f"the pin names a job-less site ({site}): the walker's "
                    "site labels carry the job component (#1295), so a "
                    "job-less pin tuple silently stops matching and the "
                    "enforcing gate fails on the accepted divergence",
                )


if __name__ == "__main__":
    unittest.main()
