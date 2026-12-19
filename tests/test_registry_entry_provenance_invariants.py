"""Provenance-aware invariant: ``community`` must mean no human author.

Issue #1445 found the #1201 miscredit class had recurred: five presets
(``cncf-coredns``, ``cncf-lima``, ``cncf-nats``, ``cncf-contour``,
``cncf-chaos-mesh``) credited ``community``/``authorGithub: null`` while
merged human PRs had authored the very content the entries serve, and a
git-history sweep for the same class found two more (``cncf-metal3``,
``cncf-notary``) whose placeholder flags a human commit removed. The
#1201 invariants (``test_registry_entry_extra_invariants.py``) check the
registry's internal consistency (label vs handle), so an entry whose
authorship evidence lives only in git history passes them green - this
module closes that gap by checking provenance: the preset file's own
git history.

The rule mirrors CONTRIBUTING.md's attribution rule: ``author`` is
``community`` only for content with no single identifiable author. A
``community``-labeled ``available`` entry whose preset file was made
installable by a human commit (the placeholder block removed by a
non-bot author) has a single identifiable author - the person whose
commit removed the flags - and must credit them instead.

Bot commits do not count as authorship: the bot-authored un-flagging
sweeps (2026-12-06's #1136, 2026-12-12's #1333 graduation) flipped
registry status but authored no content. Only a person's commit does.

Shallow-clone fallback: CI's default checkout (depth 1) holds no
history, so the check first attempts to deepen the clone when shallow
(the repo pack is ~4 MiB; the fetch is against the same origin), and
when history is still unavailable it skips with a visible note - the
same ``check_pinned_content`` shallow-clone skip convention - rather
than reporting a false verdict in either direction.
"""
from __future__ import annotations

import json
import subprocess

import pytest

from tests.repo_paths import CARD_PRESETS, PRESETS, REPO_ROOT, load_registry

# GitHub App / automation identities that author commits but never
# author content: the bot email suffix GitHub assigns to App tokens,
# any ``...[bot]`` login (prow, the hive App, dependabot), and Copilot
# (the 2026-02-20 hyphen sweep committed under that name).
_BOT_EMAIL_SUFFIX = "[bot]@users.noreply.github.com"
_BOT_AUTHOR_NAMES = frozenset({"copilot"})

# The placeholder self-classification flags a not-yet-implemented preset
# carries (issue #1093): their removal from the preset file is the
# moment the file's content became installable.
_PLACEHOLDER_FLAG_PREFIX = "_"


def _run_git(*args, timeout=60):
    """Run git against the checkout root; None on any failure/timeout."""
    try:
        return subprocess.run(
            ["git", "-C", str(REPO_ROOT), *args],
            capture_output=True, timeout=timeout, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None


def _is_bot(name: str, email: str) -> bool:
    return (
        email.endswith(_BOT_EMAIL_SUFFIX)
        or name.endswith("[bot]")
        or name.strip().lower() in _BOT_AUTHOR_NAMES
    )


def _ensure_history():
    """Deepen a shallow clone so ``--follow`` can see authorship commits.

    Returns True when history is available for the check, False when it
    is not (skip visibly per the pinned-content convention).
    """
    shallow = _run_git("rev-parse", "--is-shallow-repository")
    if shallow is None or shallow.returncode != 0:
        return False
    if shallow.stdout.decode("utf-8", "replace").strip() == "false":
        return True
    # Depth 1 (CI's default checkout): one bounded fetch buys the whole
    # 977-commit pack (~4 MiB). A failure (offline runner, auth-restricted
    # clone) is not a verdict - the caller skips visibly.
    _run_git("fetch", "--quiet", "--unshallow", "origin", timeout=300)
    shallow = _run_git("rev-parse", "--is-shallow-repository")
    return bool(
        shallow is not None
        and shallow.returncode == 0
        and shallow.stdout.decode("utf-8", "replace").strip() == "false"
    )


def _placeholder_flags_at(rev: str, rel_path: str):
    """Frozenset of the file's ``_``-prefixed keys at ``rev``, None unknown.

    ``git show`` against the checkout; None on any failure (commit not
    in this clone, path absent, unparseable) so the caller treats the
    commit as carrying no verdict rather than a false one.
    """
    out = _run_git("show", f"{rev}:{rel_path}")
    if out is None or out.returncode != 0:
        return None
    try:
        data = json.loads(out.stdout.decode("utf-8", "replace"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None
    if not isinstance(data, dict):
        return None
    return frozenset(
        k for k in data if isinstance(k, str) and k.startswith(_PLACEHOLDER_FLAG_PREFIX)
    )


def _human_made_available(rel_path: str):
    """True when a human commit removed the preset's placeholder flags.

    Walks the file's ``--follow`` history oldest-first and looks for the
    transition a contributor's PR makes: the parent carried the
    placeholder block and the human's commit does not. Returns False
    when no such human commit exists (seeded placeholders whose
    availability came only from bot sweeps stay ``community``).
    """
    log = _run_git("log", "--follow", "--format=%H|%an|%ae", "--", rel_path)
    if log is None or log.returncode != 0:
        return False
    lines = [
        line for line in
        log.stdout.decode("utf-8", "replace").strip().split("\n")
        if line and line.count("|") >= 2
    ]
    # oldest-first, so each commit can be compared against its parent
    commits = [line.split("|", 2) for line in reversed(lines)]
    for i, (sha, name, email) in enumerate(commits):
        if _is_bot(name, email):
            continue
        flags = _placeholder_flags_at(sha, rel_path)
        if flags is None or flags:
            continue
        parent_flags = (
            _placeholder_flags_at(commits[i - 1][0], rel_path) if i else None
        )
        if parent_flags:
            return True
    return False


def _preset_paths_by_id():
    return {f.stem: f for f in sorted(CARD_PRESETS + PRESETS)}


def test_community_entries_have_no_human_authored_availability():
    """A ``community``+``available`` preset must not have a human author.

    The #1445 recurrence of the #1201 class: an entry labeled
    ``community`` while a merged human PR authored the content its
    preset file serves. Credit the contributor in ``author``/
    ``authorGithub`` (the PR's author of record) instead - the console's
    AuthorBadge links the handle and computes the recognition score
    from it, so a mislabeled entry removes the contributor from every
    attribution surface.
    """
    if not _ensure_history():
        pytest.skip(
            "preset-file git history unavailable (shallow clone, "
            "unshallow fetch failed) - provenance invariant skipped "
            "per the pinned-content visible-skip convention"
        )

    paths = _preset_paths_by_id()
    registry = load_registry()

    offenders = []
    for section in ("items", "presets"):
        for entry in registry.get(section, []):
            if entry.get("type") != "card-preset":
                continue
            if (entry.get("author") or "").strip().lower() != "community":
                continue
            if entry.get("status") != "available":
                continue  # help-wanted entries own the #1093 direction
            path = paths.get(entry.get("id", ""))
            if path is None:
                continue  # missing file is check_registry_consistency's error
            if _human_made_available(path.relative_to(REPO_ROOT).as_posix()):
                offenders.append(entry.get("id"))
    assert not offenders, (
        "registry entries labeled 'community' (no single identifiable "
        "author) whose preset content a human commit made available "
        "- credit the contributor's handle in author/authorGithub "
        "(the PR's author of record) per CONTRIBUTING.md's attribution "
        f"rule (issue #1445, the #1201 class): {sorted(offenders)}"
    )
