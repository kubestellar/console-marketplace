"""Unified controls check for the marketplace quality gate.

Requirement 3 of Marketplace v2 (docs/MARKETPLACE-V2-ACCEPTANCE.md): a
card family under ``web/src/components/cards/`` that lists, filters,
sorts, or paginates its rows uses the shared controls components —
``ResourceControlsHeader`` (this repo's wrapper) or
``CardControlsHeader``/``CardControlsRow`` (``web/src/lib/cards/
CardComponents.tsx``) — instead of per-card re-implementations, so every
card in the catalog presents the same cluster-filter, sort, page-size,
and pagination affordances.

The check is source-level and deliberately narrow: it scans each
family's production source and asks whether any file references a
shared *header* symbol. The list half (``ResourceListWithPagination``,
``CardPaginationFooter``) and ``CardSearchInput`` are shared components
too, but they do not carry the cluster-filter/sort/page-size
affordances whose fragmentation requirement 3 exists to stop — which is
why rendering only those never satisfies this arm. All six local card
families render a shared controls header today and the skip-list below
is intentionally empty; a family that regresses or a new family that
ships without a header needs a skip-list entry naming a tracking issue.
Whether the shared controls are *wired* correctly is the TS test
suite's job (the per-family vitest files and console's
``cardWiringInvariants.test.ts``); this arm only enforces which
component renders them, which is statically decidable.

Skip-list convention (requirement 3's definition of done): a family that
cannot use the shared controls yet carries an entry in
``UNIFIED_CONTROLS_SKIP`` naming the tracking issue and the reason. A
skip is visible — it emits a ``note``, never a silent pass — and both
stale directions are errors: a waiver for a family that no longer
exists, and a waiver for a family that has since conformed. Stale
waivers must be deleted, not left green (the #1091 lesson: a check that
no longer fires must not keep looking like it does).
"""
import os
import re

# Directory the card families live in, relative to the marketplace root.
CARDS_DIR = os.path.join("web", "src", "components", "cards")

# Sub-directories of the cards directory that are shared render helpers,
# not card families, and are excluded from the walk.
EXCLUDED_FAMILIES = {"shared", "ui"}

# A family conforms to requirement 3 when its production source
# references at least one of these shared header symbols. Mirrors the
# "Controls parity" row of the preset review rubric in CONTRIBUTING.md.
CONFORMANCE_SYMBOLS = (
    "ResourceControlsHeader",
    "CardControlsHeader",
    "CardControlsRow",
)

# Skip-list entries: family directory name -> (tracking issue, reason).
# Requirement 3's definition of done allows a family to be non-conforming
# only with an explicit entry here. Every entry names a tracking issue so
# the skip has an owner and an expiry path — an entry without one would be
# a silent waiver, which is exactly what the #1091 review banned.
UNIFIED_CONTROLS_SKIP = {
    # All six local card families now render a shared controls header
    # (kubeflow_status/openkruise_status via ResourceControlsHeader since
    # the original extraction; buildpacks-status, coredns_status and
    # notary_status adopted it in the #1079 checklist's final item;
    # openyurt_status, a single-cluster card with no multi-cluster filter
    # or pagination, renders the shared CardControlsRow the same item
    # wired its search input into). The skip-list is intentionally empty:
    # keep it that way unless a genuinely non-conforming family lands,
    # in which case it needs an entry naming a tracking issue.
}

# Source-file extensions scanned per family.
_SOURCE_EXTENSIONS = (".ts", ".tsx")

# Substrings that mark a file as a test rather than production source.
# Tests are excluded: they reference the shared symbols by definition
# (that is what they assert on), so counting them would make every
# family with controls tests look conforming regardless of what the
# production source renders.
_TEST_MARKERS = (".test.", ".spec.", "__tests__")


def _iter_family_sources(family_dir):
    """Yield ``(relpath, text)`` for each production source file in the family.

    Unreadable files are skipped; the walk stays best-effort, like the
    other source-scanning arm (``_card_t_namespaces`` in
    ``checks_console``).
    """
    for root, _dirs, files in os.walk(family_dir):
        if "__tests__" in os.path.relpath(root, family_dir).split(os.sep):
            continue
        for name in sorted(files):
            if not name.endswith(_SOURCE_EXTENSIONS):
                continue
            if any(marker in name for marker in _TEST_MARKERS):
                continue
            path = os.path.join(root, name)
            try:
                with open(path, encoding="utf-8") as f:
                    text = f.read()
            except OSError:
                continue
            yield os.path.relpath(path, family_dir), text


def _conforms(source):
    """True when ``source`` references at least one shared header symbol."""
    return any(
        re.search(rf"\b{sym}\b", source) is not None
        for sym in CONFORMANCE_SYMBOLS
    )


def check_unified_controls(base, results):
    """Enforce requirement 3: shared controls for row-listing card families.

    Walks the marketplace-local card families and records:

    - ``ok`` for each family whose production source references a shared
      controls header symbol;
    - ``error`` for a non-conforming family with no skip-list entry
      (an undocumented re-implementation of the controls);
    - ``note`` for a non-conforming family with a skip-list entry, so
      the waiver is visible in the report;
    - ``error`` for a skip-list entry naming a family that has since
      conformed, and for one whose family directory no longer exists —
      stale waivers must be deleted, not left green (#1091 lesson).

    A family directory with no production source files is skipped
    silently: it is not a card family (fixture, docs snippet, or helper
    directory), and the card families themselves are pinned by the
    ``card_type``/directory-consistency checks.
    """
    cards_root = os.path.join(base, CARDS_DIR)
    if not os.path.isdir(cards_root):
        # Synthetic/partial checkout: nothing to check. Static mode on a
        # real checkout always has the directory; test fixtures that
        # build partial marketplaces do not, and a skip must be visible
        # rather than an error (same convention as check_duplication).
        results.note("unified-controls",
                     "web/src/components/cards/ not found — skipping")
        return

    families = sorted(
        d for d in os.listdir(cards_root)
        if os.path.isdir(os.path.join(cards_root, d))
        and d not in EXCLUDED_FAMILIES
    )

    for family in families:
        family_dir = os.path.join(cards_root, family)
        sources = list(_iter_family_sources(family_dir))
        if not sources:
            # No production source: not a card family.
            continue

        conforms = any(_conforms(text) for _rel, text in sources)
        if conforms:
            if family in UNIFIED_CONTROLS_SKIP:
                # Conforming family still on the skip-list: stale waiver.
                results.error(
                    "unified-controls",
                    f"`{family}` conforms to shared controls but still "
                    f"carries a skip-list entry — delete the "
                    f"UNIFIED_CONTROLS_SKIP entry so the waiver cannot "
                    f"hide future regressions",
                )
            else:
                results.ok("unified-controls",
                           f"`{family}` uses shared controls components")
        else:
            if family in UNIFIED_CONTROLS_SKIP:
                issue, reason = UNIFIED_CONTROLS_SKIP[family]
                results.note("unified-controls",
                             f"`{family}` skips shared controls "
                             f"({issue}): {reason}")
            else:
                results.error(
                    "unified-controls",
                    f"`{family}` does not use the shared controls header "
                    f"components ({', '.join(CONFORMANCE_SYMBOLS)}) — "
                    f"adopt them or add an UNIFIED_CONTROLS_SKIP entry "
                    f"with a tracking issue and reason",
                )

    # Skip-list hygiene: entries whose family no longer exists are stale
    # (deleted family or renamed directory) and must be removed.
    for family in sorted(UNIFIED_CONTROLS_SKIP):
        if family not in families:
            results.error(
                "unified-controls",
                f"UNIFIED_CONTROLS_SKIP entry `{family}` matches no card "
                f"family directory — stale waiver, delete it",
            )
