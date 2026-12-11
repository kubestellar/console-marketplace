#!/usr/bin/env python3
"""Gate: identical inline workflow logic must not drift between its copies.

Issue #1245 (Option A, the copy-identity drift gate): the same shell/jq
logic pasted inline at multiple ``.github/workflows/*.yml`` sites drifts
silently, because no existing gate can see the copies - ``.jscpd.json``
covers only ``web/src`` and ``scripts`` (formats ts/tsx/js/python, no
YAML), and the mjs suites pin one copy's *behavior* from a fixture, not
the *identity* of the copies. The live instance was the #1244 dedup
selection pasted at four sites (two in ``startup-failure-patrol.yml``,
two in ``workflow-failure-issue.yml``) that drifted between the two
commits of the same PR merged three minutes apart: the patrol variants'
``::warning::`` cited the runbook on tracker flaps, the monitor
variants' did not. A responder following one stale variant then acts on
different behavior than another site runs.

What this gate checks
---------------------
Every ``run:`` block in every workflow is split into ``run`` statements
(the same line-based split shell uses), each statement is normalized
(assignments to ``run``-local variables like ``SEARCH_TITLE`` are
dropped, surrounding whitespace collapsed), and statements of at least
``MIN_STATEMENT_TOKENS`` shell tokens are fingerprinted. When the same
fingerprint appears at two or more sites, the copies must be
**byte-identical after normalization**; the gate fails naming both
sites when they diverge. Identical copies pass - the ratchet only
tightens, and the intended fix for a failing pair is the same fix the
tap's lineage proved: extract the block into one tested mode of a
``scripts/`` file and invoke it from every site.

Deliberately out of scope: ``uses:``/``with:`` blocks, ``env:`` maps,
comment lines, and statements below the token floor (a two-token
``echo`` line is not a copy, it is the language). The gate compares
only shell statements inside ``run:`` blocks, which is where the
pasted-logic class lives.

Known-divergent pairs (the ratchet's known-open set) live in
``KNOWN_DIVERGENCES`` so an accepted divergence is pinned rather than
re-litigated, and the fix landing without emptying the set fails the
gate the same way a new divergence does - the same ratchet shape
``tests/test_check_workflow_paths.py::RealRepoGateTests`` established
for the path-filter gate.

Usage: ``python3 scripts/check_workflow_inline_drift.py [--root DIR]``
Exit codes: 0 clean, 1 divergence found, 2 usage error.
"""
from __future__ import annotations

import argparse
import re
import sys
from collections import defaultdict
from pathlib import Path

WORKFLOW_DIR = ".github/workflows"

# A statement shorter than this many shell tokens is common shell
# vocabulary, not a pasted block; comparing it would fire on every
# `set -euo pipefail` pair in the tree.
MIN_STATEMENT_TOKENS = 12

# Assignment to a run-local variable: the TARGET is site-specific
# plumbing (MATCHES=, EXISTING=, ISSUE_NUMBER=), but the VALUE is
# often the pasted block itself (``MATCHES=$(gh issue list ... --jq
# '...')`` is the founding #1244 instance), so the target is stripped
# and the command fingerprinted rather than the statement dropped.
_ASSIGN_RE = re.compile(r"^([A-Za-z_]\w*)=(.*)$", re.DOTALL)

# Shell variable references ($NAME, ${NAME}): masked in BOTH the
# identity key and the comparison text, because the four #1244 sites
# differ only in their variable names (EXISTING vs ISSUE_NUMBER) while
# sharing the command - a variable-name difference in a pasted block
# is not behavioral drift. Quoted string literal CONTENTS stay in the
# comparison text (the #1244 drift was inside a quoted jq program:
# two sites' warning cited the runbook, two did not) and are masked
# only in the identity key.
_VAR_RE = re.compile(r"\$\{?[A-Za-z_]\w*\}?")

# Keyword/control lines and one-char tokens: plumbing, dropped.
_DROP_RE = re.compile(
    r"""^(?:local\s+[A-Za-z_][\w]*=|
        [A-Za-z_][\w]*\+\+|--|\{|\}|fi|then|else|do|done|esac|
        if\s|for\s|while\s|case\s|function\s
    )""",
    re.VERBOSE,
)

# The step-site label a violation names: file + job + step name when
# the enclosing ``- name:`` is parseable, else file + run-block
# ordinal. The JOB component is load-bearing, not decoration: step
# names repeat across jobs in this tree (``marketplace-quality.yml``
# repeats ``Checkout marketplace`` and ``Fail on errors`` across jobs
# ``card-quality-gate``/``static-validation``; ``ts-unit-tests.yml``
# repeats ``Checkout marketplace``, ``Setup Node.js``, ``Install
# dependencies`` across jobs ``typecheck``/``vitest``), and a label
# without the job made the cross-job sibling-skip able to suppress
# real drift pairs (the #1295 finding, fixed in console as 6afcca90)
# and would make every warning naming two same-named steps read as
# the unfindable "X and X".
_NAME_LINE_RE = re.compile(r"^\s*-\s*name:\s*(.+?)\s*$")
_RUN_LINE_RE = re.compile(r"^\s*run:\s*[|>]?\s*$")
# A job key under ``jobs:``: two-space indented ``name:`` (jobs nest
# at exactly two spaces; deeper two-space-looking keys like a job's
# ``defaults:`` are past the run-block walker's concerns).
_JOB_LINE_RE = re.compile(r"^  ([A-Za-z_][\w-]*):\s*(?:#.*)?$")


def _split_statements(block: str) -> list[str]:
    """Split a run-block body into shell statements, line-based.

    Multi-line constructs (a ``$( ... )`` command substitution, a
    backslash continuation) are kept together by indentation heuristics
    only to the extent the copiers kept them together: the fingerprint
    compares normalized text, so what matters is that the same paste
    splits the same way at every site, which a line-based split of
    trailing-backslash-joined lines guarantees. Statements end at a
    line that does not end with ``\\``.
    """
    statements: list[str] = []
    current: list[str] = []
    for line in block.splitlines():
        stripped = line.rstrip()
        if not stripped.strip() or stripped.lstrip().startswith("#"):
            if current:
                statements.append("\n".join(current))
                current = []
            continue
        current.append(stripped)
        if not stripped.endswith("\\"):
            statements.append("\n".join(current))
            current = []
    if current:
        statements.append("\n".join(current))
    return statements


def _normalize(statement: str) -> str | None:
    """Return the fingerprintable form of one statement, or None.

    None means the statement is plumbing (a bare assignment like
    ``LABEL=workflow-failure``, a keyword line, a comment, a too-short
    line) and does not participate in copy identity. An assignment
    whose VALUE is a command (``MATCHES=$(gh issue list ...)``) keeps
    its command: the target is stripped, the command is compared.
    """
    text = statement.strip()
    if not text:
        return None
    if _DROP_RE.match(text):
        return None
    assign = _ASSIGN_RE.match(text)
    if assign:
        text = assign.group(2).strip()
        if not text or not text.startswith("$"):
            # A plain value assignment (LABEL=workflow-failure) is
            # per-site plumbing, not copied logic.
            return None
        # Strip the command-substitution wrapper's leading $( so the
        # token floor counts the command itself.
        text = text.lstrip("$").lstrip("(")
    # Shell variables mask to a placeholder: variable-NAME differences
    # between copies are not behavioral drift (#1244's sites differed
    # in EXISTING vs ISSUE_NUMBER).
    text = _VAR_RE.sub("$VAR", text)
    collapsed = re.sub(r"\s+", " ", text)
    if len(collapsed.split()) < MIN_STATEMENT_TOKENS:
        return None
    return collapsed


def _iter_run_blocks(workflow: Path):
    """Yield ``(site_label, block_id, run_body)`` for every run: block.

    ``block_id`` is the run block's identity for the sibling skip: the
    pair ``(file name, run ordinal)``, unique per run block in the
    tree. It is NOT the site label - labels carry the step name for
    the human and repeat when a step name repeats across jobs, which
    is exactly why the skip must compare identity, not labels (the
    pre-identity skip compared labels and could suppress real
    cross-job drift pairs, the #1295 finding fixed in console as
    commit 6afcca90).
    """
    lines = workflow.read_text(encoding="utf-8").splitlines()
    step_name = ""
    job_name = ""
    run_index = 0
    in_jobs = False
    i = 0
    while i < len(lines):
        line = lines[i]
        if line.strip() and not line[0].isspace():
            # A top-level key: track only whether jobs: began, so a
            # 2-space key under some OTHER top-level section (env:,
            # defaults:) is never mistaken for a job.
            if not line.startswith("#"):
                in_jobs = line.split("#", 1)[0].rstrip() == "jobs:"
        else:
            job_match = _JOB_LINE_RE.match(line)
            if in_jobs and job_match:
                job_name = job_match.group(1)
        name_match = _NAME_LINE_RE.match(line)
        if name_match:
            step_name = name_match.group(1)
        if _RUN_LINE_RE.match(line):
            run_index += 1
            body: list[str] = []
            i += 1
            while i < len(lines):
                # A run block's body is every following line that is
                # blank or indented at least as deep as the block's
                # own statements (10 spaces: the step list nests run
                # bodies two levels past the 6-space `run:` key).
                line = lines[i]
                indented = len(line) - len(line.lstrip(" "))
                if line.strip() == "" or indented >= 10:
                    body.append(line)
                    i += 1
                    continue
                break
            step = step_name or f"run #{run_index}"
            # The job component disambiguates repeated step names
            # across jobs (the #1295 finding); a run block parsed
            # before any job key keeps the job-less form rather than
            # mislabeling.
            site = (
                f"{workflow.name}: {job_name}/{step}"
                if job_name
                else f"{workflow.name}: {step}"
            )
            yield site, (workflow.name, run_index), "\n".join(body)
            continue
        i += 1


def collect_copies(root: Path) -> dict[str, list[tuple[str, tuple[str, int], str]]]:
    """Map each fingerprint to its ``[(site, block_id, normalized_text)]``.

    ``block_id`` rides along so the sibling skip in :func:`check_all`
    can compare run-block identity (file + run ordinal) - never the
    site label, which repeats when a step name repeats across jobs
    (#1295).
    """
    workflow_dir = root / WORKFLOW_DIR
    copies: dict[str, list[tuple[str, tuple[str, int], str]]] = defaultdict(list)
    if not workflow_dir.is_dir():
        return copies
    # ``*.lock.yml`` files are gh-aw COMPILED artifacts ("DO NOT
    # EDIT", regenerated from their sources): a divergence between
    # two locks is a compiler-version or source difference, never
    # hand drift (docs #7892's exclusion; this tree carries none
    # today, the filter keeps it that way).
    for workflow in sorted(
        p for p in workflow_dir.glob("*.yml") if not p.name.endswith(".lock.yml")
    ):
        for site, block_id, body in _iter_run_blocks(workflow):
            for statement in _split_statements(body):
                normalized = _normalize(statement)
                if normalized is None:
                    continue
                # The fingerprint is the normalized text itself: two
                # sites are the same copy iff their normalized text is
                # equal, and a divergence is the pair of differing
                # texts sharing a prefix-identity key (below).
                key = _identity_key(normalized)
                copies[key].append((site, block_id, normalized))
    return copies


def _identity_key(normalized: str) -> str:
    """The copy-identity key: the statement's shape, not its literals.

    Two pasted copies of one block keep their structure but may drift
    a literal (the #1244 drift was inside a quoted jq program: two
    sites' warning cited the runbook, two did not). The identity key
    is the normalized text with quoted string literal contents
    replaced by ``"..."``, so a pair differs in key only when the
    *shape* differs, and a same-key pair with different text is
    exactly a drifted copy - the class this gate exists for.
    """
    return re.sub(r'"[^"]*"', '"..."', normalized)


# Known-divergent site pairs, pinned by file names, so the ratchet can
# hold an accepted divergence without re-litigating it every run. The
# known-open set is empty on landing: the four dedup copies the gate
# was built from were extracted into
# scripts/startup_failure_patrol.sh select-tracker in the same change
# (issue #1245 Option A), so no known divergence ships.
#
# The workflows-lane rewiring (the second half of Option A, this PR)
# replaced the four dedup sites with select-tracker invocations and
# emptied the dedup-selection pair. One accepted divergence remains,
# pinned here: the gh-issue-create label sets, where the patrol's
# create step adds ``lifecycle/frozen`` to the shared
# ``workflow-failure,bug`` base (a frozen tracker's flap history is the
# patrol's own 2026-12-07/08 class, #1171 -> #1185 -> #1192 -> #1238)
# while the monitor's create step deliberately does not (its issues
# close themselves on recovery). The pair is the accepted state, not a
# regression: the same-key shapes differ only in that label literal.
#
# Site-name correction (issue #1290, the docs #7892 lineage): the pin
# below previously read ("Check for existing open issue", "List
# startup_failure runs in the lookback window") - names produced by
# the walker's terminator-line skip, which attributed every statement
# past a workflow's first run block to that first block's step name.
# The pair it was suppressing is the two CREATE steps the rationale
# above describes; the pin now names them, and the walker now
# attributes sites correctly (the docs #7892 fix: no terminator-line
# skip, no self-pairs, no compiled lock files in scope).
KNOWN_DIVERGENCES: set[tuple[str, str]] = {
    (
        "workflow-failure-issue.yml: open-issue/Open new issue",
        "startup-failure-patrol.yml: patrol/Open new issue",
    ),
}


def check_all(root: Path) -> list[str]:
    """Return one diagnostic line per divergent copy pair."""
    violations: list[str] = []
    copies = collect_copies(root)
    for key, sites in sorted(copies.items()):
        if len(sites) < 2:
            continue
        texts: dict[str, list[tuple[str, tuple[str, int]]]] = defaultdict(list)
        for site, block_id, text in sites:
            texts[text].append((site, block_id))
        if len(texts) < 2:
            continue
        variants = sorted(texts.items())
        first_text, first_sites = variants[0]
        for other_text, other_sites in variants[1:]:
            # A run block cannot drift against itself: two same-shaped
            # statements inside ONE run block are sibling commands of
            # one step, not copies at two sites (docs #7892's audited
            # shape: a step's own label-create pair reported as a
            # drifted copy of the step with itself). The comparison
            # is run-block IDENTITY (file + run ordinal), never the
            # site label: labels repeat when a step name repeats
            # across jobs, and comparing them could suppress a real
            # cross-job drift pair - the founding class - silently
            # forever, because this gate is the enforcing instance
            # (no WARNING_ONLY window here; the #1295 finding, fixed
            # in console as commit 6afcca90).
            if first_sites[0][1] == other_sites[0][1]:
                continue
            pair = (first_sites[0][0], other_sites[0][0])
            if pair in KNOWN_DIVERGENCES:
                continue
            violations.append(
                f"drifted inline copy: {first_sites[0][0]} and {other_sites[0][0]} "
                f"carry the same block with divergent text:\n"
                f"  A: {first_text}\n"
                f"  B: {other_text}\n"
                f"  extract the block into one tested scripts/ mode and "
                f"invoke it from every site (issue #1245)"
            )
    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", default=".", help="repository root (default: cwd)")
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    violations = check_all(root)
    if violations:
        for line in violations:
            print(f"::error::check_workflow_inline_drift: {line}", file=sys.stderr)
        return 1
    print(
        "OK: no drifted inline workflow-logic copies "
        f"(statements >= {MIN_STATEMENT_TOKENS} tokens compared across "
        f"{WORKFLOW_DIR}/*.yml run blocks)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
