"""Provenance-aware author-attribution invariant (issue #1445).

Complements the #1201 invariants in
``test_registry_entry_extra_invariants.py``. Those three invariants check
the registry's *internal* consistency (label vs handle); none checks
*provenance* — whether a human's merged PR authored the content an entry
points at — so an entry whose authorship evidence lives only in the git
history of its preset file passes them all green while miscrediting a
named contributor. That is the recurrence mechanism issue #1445 records:
five presets (``cncf-coredns``, ``cncf-lima``, ``cncf-nats``,
``cncf-contour``, ``cncf-chaos-mesh``) were labeled ``community`` with no
``authorGithub`` although a human's merged PR (#63, #118, #109, #127,
#129) had made each of them ``available`` — the state the registry still
served — and every existing invariant stayed green.

This module pins the class so it cannot recur silently: an entry labeled
``community`` with ``status: available`` whose preset file's git history
holds a human-authored (non-bot, non-Copilot) commit making the preset
available is an offender. Bot-authored un-flagging commits (the 2026-12-06
sweep, #1136) do not count as authorship; only a person's commit does.

Git-free environments degrade to a visible skip (``pytest.skip``), the
same shallow-clone convention ``check_pinned_ref_reachability`` holds: a
clone without the history cannot answer the provenance question, and a
detector must never render a false green verdict.
"""
import re
import subprocess

import json

import pytest

from tests.repo_paths import REPO_ROOT

@pytest.fixture(scope="module")
def registry():
    with (REPO_ROOT / "registry.json").open() as fh:
        return json.load(fh)


# ---------------------------------------------------------------------------
# Bot identification
#
# A commit counts as bot-authored when its committer name or email carries
# GitHub's ``[bot]`` suffix (``hivecommons-hive[bot]``, ``dependabot[bot]``,
# ``kubestellar-prow[bot]``), names Copilot, or uses the hive's agent
# domain (``scanner@hive.kubestellar.io`` & siblings). The hive's lane
# identities that author registry fixes through the App bot appear under
# plain names (``scanner-2``, ``architect``, ``ci-maintainer``) but always
# with the ``280983584+hivecommons-hive[bot]`` noreply email, which the
# ``[bot]`` marker catches.
# ---------------------------------------------------------------------------
_BOT_MARKERS = ("[bot]", "copilot", "@hive.kubestellar.io")

# A commit "makes the preset available" when its subject names the
# available-flip or the placeholder removal. The observed human phrasings:
# "update CoreDNS card preset status to available" (#63), "update Lima
# preset to available and replace placeholder" (#118), "mark as available"
# (#109), "update contour to available" (#127), "make cncf-chaos-mesh
# preset available" (#129), "Remove placeholder fields" (#86), "activate
# KServe preset as available" (#130). The bulk seed commit ("Add 68 CNCF
# project entries", which created every preset as a placeholder) matches
# neither and is correctly ignored.
_AVAILABLE_FLIP_RE = re.compile(r"availab|placeholder", re.IGNORECASE)


def _is_bot_commit(name: str, email: str) -> bool:
    combined = f"{name} {email}".lower()
    return any(marker in combined for marker in _BOT_MARKERS)


def _preset_log_lines(relative_path: str):
    """Yield ``(name, email, subject)`` for a preset file's history, or None.

    Returns ``None`` when the git history cannot be read at all (not a
    repository, no git binary) so the caller can degrade to a visible
    skip — never a false green.
    """
    try:
        proc = subprocess.run(
            ["git", "log", "--format=%an%x00%ae%x00%s", "--", relative_path],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            timeout=60,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0:
        return None
    lines = []
    for line in proc.stdout.splitlines():
        if not line:
            continue
        parts = line.split("\x00")
        if len(parts) != 3:
            continue
        lines.append(tuple(parts))
    return lines


def _preset_relative_path(entry: dict):
    """Map an entry to its preset file path under ``presets/``."""
    url = entry.get("downloadUrl", "")
    if not isinstance(url, str):
        return None
    fname = url.rsplit("/", 1)[-1]
    if not fname.endswith(".json"):
        return None
    return f"presets/{fname}"


def _human_available_flip(log_lines):
    """Return the first human-authored available-making commit, if any."""
    for name, email, subject in log_lines:
        if _is_bot_commit(name, email):
            continue
        if _AVAILABLE_FLIP_RE.search(subject):
            return (name, email, subject)
    return None


def test_community_available_presets_have_no_human_available_flip(registry):
    """A ``community``+``available`` entry must not hide a human author.

    The recognition loop (author badge, profile link, coins score) reads
    only ``author``/``authorGithub``; when a human's merged PR made the
    preset available and the label still says ``community``, that
    contributor gets zero credit for merged work — the exact #1201 class,
    recurring through the gap #1241's registry-internal invariants left
    open (issue #1445).
    """
    entries = list(registry.get("items", [])) + list(
        registry.get("presets", [])
    )

    checked = 0
    skipped_history = []
    offenders = []
    for entry in entries:
        if entry.get("status") != "available":
            continue
        if str(entry.get("author", "")).strip().lower() != "community":
            continue
        rel = _preset_relative_path(entry)
        if rel is None:
            continue
        checked += 1
        log_lines = _preset_log_lines(rel)
        if log_lines is None:
            skipped_history.append(entry.get("id", "<no-id>"))
            continue
        flip = _human_available_flip(log_lines)
        if flip is not None:
            offenders.append((entry.get("id", "<no-id>"), flip[0], flip[2]))

    if skipped_history and not offenders:
        # Same visible-skip convention as check_pinned_ref_reachability:
        # a clone without history cannot answer provenance; report it
        # rather than render a verdict the evidence cannot support.
        pytest.skip(
            "preset git history unavailable for "
            f"{len(skipped_history)} community/available entries "
            f"({skipped_history[:5]}{'…' if len(skipped_history) > 5 else ''})"
            " — shallow clone or no git; provenance check skipped"
        )

    assert not offenders, (
        "entries labeled 'community' with status 'available' whose preset "
        "history holds a human-authored available-making commit — credit "
        "the contributor in author/authorGithub instead (issue #1445 "
        f"provenance rule): {offenders}"
    )


def test_no_undetected_human_flip_in_fixed_entries():
    """Red-first anchor: the five #1445 entries carry their authors.

    Guards the fix itself against a registry revert: each of the five
    entries issue #1445 named must carry the contributor's handle in both
    fields (the #1241 restoration pattern), so re-running the provenance
    invariant against a reverted registry fails here first with the
    entry names.
    """
    from tests.repo_paths import load_registry

    expected = {
        "cncf-coredns": "hrmn3s",          # PR #63, merged 2026-02-19
        "cncf-lima": "ANAMASGARD",         # PR #118, merged 2026-04-21
        "cncf-nats": "Shreya2005-2005",    # PR #109, merged 2026-04-24
        "cncf-contour": "ANAMASGARD",      # PR #127, merged 2026-04-24
        "cncf-chaos-mesh": "ANAMASGARD",   # PR #129, merged 2026-04-24
    }
    reg = load_registry()
    by_id = {p.get("id"): p for p in reg.get("presets", [])}
    offenders = []
    for pid, handle in expected.items():
        entry = by_id.get(pid)
        if entry is None:
            offenders.append((pid, "entry missing"))
            continue
        if entry.get("author") != handle or entry.get("authorGithub") != handle:
            offenders.append(
                (pid, entry.get("author"), entry.get("authorGithub"))
            )
    assert not offenders, (
        "the five issue #1445 entries must carry their provenance-verified "
        f"handles in author/authorGithub: {offenders}"
    )
