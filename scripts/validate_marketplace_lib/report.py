"""Quality table generation and theme/registry/CNCF drift reports.

Extracted from scripts/validate_marketplace.py (see issue #670).
"""
import os
import re
from datetime import datetime, timezone, timedelta

from .ts_parsing import find_json_files, get_all_console_card_types, load_json
from .checks_schema import get_all_marketplace_card_types, get_registry_entries

# The same raw.githubusercontent.com ref discrimination check_pinned_content
# uses (url_safety._RAW_REF_RE / _SHA40_RE), restated here so report.py does
# not import the network-bearing module for two pure regexes. Keep the
# patterns byte-identical to url_safety's: this is the same URL shape the
# dwell scan below classifies against.
_RAW_REF_RE = re.compile(
    r"raw\.githubusercontent\.com/[^/]+/[^/]+/(?P<ref>[^/]+)/"
)
_SHA40_RE = re.compile(r"^[0-9a-f]{40}$")


def _main_tracking_entries(data):
    """Return the (id, ref) pairs of entries whose downloadUrl tracks a branch.

    The documented submission dwell state (CONTRIBUTING.md leaves the ref as
    ``main`` on landing; a maintainer's re-pin folds the entry into the shared
    SHA). ``check_pinned_content`` skips exactly these entries by design, so
    the staleness check needs its own list of them to keep the dwell window
    visible (issue #1528: three items dwelled on ``main`` for over a week
    with the re-pin reminder reporting "nothing to re-pin").
    """
    dwell = []
    for item in get_registry_entries(data):
        m = _RAW_REF_RE.search(item.get("downloadUrl", ""))
        if m and not _SHA40_RE.match(m.group("ref") or ""):
            dwell.append((item.get("id", "?"), m.group("ref")))
    return dwell


def check_registry_staleness(base, results, *, pin_matches_tree=None):
    """Check that registry.json updatedAt is within 30 days.

    The warning exists to remind a maintainer to re-pin the registry's
    downloadUrl SHAs, but ``updatedAt`` is a hand-edited field no
    consumer reads: seven timestamp-only refreshes silenced it while
    the pin never moved (see issue #1070). When the pinned content
    still matches the working tree there is nothing to refresh, so a
    passing integrity check (``pin_matches_tree=True``, recorded by
    ``check_pinned_content``) now counts as fresh regardless of the
    timestamp. The warning therefore only fires when there is actually
    something to re-pin.

    The pin-matches-tree freshness only covers SHA-pinned entries —
    ``check_pinned_content`` skips branch-tracking ones by design — so a
    matching pin no longer reads as "nothing to re-pin" while any entry
    still dwells on a mutable branch ref: the dwell set is itself
    something to re-pin, and it is named here rather than silently
    unbounded (issue #1528). The dwell listing is a warning, not an
    error, matching the #1200 warning-first convention for new detector
    surfaces and the documented submission steady state that makes the
    mixed sha+main registry legitimate.
    """
    data, err = load_json(os.path.join(base, "registry.json"))
    if err:
        return

    if pin_matches_tree:
        dwell = _main_tracking_entries(data)
        if dwell:
            names = ", ".join(f"'{item_id}' (@{ref})" for item_id, ref in dwell)
            results.warn(
                "staleness",
                f"{len(dwell)} registry entr{'y is' if len(dwell) == 1 else 'ies are'} "
                f"still tracking a mutable branch ref instead of the shared SHA "
                f"({names}) — fold them into the pin at the next re-pin per "
                f"CONTRIBUTING.md § Re-pinning the registry")
        else:
            results.ok("staleness",
                       "pinned downloadUrls still match the working tree — "
                       "nothing to re-pin")
        return

    updated_at = data.get("updatedAt", "")
    if not updated_at:
        results.warn("staleness", "registry.json missing 'updatedAt' field")
        return

    try:
        dt = datetime.fromisoformat(updated_at.replace("Z", "+00:00"))
        age = datetime.now(timezone.utc) - dt
        if age > timedelta(days=30):
            results.warn("staleness",
                        f"registry.json updatedAt is {age.days} days old "
                        f"({updated_at}) — consider updating")
        else:
            results.ok("staleness", f"registry.json updatedAt is {age.days} days old")
    except ValueError:
        results.warn("staleness", f"registry.json updatedAt is not valid ISO: '{updated_at}'")


def check_theme_consistency(base, results):
    """All themes must define the same set of color keys."""
    files = find_json_files(base, ["themes/*.json"])
    if len(files) < 2:
        results.note("theme-consistency", "Only one theme found — nothing to compare")
        return

    theme_keys = {}
    for f in sorted(files):
        data, err = load_json(f)
        rel = os.path.relpath(f, base)
        if err:
            continue
        colors = data.get("colors", {})
        theme_keys[rel] = set(colors.keys())

    # Compare all themes against the first
    ref_name = list(theme_keys.keys())[0]
    ref_keys = theme_keys[ref_name]

    for name, keys in theme_keys.items():
        if name == ref_name:
            continue
        missing = ref_keys - keys
        extra = keys - ref_keys
        if missing:
            results.warn("theme-consistency",
                        f"`{name}` missing color keys present in `{ref_name}`: "
                        f"{', '.join(sorted(missing))}")
        if extra:
            results.note("theme-consistency",
                        f"`{name}` has extra color keys not in `{ref_name}`: "
                        f"{', '.join(sorted(extra))}")


def check_cncf_coverage(base, console_path, results):
    """Flag CNCF presets without console implementations."""
    console_types = set()
    cards_dir = os.path.join(console_path, "web/src/components/cards")
    registry_ts = os.path.join(cards_dir, "cardRegistry.ts")
    if os.path.isfile(registry_ts):
        console_types = get_all_console_card_types(cards_dir, results=results)

    cncf_files = find_json_files(base, ["presets/cncf-*.json"])
    missing = []
    for f in cncf_files:
        data, err = load_json(f)
        if err:
            continue
        ct = data.get("card_type", "")
        if ct and ct not in console_types:
            missing.append(ct)

    if missing:
        results.note("cncf-coverage",
                    f"{len(missing)} CNCF presets reference unimplemented card types: "
                    f"{', '.join(sorted(missing)[:10])}"
                    f"{'...' if len(missing) > 10 else ''}")
    else:
        results.ok("cncf-coverage", "All CNCF presets map to console card types")


def generate_quality_table(base, console_path, known_types, results):
    """Generate markdown summary table for card quality."""
    if not console_path:
        return ""

    registry_ts = os.path.join(console_path, "web/src/components/cards/cardRegistry.ts")
    if not os.path.isfile(registry_ts):
        return ""

    cards_dir = os.path.join(console_path, "web/src/components/cards")
    console_types = get_all_console_card_types(cards_dir, results=results)
    marketplace_types = get_all_marketplace_card_types(base)

    lines = [
        "### Card Quality Matrix",
        "",
        "| card_type | in_console | i18n |",
        "|-----------|:----------:|:----:|",
    ]

    # Collect results by card_type. The demo_data / isDemoData / failures
    # columns were dropped with the checks they summarized
    # (check_demo_data, check_is_demo_data_wiring,
    # check_consecutive_failures — retired as dead code per the
    # maintainer decision on #1077, Option B): those checks gated on
    # registry parsers that return empty maps on current console, so the
    # columns always rendered "Y" without reflecting any real check.
    for ct in sorted(marketplace_types):
        exists = "Y" if ct in console_types else ("~" if ct.endswith("_status") else "N")

        # Check for related warnings/errors in results
        def has_issue(category):
            return any(ct in msg for cat, msg in results.warnings + results.errors
                      if cat == category)

        i18n = "N" if has_issue("i18n") else ("Y" if ct in console_types else "-")

        lines.append(f"| `{ct}` | {exists} | {i18n} |")

    lines.append("")
    lines.append("Key: Y=pass, N=issue found, ~=dynamic card (expected), -=not applicable")
    return "\n".join(lines)
