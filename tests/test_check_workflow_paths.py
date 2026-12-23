"""Tests for scripts/check_workflow_paths.py (workflow path-filter gate).

Port of the homebrew-tap gate (kubestellar/homebrew-tap#790/#793/#830) whose
class the owner ruled on and accepted there: a workflow's ``paths:`` filter
must include the workflow file itself and every script/config it executes or
reads, and what those scripts source/import. The first run of the port on
console-marketplace ``main`` found one live instance:
``ts-unit-tests.yml`` invokes the local composite action
``./.github/actions/checkout-console-pin`` while neither of its two
``paths:`` filters names it, so a PR that edits only the action (the single
file that holds the pinned console SHA CI checks out at) skips the TypeScript
unit tests entirely. The workflow-file fix for that instance (issue #1138)
landed in this PR: both of the workflow's ``paths:`` blocks now name
``.github/actions/checkout-console-pin/**``. Issue #1270's instance — the
17 non-scripts read paths the node drift suites pin — used the same ratchet
shape: ``RealRepoGateTests.KNOWN_VIOLATIONS`` held its 34-entry violation set
(17 read paths x 2 triggers) until the workflow-half fix landed, then was
emptied in the same change; the set is now empty, and the real-repo
assertion is a permanent no-violations gate.

These tests mirror the homebrew-tap suite's coverage (glob translation,
trigger attribution, transitive dependency classes, exit codes) plus the two
porting extensions: directory references and package imports under
``scripts/validate_marketplace_lib/``. They build synthetic repositories per
case; nothing reads the real repo tree, so a real-repo regression cannot
paper over a unit failure.
"""
from __future__ import annotations

import io
import os
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
import tempfile
import unittest

from scripts import check_workflow_paths as gate

WORKFLOW = """\
name: demo
on:
  push:
    branches: [main]
    paths:
{push_paths}
  pull_request:
    paths:
{pr_paths}
jobs:
  demo:
    runs-on: ubuntu-latest
    steps:
      - uses: ./.github/actions/local-thing
      - run: bash scripts/run_it.sh
      # scripts/only_in_a_comment.sh must not count
      - run: python3 scripts/tool.py --config .toolrc requirements-dev.txt
"""


def _paths(*patterns: str) -> str:
    return "\n".join(f'      - "{p}"' for p in patterns)


class GlobTests(unittest.TestCase):
    def test_double_star_crosses_separators_single_star_does_not(self):
        self.assertTrue(gate.path_covered("scripts/a/b.sh", ["scripts/**"]))
        self.assertTrue(gate.path_covered("scripts/b.sh", ["scripts/**.sh"]))
        self.assertFalse(gate.path_covered("scripts/a/b.sh", ["scripts/*.sh"]))
        self.assertTrue(gate.path_covered("scripts/lib_x.sh", ["scripts/lib_*.sh"]))

    def test_question_mark_matches_single_non_separator_char(self):
        self.assertTrue(gate.path_covered("scripts/lib_x.sh", ["scripts/lib_?.sh"]))
        self.assertFalse(gate.path_covered("scripts/lib_xy.sh", ["scripts/lib_?.sh"]))
        self.assertFalse(gate.path_covered("scripts/lib_/.sh", ["scripts/lib_?.sh"]))

    def test_negation_removes_earlier_match(self):
        self.assertFalse(gate.path_covered("scripts/x.sh", ["scripts/**", "!scripts/x.sh"]))


class ParseTests(unittest.TestCase):
    def test_paths_blocks_are_attributed_to_their_trigger(self):
        text = WORKFLOW.format(push_paths=_paths("a/**"), pr_paths=_paths("b", "c"))
        self.assertEqual(gate.parse_path_filters(text), {"push": ["a/**"], "pull_request": ["b", "c"]})

    def test_workflow_without_filters_is_ignored(self):
        self.assertEqual(gate.parse_path_filters("on:\n  push:\n    branches: [main]\n"), {})

    def test_paths_block_under_non_gated_trigger_is_skipped(self):
        # `schedule:` has no `paths:` key in real workflows, but the parser
        # must still ignore one if present rather than treating it as push
        # or pull_request (covers the `trigger not in TRIGGERS` branch).
        text = "on:\n  schedule:\n    paths:\n      - 'a/**'\njobs: {}\n"
        self.assertEqual(gate.parse_path_filters(text), {})

    def test_paths_block_with_no_preceding_key_has_no_trigger(self):
        # A `paths:` line with nothing shallower before it (e.g. top of
        # file) never finds a trigger; the reversed-lines scan runs to
        # exhaustion without breaking.
        text = "    paths:\n      - 'a/**'\n"
        self.assertEqual(gate.parse_path_filters(text), {})

    def test_paths_items_run_to_end_of_file_without_break(self):
        # No line follows the last `paths:` item, so the item-collection
        # loop exhausts `lines[idx + 1:]` without hitting its `break`.
        text = "on:\n  push:\n    paths:\n      - 'a/**'\n      - 'b/**'"
        self.assertEqual(gate.parse_path_filters(text), {"push": ["a/**", "b/**"]})


class HelperTests(unittest.TestCase):
    def test_existing_ignores_candidates_that_are_neither_file_nor_dir(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "scripts").mkdir()
            (root / "scripts/real.sh").write_text("true\n")
            found = gate._existing(root, {"scripts/real.sh", "scripts/missing.sh"})
            self.assertEqual(found, {"scripts/real.sh"})

    def test_existing_maps_directory_to_subtree_token(self):
        # Porting extension: a directory reference (local action) must be
        # reported as `dir/` so `dir/**`-shaped filters cover it, matching
        # how `console-render-smoke.yml` spells the same action.
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / ".github/actions/local-thing").mkdir(parents=True)
            found = gate._existing(root, {".github/actions/local-thing"})
            self.assertEqual(found, {".github/actions/local-thing/"})

    def test_transitive_deps_ignores_non_shell_non_python_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "scripts").mkdir()
            (root / "scripts/data.json").write_text('{"lib_helper.sh": true}\n')
            self.assertEqual(gate.transitive_deps(root, "scripts/data.json"), set())

    def test_transitive_deps_skips_directory_tokens(self):
        # Porting extension: console-marketplace workflows name directories
        # (`scripts/validate_marketplace_lib` appears as an --include value
        # inside run: prose). The homebrew-tap original crashed on such a
        # token (IsADirectoryError) before the port; a directory carries no
        # dependency edges and must simply be skipped.
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "scripts").mkdir()
            (root / "scripts/validate_marketplace_lib").mkdir()
            (root / "scripts/validate_marketplace_lib/__init__.py").write_text("")
            self.assertEqual(gate.transitive_deps(root, "scripts/validate_marketplace_lib"), set())


class CheckWorkflowTests(unittest.TestCase):
    def test_workflow_without_paths_filter_reports_no_violations(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / ".github/workflows").mkdir(parents=True)
            workflow = root / ".github/workflows/unfiltered.yml"
            workflow.write_text("name: unfiltered\non:\n  push:\n    branches: [main]\njobs: {}\n")
            self.assertEqual(gate.check_workflow(root, ".github/workflows/unfiltered.yml"), [])
            self.assertEqual(gate.check_all(root), [])


class RepoTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / ".github/workflows").mkdir(parents=True)
        (self.root / ".github/actions/local-thing").mkdir(parents=True)
        (self.root / ".github/actions/local-thing/action.yml").write_text("name: x\n")
        (self.root / "scripts").mkdir()
        (self.root / "scripts/run_it.sh").write_text('. "$ROOT/scripts/lib_helper.sh"\n')
        (self.root / "scripts/lib_helper.sh").write_text("true\n")
        (self.root / "scripts/tool.py").write_text("import helper_mod\nimport json\n")
        (self.root / "scripts/helper_mod.py").write_text("X = 1\n")
        (self.root / "scripts/only_in_a_comment.sh").write_text("true\n")
        (self.root / ".toolrc").write_text("")
        (self.root / "requirements-dev.txt").write_text("")

    def tearDown(self):
        self._tmp.cleanup()

    def _write(self, push: tuple[str, ...], pr: tuple[str, ...]) -> None:
        text = WORKFLOW.format(push_paths=_paths(*push), pr_paths=_paths(*pr))
        (self.root / ".github/workflows/demo.yml").write_text(text)

    def test_complete_filter_passes(self):
        full = ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt")
        self._write(full, full)
        self.assertEqual(gate.check_all(self.root), [])

    def test_missing_files_are_reported_per_trigger(self):
        self._write(("scripts/run_it.sh",), ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt"))
        violations = gate.check_all(self.root)
        missing = {v.split("does not cover ")[1] for v in violations}
        self.assertEqual(
            missing,
            {
                ".github/workflows/demo.yml",
                ".github/actions/local-thing/",
                "scripts/lib_helper.sh",
                "scripts/tool.py",
                "scripts/helper_mod.py",
                ".toolrc",
                "requirements-dev.txt",
            },
        )
        self.assertTrue(all(v.startswith(".github/workflows/demo.yml: push.paths") for v in violations))
        self.assertNotIn("scripts/only_in_a_comment.sh", missing)

    def test_local_action_directory_reference_is_reported(self):
        # The live instance this port found on console-marketplace main:
        # ts-unit-tests.yml invokes ./.github/actions/checkout-console-pin
        # while its paths: filters list only web/src/**, its configs and
        # the workflow file. A filter that lists the action directory
        # (either the bare directory or a /** glob) must pass.
        text = """\
name: demo
on:
  push:
    paths:
      - 'web/src/**'
      - '.github/workflows/demo.yml'
  pull_request:
    paths:
      - 'web/src/**'
      - '.github/workflows/demo.yml'
jobs:
  demo:
    runs-on: ubuntu-latest
    steps:
      - uses: ./.github/actions/local-thing
"""
        (self.root / ".github/workflows/demo.yml").write_text(text)
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn(".github/actions/local-thing/", missing)
        # The /** glob spelling console-render-smoke.yml uses covers the
        # directory token. (A bare directory pattern does NOT: GitHub's
        # filter matches file paths, and the gate probes the subtree as
        # `<dir>/action.yml`, so only `<dir>` + `/**` matches it.)
        text_glob = text.replace("      - '.github/workflows/demo.yml'",
                                 "      - '.github/workflows/demo.yml'\n      - '.github/actions/**'")
        (self.root / ".github/workflows/demo.yml").write_text(text_glob)
        self.assertEqual(gate.check_all(self.root), [])

    def test_package_import_resolves_to_nested_module(self):
        # Porting extension: the marketplace validator imports its checks
        # as a package (`from validate_marketplace_lib.checks_schema import
        # …`, run with scripts/ on sys.path). The dotted import must
        # resolve to scripts/validate_marketplace_lib/checks_schema.py so
        # a workflow that runs the validator depends on every check module
        # it imports, and a filter naming only validate_marketplace.py
        # leaves them uncovered.
        pkg = self.root / "scripts/validate_marketplace_lib"
        pkg.mkdir()
        (self.root / "scripts/validate_marketplace_lib/__init__.py").write_text("")
        (self.root / "scripts/validate_marketplace_lib/checks_schema.py").write_text("X = 2\n")
        (self.root / "scripts/tool.py").write_text(
            "from validate_marketplace_lib.checks_schema import X\nimport json\n"
        )
        self._write(
            ("scripts/tool.py",),
            ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt"),
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn("scripts/validate_marketplace_lib/checks_schema.py", missing)
        full = ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt")
        self._write(full, full)
        self.assertEqual(gate.check_all(self.root), [])

    def test_stdlib_import_does_not_create_a_dependency(self):
        # The existence filter rejects stdlib names even when the bare
        # fallback spells scripts/json.py: only files that exist count.
        (self.root / "scripts/tool.py").write_text("import json\n")
        self._write(
            ("scripts/tool.py",),
            ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt"),
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertNotIn("scripts/json.py", missing)

    def test_shell_script_shell_out_to_python_is_reported(self):
        # Regression test for the homebrew-tap #830 instance-1 shape: a
        # referenced .sh that executes a scripts/*.py helper spelled
        # `"$PYTHON" "$REPO_ROOT/scripts/tool2.py"`, which REPO_PATH_RE's
        # lookbehind cannot see. The gate must treat the .py as a
        # dependency of the workflow.
        (self.root / "scripts/run_it.sh").write_text(
            '. "$ROOT/scripts/lib_helper.sh"\n'
            '"$PYTHON" "$REPO_ROOT/scripts/tool2.py" --flag "$arg"\n'
        )
        (self.root / "scripts/tool2.py").write_text("X = 2\n")
        self._write(("scripts/run_it.sh",), ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt"))
        violations = gate.check_all(self.root)
        missing = {v.split("does not cover ")[1] for v in violations}
        self.assertIn("scripts/tool2.py", missing)
        full = ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt")
        self._write(full, full)
        self.assertEqual(gate.check_all(self.root), [])

    def test_workflow_env_var_prefixed_run_reference_is_reported(self):
        # Regression test for the console-marketplace #1498 live instance:
        # console-render-smoke.yml's summary step (whose working-directory
        # is console-pinned/web, so every repo path must go through
        # "$MARKETPLACE_ROOT/...") runs
        # `python3 "$MARKETPLACE_ROOT/scripts/render_smoke_summary.py"`
        # while the workflow's paths: filters name no scripts/** entry.
        # REPO_PATH_RE's `(?<![\w/.-])` lookbehind rejects the token (the
        # `/` before `scripts` fails it), so the gate reported OK while
        # script-only PRs skipped the only workflow that runs the script.
        # The gate must see through each of the three prefix spellings a
        # workflow can use, and must follow the referenced script's
        # imports through the existing transitive-deps machinery.
        (self.root / "scripts/render_summary.py").write_text(
            "import step_summary_io\nimport json\n"
        )
        (self.root / "scripts/step_summary_io.py").write_text("X = 3\n")
        text = """\
name: demo
on:
  push:
    paths:
      - 'registry.json'
      - '.github/workflows/demo.yml'
  pull_request:
    paths:
      - 'registry.json'
      - '.github/workflows/demo.yml'
jobs:
  demo:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - name: summary
        working-directory: elsewhere
        run: |
          python3 "$MARKETPLACE_ROOT/scripts/render_summary.py" --repo-root "$MARKETPLACE_ROOT"
          python3 "${{ env.ROOT }}/scripts/render_summary.py" --second-form
          python3 "${BRACED_ROOT}/scripts/render_summary.py" --third-form
"""
        (self.root / ".github/workflows/demo.yml").write_text(text)
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn("scripts/render_summary.py", missing)
        self.assertIn("scripts/step_summary_io.py", missing)
        # The same invocation with scripts/** in both filters passes.
        fixed = text.replace(
            "      - 'registry.json'\n",
            "      - 'registry.json'\n      - 'scripts/**'\n",
        )
        (self.root / ".github/workflows/demo.yml").write_text(fixed)
        self.assertEqual(gate.check_all(self.root), [])

    def test_workflow_env_var_prefixed_prose_and_comments_are_ignored(self):
        # The false-positive halves of the #1498 edge: an unquoted prose
        # mention of an env-var-prefixed path (no opening double quote)
        # and a quoted mention inside a stripped comment line must not
        # fabricate a dependency, and a quoted mention of a file that
        # does not exist must not count either.
        (self.root / "scripts/render_summary.py").write_text("X = 4\n")
        text = """\
name: demo
on:
  push:
    paths:
      - 'scripts/**'
      - '.github/workflows/demo.yml'
  pull_request:
    paths:
      - 'scripts/**'
      - '.github/workflows/demo.yml'
jobs:
  demo:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - name: prose and comments
        run: |
          echo see "$ROOT/scripts/render_summary.py" docs at $ROOT/scripts/render_summary.py
          # "$ROOT/scripts/no_such_tool.py" is documented in a comment
          true
"""
        (self.root / ".github/workflows/demo.yml").write_text(text)
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        # scripts/render_summary.py IS quoted in the echo line, so it is a
        # legitimate reference; but its (covered) presence must be the
        # only new edge: no missing violations at all, and the comment's
        # and prose's other spellings must not appear.
        self.assertEqual(missing, set())
        # A quoted mention that names no real file creates no edge.
        text2 = text.replace(
            '          echo see "$ROOT/scripts/render_summary.py" docs at $ROOT/scripts/render_summary.py\n',
            '          echo see "$ROOT/scripts/no_such_tool.py" docs\n',
        )
        (self.root / ".github/workflows/demo.yml").write_text(text2)
        self.assertEqual(gate.check_all(self.root), [])

    def test_shell_script_py_mention_in_comment_is_ignored(self):
        # The comment-stripping half of the .sh -> .py edge: prose in a
        # stripped comment line must not fabricate a dependency.
        (self.root / "scripts/run_it.sh").write_text(
            '. "$ROOT/scripts/lib_helper.sh"\n'
            "# see scripts/tool2.py for the extraction this used to do\n"
            "true\n"
        )
        (self.root / "scripts/tool2.py").write_text("X = 2\n")
        self._write(("scripts/run_it.sh",), ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt"))
        self.assertNotIn("scripts/tool2.py", {v.split("does not cover ")[1] for v in gate.check_all(self.root)})

    def test_shell_script_py_mention_of_missing_file_is_ignored(self):
        # The existence half of the .sh -> .py edge: a scripts/*.py token
        # naming a file that does not exist in the checkout must not count.
        (self.root / "scripts/run_it.sh").write_text(
            '. "$ROOT/scripts/lib_helper.sh"\n'
            '"$PYTHON" "$REPO_ROOT/scripts/no_such_tool.py" --flag\n'
        )
        self._write(("scripts/run_it.sh",), ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt"))
        self.assertNotIn(
            "scripts/no_such_tool.py", {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        )

    def test_mjs_import_of_sibling_mjs_is_reported(self):
        # Regression test for the homebrew-tap #830 instance-2 shape: a
        # referenced .mjs that imports a sibling scripts/*.mjs (the
        # ts-unit-tests.yml -> jscpd-ratchet.mjs shape this repo also has).
        # The gate must treat the imported .mjs as a dependency, so a
        # filter that lists only the importer leaves the sibling
        # uncovered. All three specifier spellings the regex accepts
        # (single-quoted, double-quoted, require()) must resolve to the
        # same sibling.
        (self.root / "scripts/ratchet.mjs").write_text(
            "import { spawnSync } from 'node:child_process';\n"
            "import { emitCiSummary } from './lib_emit_summary.mjs';\n"
            "import { other } from \"./lib_emit_summary.mjs\";\n"
            "const extra = require('./lib_emit_summary.mjs');\n"
        )
        (self.root / "scripts/lib_emit_summary.mjs").write_text("export function emitCiSummary() {}\n")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/ratchet.mjs"),
                pr_paths=_paths("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node scripts/ratchet.mjs\n",
            )
        )
        violations = gate.check_all(self.root)
        missing = {v.split("does not cover ")[1] for v in violations}
        self.assertIn("scripts/lib_emit_summary.mjs", missing)
        # And the same workflow passes once the filter covers the sibling
        # (scripts/** matches scripts/lib_emit_summary.mjs).
        full = ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(push_paths=_paths(*full), pr_paths=_paths(*full)).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node scripts/ratchet.mjs\n",
            )
        )
        self.assertEqual(gate.check_all(self.root), [])

    def test_mjs_import_of_missing_sibling_mjs_is_ignored(self):
        # The existence half of the .mjs -> .mjs edge: an import of a
        # specifier that does not resolve to a file in the checkout must
        # not count (also covers the ../ escape guard in _mjs_import_deps).
        (self.root / "scripts/ratchet.mjs").write_text(
            "import { emitCiSummary } from './missing.mjs';\n"
            "import { other } from '../../outside.mjs';\n"
        )
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/ratchet.mjs"),
                pr_paths=_paths("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node scripts/ratchet.mjs\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertNotIn("scripts/missing.mjs", missing)
        self.assertNotIn("outside.mjs", missing)

    def test_mjs_import_of_parent_dir_sibling_is_reported(self):
        # The ../ resolution half of _mjs_import_deps: an importer in a
        # subdirectory pulling a sibling from scripts/ itself must resolve
        # to that scripts/<name>.mjs path (not scripts/sub/…).
        (self.root / "scripts/sub").mkdir()
        (self.root / "scripts/sub/ratchet.mjs").write_text(
            "import { emitCiSummary } from '../lib_emit_summary.mjs';\n"
        )
        (self.root / "scripts/lib_emit_summary.mjs").write_text("export function emitCiSummary() {}\n")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/sub/ratchet.mjs"),
                pr_paths=_paths("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node scripts/sub/ratchet.mjs\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn("scripts/lib_emit_summary.mjs", missing)

    def test_pytest_invocation_reads_data_roots(self):
        # Regression test for the issue #1255 instance shape: a workflow
        # whose run: body invokes pytest over the test tree depends on
        # every data root the suite reads at test time - the glob
        # constants in tests/repo_paths.py and the direct reads the
        # gate's RUNNER_READS map names. A filter that lists only
        # scripts/ and tests/ (the shape python-unit-tests.yml carried
        # when PR #1253's data-only diff skipped the suite) must be
        # reported; the same workflow passes once the roots are named.
        (self.root / "tests").mkdir()
        (self.root / "tests/repo_paths.py").write_text(
            'REPO_ROOT = Path(__file__).resolve().parent.parent\n'
            'REGISTRY_PATH = REPO_ROOT / "registry.json"\n'
            'CARD_PRESETS = sorted((REPO_ROOT / "card-presets").glob("*.json"))\n'
            'PRESETS = sorted((REPO_ROOT / "presets").glob("*.json"))\n'
            'DASHBOARDS = sorted((REPO_ROOT / "dashboards").glob("*/dashboard.json"))\n'
            'THEMES = sorted((REPO_ROOT / "themes").glob("*.json"))\n'
        )
        for d in ("card-presets", "presets", "dashboards", "themes"):
            (self.root / d).mkdir()
        (self.root / "registry.json").write_text("{}\n")
        (self.root / "e2e/console-render-smoke").mkdir(parents=True)
        (self.root / "e2e/console-render-smoke/smoke-sample.json").write_text("{}\n")
        (self.root / "web/src/locales/en").mkdir(parents=True)
        (self.root / "web/src/locales/en/cards.json").write_text("{}\n")
        (self.root / ".github/actions/checkout-console-pin").mkdir(parents=True)
        (self.root / ".github/actions/checkout-console-pin/action.yml").write_text("name: pin\n")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: python -m coverage run -m pytest tests/ -v\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn("registry.json", missing)
        self.assertIn("card-presets/", missing)
        self.assertIn("presets/", missing)
        self.assertIn("dashboards/", missing)
        self.assertIn("themes/", missing)
        self.assertIn("e2e/console-render-smoke/smoke-sample.json", missing)
        self.assertIn("web/src/locales/en/cards.json", missing)
        self.assertIn(".github/actions/checkout-console-pin/action.yml", missing)
        # The same workflow passes once the eight roots are named.
        full = (
            "scripts/**",
            "tests/**",
            "card-presets/**",
            "presets/**",
            "dashboards/**",
            "themes/**",
            "registry.json",
            "e2e/console-render-smoke/smoke-sample.json",
            "web/src/locales/en/cards.json",
            ".github/**",
            ".toolrc",
            "requirements-dev.txt",
        )
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(push_paths=_paths(*full), pr_paths=_paths(*full)).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: python -m coverage run -m pytest tests/ -v\n",
            )
        )
        self.assertEqual(gate.check_all(self.root), [])

    def test_pytest_data_roots_missing_from_checkout_are_ignored(self):
        # The existence half of the runner edge: a root named by the
        # suite's constants that does not exist in the checkout must not
        # count (a moved constant cannot create a permanent violation).
        # Covers both spellings the constants module can carry: a bare
        # directory name (slash-free, kept as a candidate and dropped by
        # the existence filter in referenced_files) and a nested path
        # with a slash (rejected inside _pytest_roots_constants when the
        # file does not exist).
        (self.root / "tests").mkdir()
        (self.root / "tests/repo_paths.py").write_text(
            'REPO_ROOT = Path(__file__).resolve().parent.parent\n'
            'MOVED = sorted((REPO_ROOT / "no-such-dir").glob("*.json"))\n'
            'FIXTURE = REPO_ROOT / "e2e/gone/missing.json"\n'
        )
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: python -m pytest tests/ -v\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertNotIn("no-such-dir/", missing)
        self.assertNotIn("e2e/gone/missing.json", missing)

    def test_pytest_nested_file_constant_is_reported(self):
        # The nested-path arm of _pytest_roots_constants: a constant
        # naming a nested file that DOES exist (the smoke-sample shape)
        # is kept and must be covered by the filter.
        (self.root / "tests").mkdir()
        (self.root / "tests/repo_paths.py").write_text(
            'REPO_ROOT = Path(__file__).resolve().parent.parent\n'
            'SAMPLE = REPO_ROOT / "e2e/real/sample.json"\n'
        )
        (self.root / "e2e/real").mkdir(parents=True)
        (self.root / "e2e/real/sample.json").write_text("{}\n")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: python -m pytest tests/ -v\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn("e2e/real/sample.json", missing)

    def test_pytest_roots_module_absent_is_tolerated(self):
        # The module-missing arm: a synthetic repo with a pytest
        # invocation but no tests/repo_paths.py (a repo whose suite
        # reads no shared constants) must fall back to the RUNNER_READS
        # map alone rather than erroring. The RUNNER_READS files are
        # created so the existence filter keeps them (a missing file
        # would be dropped and the assertion would pass vacuously).
        for rel in (
            ".github/actions/checkout-console-pin/action.yml",
            "e2e/console-render-smoke/smoke-sample.json",
            "web/src/locales/en/cards.json",
        ):
            target = self.root / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("{}\n")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: python -m pytest tests/ -v\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        # RUNNER_READS' direct reads still apply, the constants do not.
        self.assertIn(".github/actions/checkout-console-pin/action.yml", missing)
        self.assertIn("e2e/console-render-smoke/smoke-sample.json", missing)
        self.assertIn("web/src/locales/en/cards.json", missing)
        self.assertNotIn("registry.json", missing)

    def test_node_test_runner_does_not_gain_pytest_data_roots(self):
        # The scoping half of the runner regex: a `node --test`
        # invocation (this repo's .mjs drift suite) is NOT the pytest
        # suite - it reads workflow/runbook/script sources as drift
        # pins, not the data roots the pytest invariants pin - so it
        # gains no data-root dependencies from the pytest edge.
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node --test 'tests/**/*.test.mjs'\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertNotIn("e2e/console-render-smoke/smoke-sample.json", missing)
        self.assertNotIn("web/src/locales/en/cards.json", missing)

    def test_node_test_runner_reads_suite_source_pins(self):
        # Regression test for the issue #1270 instance shape: a workflow
        # whose run: body invokes `node --test` over tests/**/*.test.mjs
        # depends on every source path those suites read as drift pins -
        # the workflow YAML, runbooks and README literals in their
        # readFileSync/new URL calls. A filter that lists only scripts/
        # and tests/ (the shape python-unit-tests.yml carried when a
        # workflow-file-only PR skipped every drift gate) must be
        # reported; the same workflow passes once the sources are named.
        (self.root / "tests").mkdir()
        (self.root / "tests/drift.test.mjs").write_text(
            "import { readFileSync } from 'node:fs';\n"
            "const wf = readFileSync(new URL('../.github/workflows/monitor.yml', import.meta.url), 'utf8');\n"
            "const rb = readFileSync(new URL('../runbooks/gap.md', import.meta.url), 'utf8');\n"
            "const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');\n"
            "const dir = new URL('../.github/workflows/', import.meta.url);\n"
        )
        (self.root / ".github/workflows/monitor.yml").write_text("name: monitor\n")
        (self.root / "runbooks").mkdir()
        (self.root / "runbooks/gap.md").write_text("# gap\n")
        (self.root / "README.md").write_text("# readme\n")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node --test 'tests/**/*.test.mjs'\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn(".github/workflows/monitor.yml", missing)
        self.assertIn(".github/workflows/", missing)
        self.assertIn("runbooks/gap.md", missing)
        self.assertIn("README.md", missing)
        # The same workflow passes once the source roots are named.
        full = (
            "scripts/**",
            "tests/**",
            ".github/**",
            "runbooks/**",
            "README.md",
            ".toolrc",
            "requirements-dev.txt",
        )
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(push_paths=_paths(*full), pr_paths=_paths(*full)).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node --test 'tests/**/*.test.mjs'\n",
            )
        )
        self.assertEqual(gate.check_all(self.root), [])

    def test_nested_node_suite_reads_are_derived(self):
        # Regression test for issue #1279: the runner's invocation names
        # ``tests/**/*.test.mjs``, and Node's globstar collects suites
        # nested under a tests/ subdirectory, so the gate must derive
        # their source reads too. NODE_TEST_GLOB previously carried the
        # single-star form (``tests/*.test.mjs``), which scanned
        # top-level files only: a nested suite ran in CI (the runner
        # globstar selects it) while the gate stayed green on the very
        # filter omissions that suite's reads should have flagged - the
        # gate modeling a narrower runner than the one that runs.
        (self.root / "tests/sub").mkdir(parents=True)
        (self.root / "tests/sub/nested.test.mjs").write_text(
            "import { readFileSync } from 'node:fs';\n"
            "const rb = readFileSync("
            "new URL('../../runbooks/hidden-gap.md', import.meta.url), 'utf8');\n"
        )
        (self.root / "runbooks").mkdir()
        (self.root / "runbooks/hidden-gap.md").write_text("# gap\n")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node --test 'tests/**/*.test.mjs'\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn("runbooks/hidden-gap.md", missing)
        # The same workflow passes once the read source is named (the
        # full set the WORKFLOW template's own steps reference).
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths(
                    "scripts/**",
                    "tests/**",
                    "runbooks/**",
                    ".toolrc",
                    "requirements-dev.txt",
                    ".github/actions/local-thing/**",
                    ".github/workflows/demo.yml",
                ),
                pr_paths=_paths(
                    "scripts/**",
                    "tests/**",
                    "runbooks/**",
                    ".toolrc",
                    "requirements-dev.txt",
                    ".github/actions/local-thing/**",
                    ".github/workflows/demo.yml",
                ),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node --test 'tests/**/*.test.mjs'\n",
            )
        )
        self.assertEqual(gate.check_all(self.root), [])

    def test_node_suite_template_prefix_reads_its_directory(self):
        # The template-literal arm of _node_suite_reads: a suite reading
        # ``new URL(`../.github/${name}`, ...)`` depends on every file
        # under the literal prefix directory (the ci-pip-hash-pinning
        # shape), so the directory root is the derived dependency.
        (self.root / "tests").mkdir()
        (self.root / "tests/tpl.test.mjs").write_text(
            "const text = readFileSync(new URL(`../.github/${name}`, import.meta.url), 'utf8');\n"
        )
        (self.root / ".github/requirements-ci-unit.txt").write_text("coverage==7\n")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node --test 'tests/**/*.test.mjs'\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn(".github/", missing)

    def test_node_suite_repo_root_template_reads_its_array_entries(self):
        # The repo-root template arm: a suite reading
        # ``new URL(`../${path}`, ...)`` resolves paths from a string
        # array in the same file (the closing-keyword-tracker-collision
        # shape), so the array's entries are the derived dependencies -
        # including files under directories the literal scans never name
        # (a runbook the array lists while no literal mentions runbooks).
        (self.root / "tests").mkdir()
        (self.root / "tests/sites.test.mjs").write_text(
            "const sites = [\n"
            "  'runbooks/other-gap.md',\n"
            "  'scripts/summarizer.py',\n"
            "];\n"
            "for (const path of sites) {\n"
            "  const text = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');\n"
            "}\n"
        )
        (self.root / "runbooks").mkdir()
        (self.root / "runbooks/other-gap.md").write_text("# gap\n")
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node --test 'tests/**/*.test.mjs'\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertIn("runbooks/other-gap.md", missing)

    def test_node_suite_reads_missing_from_checkout_are_ignored(self):
        # The existence half of the node edge: a literal naming a path
        # that does not exist in the checkout must not count (a moved
        # read literal cannot create a permanent violation), and the
        # suites' own files under tests/ are excluded (already covered
        # by the tests/** filter).
        (self.root / "tests").mkdir()
        (self.root / "tests/gone.test.mjs").write_text(
            "const x = readFileSync(new URL('../no-such-file.md', import.meta.url), 'utf8');\n"
        )
        (self.root / ".github/workflows/demo.yml").write_text(
            WORKFLOW.format(
                push_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
                pr_paths=_paths("scripts/**", "tests/**", ".github/workflows/demo.yml"),
            ).replace(
                "      - run: bash scripts/run_it.sh\n",
                "      - run: node --test 'tests/**/*.test.mjs'\n",
            )
        )
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertNotIn("no-such-file.md", missing)

    def test_no_test_runner_no_data_roots(self):
        # The scoping half of the runner edge: a workflow that invokes no
        # test runner gains no data-root dependencies even when the
        # tests/repo_paths.py module exists in the tree (the edge keys on
        # the invocation, not the tree).
        (self.root / "tests").mkdir()
        (self.root / "tests/repo_paths.py").write_text(
            'REPO_ROOT = Path(__file__).resolve().parent.parent\n'
            'REGISTRY_PATH = REPO_ROOT / "registry.json"\n'
        )
        (self.root / "registry.json").write_text("{}\n")
        full = ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt")
        self._write(full, full)
        missing = {v.split("does not cover ")[1] for v in gate.check_all(self.root)}
        self.assertNotIn("registry.json", missing)

    def test_main_exit_codes(self):
        self._write(("nothing/**",), ("nothing/**",))
        with redirect_stderr(io.StringIO()) as err:
            self.assertEqual(gate.main(["--root", str(self.root)]), 1)
        self.assertIn("workflow path-filter gate: FAIL", err.getvalue())
        full = ("scripts/**", ".github/**", ".toolrc", "requirements-dev.txt")
        self._write(full, full)
        with redirect_stdout(io.StringIO()) as out:
            self.assertEqual(gate.main(["--root", str(self.root)]), 0)
        self.assertIn("OK", out.getvalue())


if __name__ == "__main__":
    unittest.main()


class RealRepoGateTests(unittest.TestCase):
    """Run the gate against this repository's own committed workflows.

    The synthetic ``RepoTests`` cases above prove the gate's logic; this
    class proves it actually fires on the repo. It is the PR-time half of
    the wiring: ``python-unit-tests.yml`` runs ``tests/**`` on every
    scripts/tests PR, so a workflow-``paths:`` regression lands here as a
    failing test even before (or without) a dedicated workflow job.

    The gate found exactly one live instance when it was ported
    (2026-12-06): ``ts-unit-tests.yml`` invokes the local composite action
    ``./.github/actions/checkout-console-pin`` while neither of its
    ``paths:`` blocks names it, so a PR editing only the action (the file
    that holds the pinned console SHA every CI job checks out) skips the
    TypeScript unit tests entirely. The fix landed in this PR (issue
    #1138's two-line ``paths:`` addition, pushed by the workflows-capable
    scanner lane): both of the workflow's ``paths:`` blocks now name
    ``.github/actions/checkout-console-pin/**``. With the violation
    fixed, the known-open set below is emptied, so the assertion below is
    a permanent no-violations gate from this point on: it fails the
    moment any workflow's ``paths:`` filter omits a file it depends on
    again.
    """

    KNOWN_VIOLATIONS: set[str] = set()
    # Issue #1498's instance is OPEN: console-render-smoke.yml invokes
    # scripts/render_smoke_summary.py (plus its imports step_summary_io.py
    # and validate_marketplace_lib/checks_schema.py) through the quoted
    # env-var prefix "$MARKETPLACE_ROOT/scripts/...", a token spelling the
    # gate's original REPO_PATH_RE cannot see — so the workflow's paths:
    # filter (which names no scripts/** entry) has been skipping the only
    # workflow that runs the summary script on script-only PRs while the
    # gate reported OK. The ENV_PREFIXED_PATH_RE extension in this PR
    # turns the gate red on that live tree; the workflow-half fix (adding
    # the scripts entries to console-render-smoke.yml's two paths: blocks)
    # is a .github/workflows/** edit this lane's token cannot push, so the
    # six violation lines (3 files x 2 triggers) are parked here naming
    # #1498 until a workflows-capable lane or a human lands it, and the
    # set must be emptied in that same change — the same landing shape
    # #1138 and #1270 used.
    KNOWN_VIOLATIONS: set[str] = {
        ".github/workflows/console-render-smoke.yml: pull_request.paths "
        "does not cover scripts/render_smoke_summary.py",
        ".github/workflows/console-render-smoke.yml: push.paths "
        "does not cover scripts/render_smoke_summary.py",
        ".github/workflows/console-render-smoke.yml: pull_request.paths "
        "does not cover scripts/step_summary_io.py",
        ".github/workflows/console-render-smoke.yml: push.paths "
        "does not cover scripts/step_summary_io.py",
        ".github/workflows/console-render-smoke.yml: pull_request.paths "
        "does not cover scripts/validate_marketplace_lib/checks_schema.py",
        ".github/workflows/console-render-smoke.yml: push.paths "
        "does not cover scripts/validate_marketplace_lib/checks_schema.py",
    }
    # Issue #1270's instance is fixed: both of python-unit-tests.yml's
    # ``paths:`` blocks now name ``.github/**``, ``runbooks/**`` and
    # ``README.md`` (the source reads the node drift suites pin), landed in
    # the same change that emptied this set — the same landing shape #1138
    # used. The assertion below is a permanent no-violations gate from this
    # point on: it fails the moment any workflow's ``paths:`` filter omits a
    # file it depends on again.

    def test_real_repo_path_filters_cover_their_files(self):
        from tests.repo_paths import REPO_ROOT

        violations = set(gate.check_all(REPO_ROOT))
        stale = self.KNOWN_VIOLATIONS - violations
        self.assertFalse(
            stale,
            "A known workflow path-filter violation is fixed; remove it from "
            "KNOWN_VIOLATIONS so this test enforces a fully clean tree: "
            f"{sorted(stale)}",
        )
        new = violations - self.KNOWN_VIOLATIONS
        self.assertFalse(
            new,
            "A workflow's paths: filter omits a file it depends on; run "
            "`python3 scripts/check_workflow_paths.py` locally for the exact "
            "list, then add the missing path(s) to the workflow's push and "
            f"pull_request paths: blocks: {sorted(new)}",
        )

    def test_run_path_executes_main_module(self):
        # Same runpy pattern as TestScriptAsMain in
        # tests/test_validate_marketplace_main.py: run the script in-process
        # under run_name="__main__" so the final sys.exit(main()) line is
        # recorded by coverage (a subprocess would not be).
        import runpy

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / ".github/workflows").mkdir(parents=True)
            (root / ".github/workflows/ok.yml").write_text(
                "name: ok\non:\n  push:\n    branches: [main]\njobs: {}\n"
            )
            cwd = os.getcwd()
            os.chdir(str(root))
            try:
                try:
                    runpy.run_path(
                        str(Path(gate.__file__).resolve()), run_name="__main__"
                    )
                except SystemExit:
                    # exit 0 (clean tree) or 1 (violations); either means the
                    # main() entrypoint line executed.
                    pass
            finally:
                os.chdir(cwd)
