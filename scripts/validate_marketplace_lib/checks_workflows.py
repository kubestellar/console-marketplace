"""Concurrency-group check for push/schedule-triggered workflows.

``.github/workflows/scorecard.yml``, ``marketplace-auto-qa.yml`` and
``stale.yml`` trigger on ``push`` (main) or ``schedule`` with no
top-level ``concurrency:`` group (issue #1140), so overlapping runs of
the same workflow pile up with nothing cancelling the stale ones —
observed twice on ``OpenSSF Scorecard`` push runs alone. Every other
push/schedule-triggered workflow in the repository already carries the
same three-line group, which is exactly the hand-maintained-list shape
the repository gates with skip-lists instead of one-off fixes.

Scope: a workflow that triggers on ``push`` or ``schedule`` MUST carry
a top-level ``concurrency:`` group. ``workflow_dispatch``-only
workflows are out of scope: dispatch runs are initiated one at a time,
and the ``issues:``-triggered runs of the dispatch-shaped workflows
(``ai-fix.yml``) fire once per labelled issue, which is the intended
behaviour. A workflow whose skip-list entry names a tracking issue and
reason is a visible note, never a silent pass; both stale directions
are errors (a skip for a workflow that has since gained a group, and a
skip for a workflow that no longer exists), per the #1091 lesson that
a check which no longer fires must not keep looking like it does.
"""
import os
import re

# Workflows directory, relative to the marketplace root.
WORKFLOWS_DIR = os.path.join(".github", "workflows")

# Trigger keys that make a workflow burst-prone: a new run can start
# while a previous one is still running, with no human in the loop.
BURST_TRIGGERS = ("push", "schedule")

# Skip-list entries: workflow file name -> (tracking issue, reason).
# The workflow-file half of #1140 (adding the standard concurrency
# block to these three) needs the workflows permission; until it lands,
# the gap stays visible here as a note naming this issue. Delete each
# entry in the same change that adds the workflow's group — the
# stale-skip guards below fire otherwise.
WORKFLOW_CONCURRENCY_SKIP = {
    "scorecard.yml": (
        "#1140",
        "push + weekly schedule triggers with no concurrency group; the "
        "block lands with the workflow half of #1140",
    ),
    "marketplace-auto-qa.yml": (
        "#1140",
        "nightly schedule trigger with no concurrency group; the block "
        "lands with the workflow half of #1140",
    ),
    "stale.yml": (
        "#1140",
        "daily schedule trigger with no concurrency group; the block "
        "lands with the workflow half of #1140",
    ),
}

# Top-level keys of a workflow file that can follow the ``on:`` block.
_NEXT_KEY = re.compile(r"^[A-Za-z_][A-Za-z0-9_-]*:", re.M)


def _read_on_block(text):
    """Return the top-level ``on:`` block of a workflow file, or None.

    The block is the text from the ``on:`` key to the next top-level key
    (``permissions:``, ``env:``, ``jobs:`` ...). A bare ``on:`` line is
    the mapping form; a one-line ``on: [push, ...]`` value is also
    accepted and returned whole.
    """
    match = re.search(r"^on:", text, re.M)
    if match is None:
        return None
    rest = text[match.end():]
    if rest[:1] not in ("\n", " ", "\t"):
        # Single-line form: ``on: [push, schedule]`` (or ``true:``-style
        # YAML 1.1 pitfalls, which actionlint rejects anyway).
        return text[match.start():text.find("\n", match.end())]
    nxt = _NEXT_KEY.search(rest)
    return text[match.start():match.end() + (nxt.start() if nxt else len(rest))]


def _triggers(on_block):
    """Return the trigger keys named by an ``on:`` block.

    Both mapping forms are recognised: ``push:`` at two-space indent and
    the flow form ``on: [push, schedule]``.
    """
    if on_block is None:
        return set()
    flow = re.match(r"^on:\s*\[(.*)\]", on_block, re.S)
    if flow:
        return {t.strip() for t in flow.group(1).split(",") if t.strip()}
    keys = re.findall(r"^  ([a-z_]+):", on_block, re.M)
    return set(keys)


def _has_top_level_concurrency(text):
    """Whether the file carries a top-level ``concurrency:`` key."""
    return re.search(r"^concurrency:", text, re.M) is not None


def check_workflow_concurrency(base, results):
    """Gate: push/schedule-triggered workflows need a concurrency group.

    Records ``ok`` per in-scope workflow that carries a group, ``error``
    for one that does not and has no skip-list entry, ``note`` for a
    skip-listed one (the waiver is visible, naming its tracking issue),
    and ``error`` for stale skip-list entries in both directions.
    """
    workflows_root = os.path.join(base, WORKFLOWS_DIR)
    if not os.path.isdir(workflows_root):
        # Synthetic/partial checkout: nothing to check. Static mode on a
        # real checkout always has the directory; test fixtures that
        # build partial marketplaces do not, and a skip must be visible
        # rather than an error (same convention as check_duplication).
        results.note("workflow-concurrency",
                     ".github/workflows/ not found — skipping")
        return

    in_scope = {}
    for name in sorted(os.listdir(workflows_root)):
        if not name.endswith((".yml", ".yaml")):
            continue
        path = os.path.join(workflows_root, name)
        if not os.path.isfile(path):
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
        except OSError as exc:
            results.warn("workflow-concurrency",
                         f"`{name}` unreadable ({exc}) — skipping file")
            continue
        if _triggers(_read_on_block(text)) & set(BURST_TRIGGERS):
            in_scope[name] = _has_top_level_concurrency(text)

    for name, has_group in in_scope.items():
        if has_group:
            if name in WORKFLOW_CONCURRENCY_SKIP:
                # Grouped workflow still on the skip-list: stale waiver.
                results.error(
                    "workflow-concurrency",
                    f"`{name}` has a top-level concurrency group but "
                    f"still carries a skip-list entry — delete the "
                    f"WORKFLOW_CONCURRENCY_SKIP entry so the waiver "
                    f"cannot hide future regressions",
                )
            else:
                results.ok("workflow-concurrency",
                           f"`{name}` has a top-level concurrency group")
        else:
            if name in WORKFLOW_CONCURRENCY_SKIP:
                issue, reason = WORKFLOW_CONCURRENCY_SKIP[name]
                results.note(
                    "workflow-concurrency",
                    f"`{name}` skips the concurrency-group gate ({issue}: "
                    f"{reason})",
                )
            else:
                results.error(
                    "workflow-concurrency",
                    f"`{name}` triggers on push/schedule with no top-level "
                    f"concurrency group — add the repository's standard "
                    f"block (group: ${{{{ github.workflow }}}}-"
                    f"${{{{ github.ref }}}}, cancel-in-progress) or a "
                    f"skip-list entry naming a tracking issue",
                )

    for name in sorted(set(WORKFLOW_CONCURRENCY_SKIP) - set(in_scope)):
        results.error(
            "workflow-concurrency",
            f"`{name}` has a skip-list entry but no longer triggers on "
            f"push/schedule (or the file is gone) — stale waiver, delete "
            f"the WORKFLOW_CONCURRENCY_SKIP entry",
        )
