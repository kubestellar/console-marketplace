#!/usr/bin/env python3
"""Gate: a workflow's ``paths:`` filter must cover every file it depends on.

For every ``.github/workflows/*.yml`` that declares a ``paths:`` filter on
``push`` or ``pull_request``, this script collects the repository files the
workflow depends on and fails if any of them would not re-trigger it:

* the workflow file itself;
* every ``scripts/…`` / ``.github/…`` file the workflow names (``run:``
  lines, ``uses: ./…`` local actions);
* top-level config files it names (``.coveragerc``, ``requirements-dev.txt``,
  ``jscpd-baseline.json``, …);
* one level of transitive dependencies: ``lib_*.sh`` sourced by a referenced
  shell script, local ``scripts/*.py`` modules imported by a referenced
  Python script, ``scripts/*.py`` helpers a referenced shell script shells
  out to, and sibling ``scripts/*.mjs`` modules a referenced ``.mjs``
  imports.

A PR that edits only a delegated helper script must still run the CI that
exercises it (kubestellar/homebrew-tap#539, #566, #790). No third-party YAML
parser is needed: the extraction is line-based and deliberately conservative
(a token only counts when it names a file that exists in the checkout).

The two cross-language edge classes were added in kubestellar/homebrew-tap#830,
after the gate reported "OK" while two real trigger gaps were live on ``main``:
``brew-ci.yml`` ran ``verify_release_artifacts.sh``, whose shell-out
``"$PYTHON" "$REPO_ROOT/scripts/formula_parser.py" --triples`` was invisible
to the gate (so a PR touching only ``formula_parser.py`` skipped Homebrew CI's
artifact verification), and ``validate-formulae.yml`` ran
``jscpd-ratchet.mjs``, whose ``import … from './lib_emit_summary.mjs'`` was
equally invisible. Same regression class as #539/#566/#790, resurfacing
through dependency classes the gate did not model.

This file is the console-marketplace port of that gate (the owner accepted
the class ruling in kubestellar/homebrew-tap#790; the port's first run found
the live instance tracked in this repo's issue #1138: ``ts-unit-tests.yml``
invoking ``./.github/actions/checkout-console-pin`` from filters that omit
it). Two porting extensions over the homebrew-tap original:

* **directory references**: a workflow token that names a directory (a
  local action like ``./.github/actions/checkout-console-pin``, or a
  package dir like ``scripts/validate_marketplace_lib``) counts its whole
  subtree, and ``transitive_deps()`` reads only files, so a directory
  token cannot crash the scan (the original raised IsADirectoryError on
  one).
* **package imports**: ``from validate_marketplace_lib.checks_schema
  import …`` resolves to ``scripts/validate_marketplace_lib/checks_schema.py``
  (the original matched only bare module names, missing dotted imports).

Usage: ``python3 scripts/check_workflow_paths.py [--root DIR]``
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

WORKFLOW_DIR = ".github/workflows"
SCRIPTS_DIR = "scripts"
TRIGGERS = ("push", "pull_request")

PATHS_LINE_RE = re.compile(r"^(\s*)paths:\s*$")
LIST_ITEM_RE = re.compile(r"""^(\s*)-\s*['"]?([^'"#]+?)['"]?\s*(?:#.*)?$""")
KEY_LINE_RE = re.compile(r"^(\s*)([A-Za-z_][\w-]*):")
# Repo-relative paths a workflow may invoke or read.
REPO_PATH_RE = re.compile(r"(?<![\w/.-])(?:\./)?((?:\.github/[\w-]+|scripts)/[\w./-]+)")
# Root-level config files a workflow may read (`.coveragerc`, `foo.json`, …).
ROOT_FILE_RE = re.compile(
    r"(?<![\w/.-])(\.?[\w-]+(?:\.(?:txt|json|in|toml|cfg|ini|yml|yaml)|rc))(?![\w/.-])"
)
COMMENT_RE = re.compile(r"(^|\s)#.*$", re.M)
LIB_SOURCE_RE = re.compile(r"\b(lib_\w+\.sh)\b")
PY_IMPORT_RE = re.compile(r"^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))", re.M)
# A `scripts/…py` token a shell script executes. REPO_PATH_RE cannot be
# reused here: its `(?<![\w/.-])` lookbehind keeps workflow-body prose
# honest, but the live instance of this edge spells the path as
# `"$REPO_ROOT/scripts/formula_parser.py"` (#830), where the `/` before
# `scripts` fails that lookbehind. This pattern only rejects glued tokens
# (`fooscripts/x.py`); comment lines are stripped before the scan and a
# candidate only counts when it exists in the checkout, so prose in a
# stripped comment or a path to a missing file cannot create an edge.
SH_PY_PATH_RE = re.compile(r"(?<![\w-])(?:\./)?(scripts/[\w./-]+\.py)\b")
# `import … from '…'` / `require('…')` specifiers in a scripts/*.mjs file.
# Only relative `.mjs` specifiers are captured; `node:*` builtins and
# package names never end in `.mjs`, so the existence filter in
# transitive_deps() is what rejects the rest.
MJS_SPECIFIER_RE = re.compile(
    r"""(?:\bfrom\s+|\brequire\s*\(\s*)['"]([^'"]+\.mjs)['"]"""
)
# A test runner a workflow's `run:` body invokes whose suite reads repo
# data files the earlier edges cannot see: `pytest tests/` is a command,
# not a file, so no REPO_PATH_RE/ROOT_FILE_RE token names the data roots
# the suite reads at test time (issue #1255: PR #1253 edited only
# `card-presets/` + `registry.json`, both outside python-unit-tests.yml's
# paths filter, and its two broken invariant arms merged un-run). Scoped
# to pytest deliberately: this repo's `node --test` suite reads
# workflow/runbook/script *sources* as drift pins, not the data roots
# the pytest invariants pin, so folding it in would model a dependency
# that does not exist.
TEST_RUNNER_RE = re.compile(r"\b(?:pytest|python\s+-m\s+pytest)\b")
# Module whose constants name the data roots the pytest suite reads
# (tests/repo_paths.py: DASHBOARDS / CARD_PRESETS / PRESETS / THEMES
# globs and REGISTRY_PATH). Resolved by runner_data_roots() below.
PYTEST_ROOTS_MODULE = "tests/repo_paths.py"
# Data roots the pytest suite reads directly (not through
# tests/repo_paths.py): the smoke-sample membership ratchet (#1117),
# the cards-locale title mirror, and the console-pin consistency
# golden. Keyed by runner so the map stays per-invocation explicit;
# values are repo-relative globs in GitHub paths-filter syntax.
RUNNER_READS: dict[str, list[str]] = {
    "pytest": [
        "e2e/console-render-smoke/smoke-sample.json",
        "web/src/locales/en/cards.json",
        ".github/actions/checkout-console-pin/action.yml",
    ],
}


def glob_to_regex(pattern: str) -> re.Pattern[str]:
    """Translate a GitHub path-filter glob into a regex.

    ``**`` matches any characters including ``/``; ``*`` and ``?`` do not
    cross a path separator — the same rules GitHub applies to ``paths:``.
    """
    out = []
    i = 0
    while i < len(pattern):
        c = pattern[i]
        if pattern.startswith("**", i):
            out.append(".*")
            i += 2
            continue
        if c == "*":
            out.append("[^/]*")
        elif c == "?":
            out.append("[^/]")
        else:
            out.append(re.escape(c))
        i += 1
    return re.compile("^" + "".join(out) + "$")


def path_covered(path: str, patterns: list[str]) -> bool:
    """True when ``path`` matches the filter list (honouring ``!`` negations)."""
    covered = False
    for pattern in patterns:
        negate = pattern.startswith("!")
        regex = glob_to_regex(pattern[1:] if negate else pattern)
        if regex.match(path):
            covered = not negate
    return covered


def parse_path_filters(text: str) -> dict[str, list[str]]:
    """Return ``{trigger: [patterns]}`` for each ``paths:`` block under ``on:``.

    The owning trigger is the nearest preceding key with a shallower indent
    than the ``paths:`` line.
    """
    lines = text.splitlines()
    filters: dict[str, list[str]] = {}
    for idx, line in enumerate(lines):
        m = PATHS_LINE_RE.match(line)
        if not m:
            continue
        indent = len(m.group(1))
        trigger = None
        for prev in reversed(lines[:idx]):
            km = KEY_LINE_RE.match(prev)
            if km and len(km.group(1)) < indent:
                trigger = km.group(2)
                break
        if trigger not in TRIGGERS:
            continue
        items: list[str] = []
        for nxt in lines[idx + 1 :]:
            im = LIST_ITEM_RE.match(nxt)
            if not im or len(im.group(1)) < indent:
                break
            items.append(im.group(2).strip())
        filters[trigger] = items
    return filters


def _existing(root: Path, candidates: set[str]) -> set[str]:
    found = set()
    for rel in candidates:
        rel = rel.rstrip("/.")
        target = root / rel
        if target.is_file():
            found.add(rel)
        elif target.is_dir():
            # A local action directory: any file under it should re-trigger.
            found.add(rel + "/")
    return found


def _mjs_import_deps(rel: str, specifiers: set[str]) -> set[str]:
    """Resolve ``.mjs`` import specifiers to repo-relative ``scripts/`` paths.

    ``'./x.mjs'``, ``'../x.mjs'`` and bare ``'x.mjs'`` specifiers resolve
    relative to the importing file's directory; only paths that normalize to
    something under ``scripts/`` are kept (an ``.mjs`` outside ``scripts/``
    cannot be a gate target anyway, and a specifier that escapes the repo
    root normalizes to a ``../`` path that is dropped here). Node builtins
    never match MJS_SPECIFIER_RE (only ``.mjs``-suffixed specifiers are
    collected), and anything that does not exist in the checkout is dropped
    by the caller.
    """
    base = os.path.dirname(rel)
    deps: set[str] = set()
    for spec in specifiers:
        # Pure string arithmetic (normpath), never a real-path resolve: the
        # caller owns the "only counts when it exists" rule.
        resolved = os.path.normpath(os.path.join(base, spec))
        if resolved.startswith(SCRIPTS_DIR + "/"):
            deps.add(resolved)
    return deps


def transitive_deps(root: Path, rel: str) -> set[str]:
    """Direct helpers a referenced script pulls in (one level only)."""
    deps: set[str] = set()
    target = root / rel
    # A directory token (e.g. a local action or a package dir named by a
    # workflow) has no body to scan; only files carry dependency edges.
    if not target.is_file():
        return deps
    body = target.read_text(encoding="utf-8", errors="replace")
    if rel.endswith(".sh"):
        deps.update(f"{SCRIPTS_DIR}/{name}" for name in LIB_SOURCE_RE.findall(body))
        # A shell-out like `"$PYTHON" "$REPO_ROOT/scripts/x.py"` (#830).
        # Comment lines must not count (a `# ... scripts/foo.py` mention in
        # prose is not a shell-out), so strip them the same way the
        # workflow-body scan in referenced_files() does.
        code = COMMENT_RE.sub(r"\1", body)
        deps.update(SH_PY_PATH_RE.findall(code))
    elif rel.endswith(".py"):
        for a, b in PY_IMPORT_RE.findall(body):
            name = a or b
            # `from pkg.mod import x` -> scripts/pkg/mod.py (dots become
            # path separators, the only spelling that can exist on disk);
            # `import mod` -> scripts/mod.py. Stdlib and third-party names
            # drop out via the is_file filter in the return statement.
            deps.add(f"{SCRIPTS_DIR}/{name.replace('.', '/')}.py")
    elif rel.endswith(".mjs"):
        # `import ... from './x.mjs'` / `require('./x.mjs')` (#830): resolve
        # the specifier against the importing file's directory.
        deps |= _mjs_import_deps(rel, set(MJS_SPECIFIER_RE.findall(body)))
    return {d for d in deps if (root / d).is_file() and d != rel}


def _pytest_roots_constants(root: Path) -> list[str]:
    """Repo-relative paths ``tests/repo_paths.py`` names as data roots.

    The pytest suite's test-root constants are the repo's single
    definition of the data trees the suite reads (issue #582): the
    ``DASHBOARDS`` / ``CARD_PRESETS`` / ``PRESETS`` / ``THEMES`` globs
    and ``REGISTRY_PATH``. Rather than re-deriving that list here by
    hand (a second copy that drifts), this reads the same module the
    suite imports and expands its constants: a line shaped like
    ``DASHBOARDS = sorted((REPO_ROOT / "dashboards").glob("*/dashboard.json"))``
    yields the directory root ``dashboards``; ``REGISTRY_PATH =
    REPO_ROOT / "registry.json"`` yields the file ``registry.json``.
    Parsing is deliberately line-based and conservative, mirroring the
    gate's existing no-YAML-parser stance: only a constant assignment
    whose right side names exactly one repo directory or file counts,
    and the existence filter in the caller rejects the rest.
    """
    module = root / PYTEST_ROOTS_MODULE
    if not module.is_file():
        return []
    roots: list[str] = []
    body = module.read_text(encoding="utf-8", errors="replace")
    # `REPO_ROOT / "dashboards"` (a directory constant) and
    # `REPO_ROOT / "registry.json"` (a file constant).
    for m in re.finditer(r'REPO_ROOT / "([\w./-]+)"', body):
        rel = m.group(1)
        if "/" in rel:
            # A nested path (e.g. an e2e fixture): keep it only when it
            # exists as a file, so a moved constant cannot create a
            # permanent red herring.
            if (root / rel).is_file():
                roots.append(rel)
        else:
            roots.append(rel)
    return roots


def runner_data_roots(root: Path, text: str) -> set[str]:
    """Data files a test runner invoked by ``text`` reads at test time.

    Two halves (issue #1255): the repo paths named by the pytest
    suite's own root constants (tests/repo_paths.py), and the explicit
    ``RUNNER_READS`` map for the direct reads that go through no
    shared constant. Both are returned as repo-relative paths; the
    caller's coverage probe treats a directory root as covering its
    subtree only via a ``dir/**``-style filter, so directory roots are
    normalized to the ``dir`` form the probe already handles for local
    actions.
    """
    roots: set[str] = set()
    if TEST_RUNNER_RE.search(text):
        roots.update(_pytest_roots_constants(root))
        roots.update(RUNNER_READS.get("pytest", []))
    return roots


def referenced_files(root: Path, workflow_rel: str, text: str) -> set[str]:
    """Files ``workflow_rel`` depends on, including itself."""
    text = COMMENT_RE.sub(r"\1", text)
    refs = _existing(root, set(REPO_PATH_RE.findall(text)))
    refs |= _existing(root, {t for t in ROOT_FILE_RE.findall(text) if "/" not in t})
    for rel in list(refs):
        if rel.startswith(SCRIPTS_DIR + "/"):
            refs |= transitive_deps(root, rel)
    # A test runner the workflow invokes reads repo data files at test
    # time (issue #1255): those files must re-trigger the workflow too.
    for rel in runner_data_roots(root, text):
        target = root / rel
        if target.is_dir():
            refs.add(rel + "/")
        elif target.is_file():
            refs.add(rel)
    refs.add(workflow_rel)
    return refs


def check_workflow(root: Path, workflow_rel: str) -> list[str]:
    """Return human-readable violations for one workflow (empty = clean)."""
    text = (root / workflow_rel).read_text(encoding="utf-8")
    filters = parse_path_filters(text)
    if not filters:
        return []
    violations = []
    for rel in sorted(referenced_files(root, workflow_rel, text)):
        probe = rel + "action.yml" if rel.endswith("/") else rel
        for trigger, patterns in sorted(filters.items()):
            if not path_covered(probe, patterns):
                violations.append(f"{workflow_rel}: {trigger}.paths does not cover {rel}")
    return violations


def check_all(root: Path) -> list[str]:
    violations: list[str] = []
    wf_dir = root / WORKFLOW_DIR
    for path in sorted(wf_dir.glob("*.yml")) + sorted(wf_dir.glob("*.yaml")):
        violations.extend(check_workflow(root, os.path.relpath(path, root)))
    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", default=".", help="repository root (default: cwd)")
    args = parser.parse_args(argv)
    violations = check_all(Path(args.root).resolve())
    if violations:
        print("workflow path-filter gate: FAIL", file=sys.stderr)
        for line in violations:
            print(f"  {line}", file=sys.stderr)
        print(
            "\nAdd the missing files to the workflow's `paths:` filter(s) so a change "
            "to them re-runs the workflow.",
            file=sys.stderr,
        )
        return 1
    print("workflow path-filter gate: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
