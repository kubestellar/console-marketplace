"""Additional invariants on registry.json entries.

Complements test_registry_entry_invariants.py by asserting invariants
that the existing suite does not cover today:

* Top-level ``updatedAt`` is not in the future — a future timestamp
  indicates a mis-set clock or a hand-edited registry and would confuse
  freshness-based UI sorting (mirror of the existing "dashboard
  exported_at is not in the future" invariant).

* ``authorGithub`` matches GitHub's actual username shape (1-39 chars,
  alphanumeric, may contain single hyphens, may not start or end with a
  hyphen). A malformed authorGithub silently breaks the "author avatar"
  UI (which builds an avatars.githubusercontent.com URL).

* ``author`` (display name) is a non-empty, reasonably-bounded string.

* ``name`` is non-empty and length-bounded — used as the primary card
  title in the marketplace grid.

* Per-entry ``tags`` list contains no internal duplicates — the tag
  filter chips would show doubles.
"""
import json
import re
from datetime import datetime, timezone

import pytest

from tests.repo_paths import REGISTRY_PATH, REPO_ROOT

# https://github.com/shinnn/github-username-regex — GitHub's actual rule
GITHUB_USERNAME_RE = re.compile(
    r"^[a-zA-Z\d](?:[a-zA-Z\d]|-(?=[a-zA-Z\d])){0,38}$"
)

# Reasonable bounds mirroring what the marketplace UI can realistically
# render without truncation or awkward wrapping.
NAME_MIN, NAME_MAX = 1, 80
AUTHOR_MIN, AUTHOR_MAX = 1, 80


@pytest.fixture(scope="module")
def registry():
    with REGISTRY_PATH.open() as fh:
        return json.load(fh)


@pytest.fixture(scope="module")
def entries(registry):
    return list(registry.get("items", [])) + list(registry.get("presets", []))


def _entry_id(entry):
    return f"{entry.get('type', '<no-type>')}:{entry.get('id', '<no-id>')}"


def test_registry_updatedAt_is_not_in_the_future(registry):
    raw = registry.get("updatedAt", "")
    assert isinstance(raw, str) and raw, "registry.updatedAt missing"
    parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)
    assert parsed <= now, (
        f"registry.updatedAt {raw!r} is in the future "
        f"(now={now.isoformat()}) — clock skew or hand-edited timestamp"
    )


def test_authorGithub_when_present_matches_github_username_shape(entries):
    offenders = []
    for e in entries:
        gh = e.get("authorGithub")
        if gh is None:
            continue  # optional field
        if not isinstance(gh, str) or not GITHUB_USERNAME_RE.match(gh):
            offenders.append((_entry_id(e), gh))
    assert not offenders, (
        "authorGithub, when present, must match a valid GitHub username "
        "shape (1-39 alphanumeric chars, single hyphens allowed, no "
        f"leading/trailing hyphen): {offenders}"
    )


def test_author_display_string_is_nonempty_and_bounded(entries):
    offenders = []
    for e in entries:
        author = e.get("author")
        if not isinstance(author, str):
            offenders.append((_entry_id(e), "not-a-string", author))
            continue
        length = len(author.strip())
        if length < AUTHOR_MIN or length > AUTHOR_MAX:
            offenders.append((_entry_id(e), f"len={length}", author))
    assert not offenders, (
        f"author (display) must be a {AUTHOR_MIN}-{AUTHOR_MAX} char "
        f"non-empty string: {offenders}"
    )


def test_name_is_nonempty_and_bounded(entries):
    offenders = []
    for e in entries:
        name = e.get("name")
        if not isinstance(name, str):
            offenders.append((_entry_id(e), "not-a-string", name))
            continue
        length = len(name.strip())
        if length < NAME_MIN or length > NAME_MAX:
            offenders.append((_entry_id(e), f"len={length}", name))
    assert not offenders, (
        f"name must be a {NAME_MIN}-{NAME_MAX} char non-empty string "
        f"(marketplace card title): {offenders}"
    )


def test_tags_contain_no_internal_duplicates(entries):
    offenders = []
    for e in entries:
        tags = e.get("tags")
        if not isinstance(tags, list):
            continue  # covered elsewhere
        dupes = sorted({t for t in tags if tags.count(t) > 1})
        if dupes:
            offenders.append((_entry_id(e), dupes))
    assert not offenders, (
        f"tags list contains internal duplicates (filter chips would "
        f"show doubles): {offenders}"
    )


# ---------------------------------------------------------------------------
# Author-attribution invariants (issue #1201)
#
# ``author``/``authorGithub`` are the marketplace's only contributor-
# attribution surface: the console UI renders ``author`` as the badge label,
# links ``authorGithub`` to the profile, and computes the "coins" recognition
# score from the handle's merged-PR counts. Before #1201 the field carried
# four spellings of the same generic identity (``Community`` 46x,
# ``community`` 2x, ``KubeStellar Team`` 1x) sorted into separate buckets by
# the UI's ``localeCompare``, and 13 human-authored presets were labeled with
# a generic while their ``authorGithub`` handle named the actual contributor.
# These invariants pin the normalized state so neither can silently return.
# ---------------------------------------------------------------------------

# The two canonical generic labels. ``community`` marks content with no
# single identifiable author; ``kubestellar`` marks org-curated starter
# content (maintained with the curator's handle for the recognition loop).
# Any other spelling of either (``Community``, ``KubeStellar Team``, ...)
# fails the canonical-generic check below.
CANONICAL_GENERIC_AUTHORS = frozenset({"community", "kubestellar"})


def test_author_is_canonical_generic_or_matches_handle(entries):
    """author must be a canonical generic label or the contributor's handle.

    A person-labelled ``author`` (anything outside the canonical generic
    set) must agree with the entry's ``authorGithub`` handle
    case-insensitively, so a display-name/handle pair cannot drift into
    two different identities (the ``cncf-cilium``/``cncf-flux`` entries
    use the handle as the display label; either is fine, drift is not).
    """
    offenders = []
    for e in entries:
        author = e.get("author")
        gh = e.get("authorGithub")
        if author in CANONICAL_GENERIC_AUTHORS:
            continue
        if not isinstance(gh, str) or author.strip().lower() != gh.strip().lower():
            offenders.append((_entry_id(e), author, gh))
    assert not offenders, (
        "author must be one of the canonical generic labels "
        f"({sorted(CANONICAL_GENERIC_AUTHORS)}) or match authorGithub "
        f"case-insensitively (issue #1201 attribution rule): {offenders}"
    )


def test_author_generic_labels_have_no_spelling_variants(entries):
    """Only the two canonical generic spellings may appear.

    ``Community`` and ``KubeStellar Team`` sorted into separate buckets
    from ``community`` in the marketplace grid (the UI sorts on
    ``author`` verbatim); a case or wording variant of a generic label
    is a regression of exactly that split.
    """
    offenders = []
    for e in entries:
        author = e.get("author")
        if isinstance(author, str) and author.strip().lower() in (
            "community",
            "kubestellar team",
        ) and author not in CANONICAL_GENERIC_AUTHORS:
            offenders.append((_entry_id(e), author))
    assert not offenders, (
        "generic author labels must use the exact canonical spellings "
        f"{sorted(CANONICAL_GENERIC_AUTHORS)} (case-sensitive): {offenders}"
    )


def test_community_authorled_entries_carry_no_surviving_handle(entries):
    """``community`` means no single identifiable author.

    An entry labeled ``community`` (any casing) whose ``authorGithub``
    is set names a person in the very field the label says does not
    exist (the ``cncf-in-toto`` shape from issue #1201: labeled
    Community while the handle named its author). Set ``author`` to the
    handle, or clear the handle if the content truly has no single
    author.
    """
    offenders = []
    for e in entries:
        author = e.get("author")
        if (
            isinstance(author, str)
            and author.strip().lower() == "community"
            and e.get("authorGithub")
        ):
            offenders.append((_entry_id(e), e.get("authorGithub")))
    assert not offenders, (
        "author 'community' (no single identifiable author) must not "
        "carry an authorGithub handle naming a person - credit the "
        f"person in 'author' instead (issue #1201): {offenders}"
    )
