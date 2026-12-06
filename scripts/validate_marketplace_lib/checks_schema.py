"""JSON schema / structure checks for the marketplace quality gate.

Extracted from scripts/validate_marketplace.py (see issue #670).
"""
import hashlib
import json
import os
import re

from .ts_parsing import find_json_files, load_json

# Single source of truth for the two on-disk directories that hold
# `kc-card-preset-v1` assets (see issue #853): `presets/` is the CNCF
# project catalog (`cncf-*.json`, wider schema); `card-presets/` is the
# curated first-party bundle (narrow 4-key schema). Every check that
# needs to iterate "all card presets" must glob PRESET_DIRS instead of
# re-listing the two paths, so a future third preset directory (or a
# renamed one) can't silently drop out of half the checks.
PRESET_DIRS = ["presets/*.json", "card-presets/*.json"]

# Single source of truth for the theme-file glob. `check_json_syntax`
# scans this pattern, `scripts/fuzz_summary.py`'s corpus must cover
# everything that check scans (issue #1110's folded telemetry variant),
# and any future "all themes" check should reuse this constant for the
# same anti-drift reason PRESET_DIRS exists.
THEME_GLOB = "themes/*.json"


def check_json_syntax(base, results):
    """Validate all JSON files parse correctly."""
    patterns = ["registry.json", *PRESET_DIRS,
                "dashboards/*/dashboard.json", THEME_GLOB]
    files = find_json_files(base, patterns)

    for f in files:
        data, err = load_json(f)
        rel = os.path.relpath(f, base)
        if err:
            results.error("json-syntax", f"`{rel}`: {err}")
        else:
            results.ok("json-syntax", f"`{rel}` valid")


def check_preset_schema(base, results):
    """Validate card preset format."""
    files = find_json_files(base, PRESET_DIRS)

    for f in files:
        data, err = load_json(f)
        rel = os.path.relpath(f, base)
        if err:
            continue  # Already caught by json-syntax

        if data.get("format") != "kc-card-preset-v1":
            results.error("preset-schema", f"`{rel}`: format must be 'kc-card-preset-v1', "
                         f"got '{data.get('format')}'")

        if not data.get("card_type"):
            results.error("preset-schema", f"`{rel}`: missing or empty 'card_type'")

        if not data.get("title"):
            results.error("preset-schema", f"`{rel}`: missing or empty 'title'")


def dashboard_field_issues(data):
    """Return the shared "is this a valid dashboard document" facts for `data`.

    Single source of truth for the `format`/`name`/`cards` checks that used to
    be duplicated across `checks_schema.check_dashboard_schema`,
    `validate_json_summary.py`, and `validate-json.yml` (see issue #789).
    Returns a dict with keys `format_ok`, `name_ok`, `cards` (the cards list,
    or None if `cards` is missing/not a list) so each caller can keep its own
    message wording/severity.
    """
    cards = data.get("cards")
    return {
        "format_ok": data.get("format") == "kc-dashboard-v1",
        "name_ok": bool(data.get("name")),
        "cards": cards if isinstance(cards, list) else None,
    }


def card_field_issues(card):
    """Return which required per-card fields are missing on `card`.

    Shared by every dashboard-schema check site: `card_type` must be
    non-empty and `position` must be an object. Returns a dict with
    `card_type_ok` and `position` (the position dict, or None if missing).
    """
    pos = card.get("position")
    return {
        "card_type_ok": bool(card.get("card_type")),
        "position": pos if isinstance(pos, dict) else None,
    }


def grid_position_issues(pos):
    """Return the list of grid-validation problems for position `pos`.

    An empty list means the position is valid: `x`/`y` are non-negative,
    `w`/`h` are at least 1, and the card fits within the 12-column grid.
    Non-numeric coordinates are ignored (they cannot be validated
    arithmetically), so callers never crash on malformed types.
    """
    x = pos.get("x", 0)
    y = pos.get("y", 0)
    w = pos.get("w", 0)
    h = pos.get("h", 0)
    if not all(isinstance(v, (int, float)) for v in (x, y, w, h)):
        return []

    issues = []
    if x < 0:
        issues.append(f"x({x}) < 0 (negative position)")
    if y < 0:
        issues.append(f"y({y}) < 0 (negative position)")
    if w < 1:
        issues.append(f"w({w}) < 1 (width must be at least 1)")
    if h < 1:
        issues.append(f"h({h}) < 1 (height must be at least 1)")
    if x + w > 12:
        issues.append(f"x({x}) + w({w}) = {x + w} > 12 (grid overflow)")
    return issues


def check_dashboard_schema(base, results):
    """Validate dashboard format and grid positions."""
    files = find_json_files(base, ["dashboards/*/dashboard.json"])

    for f in files:
        data, err = load_json(f)
        rel = os.path.relpath(f, base)
        if err:
            continue

        issues = dashboard_field_issues(data)

        if not issues["format_ok"]:
            results.error("dashboard-schema",
                         f"`{rel}`: format must be 'kc-dashboard-v1', got '{data.get('format')}'")

        if not issues["name_ok"]:
            results.error("dashboard-schema", f"`{rel}`: missing 'name' field")

        cards = issues["cards"]
        if cards is None:
            results.error("dashboard-schema", f"`{rel}`: 'cards' must be an array")
            continue

        for i, card in enumerate(cards):
            card_issues = card_field_issues(card)

            if not card_issues["card_type_ok"]:
                results.error("dashboard-schema", f"`{rel}` cards[{i}]: missing 'card_type'")

            pos = card_issues["position"]
            if pos is None:
                results.error("dashboard-schema", f"`{rel}` cards[{i}]: missing 'position'")
                continue

            for key in ("x", "y", "w", "h"):
                if key not in pos:
                    results.error("dashboard-schema",
                                 f"`{rel}` cards[{i}]: position missing '{key}'")

            for problem in grid_position_issues(pos):
                results.error("dashboard-grid",
                             f"`{rel}` cards[{i}] ({card.get('card_type', '?')}): "
                             f"{problem}")


def check_theme_schema(base, results):
    """Validate theme JSON structure."""
    files = find_json_files(base, ["themes/*.json"])

    required_top = {"id", "name", "dark"}
    required_colors = {
        "background", "foreground", "card", "primary", "secondary",
        "muted", "accent", "destructive", "border", "input", "ring",
    }
    required_brand = {"brandPrimary"}

    for f in files:
        data, err = load_json(f)
        rel = os.path.relpath(f, base)
        if err:
            continue

        for key in required_top:
            if key not in data:
                results.error("theme-schema", f"`{rel}`: missing required key '{key}'")

        colors = data.get("colors", {})
        if not isinstance(colors, dict):
            results.error("theme-schema", f"`{rel}`: 'colors' must be an object")
            continue

        for key in required_colors:
            if key not in colors:
                results.error("theme-schema", f"`{rel}`: colors missing '{key}'")

        for key in required_brand:
            if key not in colors:
                results.warn("theme-schema", f"`{rel}`: colors missing '{key}'")

        chart = colors.get("chartColors")
        if not isinstance(chart, list) or len(chart) < 4:
            results.warn("theme-schema",
                        f"`{rel}`: chartColors should be an array with >= 4 colors")

        font = data.get("font", {})
        if isinstance(font, dict):
            if not font.get("family"):
                results.warn("theme-schema", f"`{rel}`: font.family is missing")
            if not font.get("monoFamily"):
                results.warn("theme-schema", f"`{rel}`: font.monoFamily is missing")


def check_naming_conventions(base, results):
    """All card_type values must use snake_case (underscores, not hyphens)."""
    files = find_json_files(base, [*PRESET_DIRS, "dashboards/*/dashboard.json"])
    for f in files:
        data, err = load_json(f)
        rel = os.path.relpath(f, base)
        if err:
            continue

        # Get card_type values
        card_types = []
        if "card_type" in data:
            card_types.append(data["card_type"])
        for card in data.get("cards", []):
            if "card_type" in card:
                card_types.append(card["card_type"])

        for ct in card_types:
            if not isinstance(ct, str):
                results.error(
                    "naming",
                    f"`{rel}`: card_type {ct!r} is not a string — "
                    f"must be a snake_case string",
                )
                continue
            if "-" in ct:
                suggested = ct.replace("-", "_")
                results.error("naming",
                             f"`{rel}`: card_type '{ct}' uses hyphens — "
                             f"must be snake_case: '{suggested}'")


def get_registry_entries(data):
    """Return all registry entries from both items and presets arrays."""
    return data.get("items", []) + data.get("presets", [])


# registry.json `id` values are embedded directly into filesystem paths by
# `expected_registry_paths` (e.g. `dashboards/<id>/dashboard.json`). An id
# containing path separators or traversal sequences (`../`, an absolute
# leading `/`) would let a PR-authored registry entry make the file-existence
# checks below probe paths outside the expected asset directories. Restrict
# ids to the charset the registry's own naming convention already uses.
_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")


def is_safe_registry_id(item_id):
    """Return True if `item_id` is safe to embed in a filesystem path.

    Non-string ids (JSON `null`, numbers, arrays, objects) are never safe.
    """
    return isinstance(item_id, str) and bool(_SAFE_ID_RE.match(item_id))


def safe_repo_relative_path(base, rel_path):
    """Join `rel_path` onto `base` and return the result, or None if it
    escapes `base` (absolute path, '..' traversal, or symlink escape).

    Unlike `item_id` (validated by :func:`is_safe_registry_id`),
    `rel_path` here is the path extracted from a registry entry's
    `downloadUrl` by :func:`registry_download_url_path` — it is not
    restricted to a safe charset, so `os.path.join(base, rel_path)` alone
    is not enough: a leading '/' makes `os.path.join` discard `base`
    entirely, and a leading '../' walks out of it. Resolve both sides and
    require the result to stay under `base` before any `os.path.isfile`
    probe is allowed to run on it.
    """
    base_real = os.path.realpath(base)
    candidate = os.path.realpath(os.path.join(base, rel_path))
    if candidate != base_real and not candidate.startswith(base_real + os.sep):
        return None
    return candidate


def expected_registry_paths(item_id, item_type):
    """Return candidate relative file paths a registry entry of `item_type`
    is expected to have on disk (relative to the marketplace repo root).

    Single source of truth for the per-type path mapping duplicated across
    `checks_schema.check_registry_consistency`, `validate_json_summary.py`,
    and `validate-json.yml` (see issue #789).
    """
    if item_type == "dashboard":
        return [os.path.join("dashboards", item_id, "dashboard.json")]
    if item_type == "card-preset":
        return [
            os.path.join("presets", f"{item_id}.json"),
            os.path.join("card-presets", f"{item_id}.json"),
        ]
    if item_type == "theme":
        return [os.path.join("themes", f"{item_id}.json")]
    return []


def registry_download_url_path(url):
    """Extract the repo-relative path from a registry `downloadUrl`, or None.

    Shared regex used by every schema-check site to validate that
    `downloadUrl` points at a real file in the repo.

    Handles both ref forms the registry uses on raw.githubusercontent.com
    URLs — the literal `main` branch and a 40-hex commit SHA (the nightly
    regen script pins every entry to a single SHA; see issue #870, where
    the SHA form silently skipped this cross-check for all entries) — plus
    the legacy bare `/main/<path>` fallback for non-GitHub-raw URLs.
    """
    if not url:
        return None
    m = re.search(
        r"raw\.githubusercontent\.com/[^/]+/[^/]+/(?:main|[0-9a-f]{40})/(.+)$",
        url,
    )
    if m:
        return m.group(1)
    m = re.search(r"/main/(.+)$", url)
    return m.group(1) if m else None


def check_registry_consistency(base, results):
    """Validate registry.json entries match actual files."""
    data, err = load_json(os.path.join(base, "registry.json"))
    if err:
        results.error("registry", f"registry.json: {err}")
        return

    entries = get_registry_entries(data)
    seen_ids = set()

    for item in entries:
        item_id = item.get("id", "<no-id>")
        item_type = item.get("type", "<no-type>")

        # An explicit JSON `null` or a non-string id bypasses the "<no-id>"
        # default above; reject it before the duplicate check (lists/objects
        # are unhashable) and before any path is built from it.
        if not isinstance(item_id, str):
            results.error("registry",
                         f"Registry entry id must be a string, got "
                         f"{json.dumps(item_id)}")
            continue

        # Duplicate ID check
        if item_id in seen_ids:
            results.error("registry", f"Duplicate id '{item_id}' in registry.json")
        seen_ids.add(item_id)

        # Reject ids that aren't safe to embed in a filesystem path (path
        # traversal / absolute-path guard) before any path is constructed
        # from it below.
        if not is_safe_registry_id(item_id):
            results.error("registry",
                         f"Registry entry id '{item_id}' contains characters "
                         f"other than letters, digits, '_' and '-'")
            continue

        # File existence check based on type
        expected = expected_registry_paths(item_id, item_type)
        if item_type == "dashboard":
            if not os.path.isfile(os.path.join(base, expected[0])):
                results.error("registry",
                             f"Registry entry '{item_id}' (dashboard) has no file at "
                             f"dashboards/{item_id}/dashboard.json")
        elif item_type == "card-preset":
            if not any(os.path.isfile(os.path.join(base, c)) for c in expected):
                results.error("registry",
                             f"Registry entry '{item_id}' (card-preset) has no file in "
                             f"presets/ or card-presets/")
        elif item_type == "theme":
            if not os.path.isfile(os.path.join(base, expected[0])):
                results.error("registry",
                             f"Registry entry '{item_id}' (theme) has no file at "
                             f"themes/{item_id}.json")

        # downloadUrl path check
        url_path = registry_download_url_path(item.get("downloadUrl", ""))
        if url_path:
            safe_path = safe_repo_relative_path(base, url_path)
            if safe_path is None:
                results.error("registry",
                             f"Registry '{item_id}': downloadUrl path '{url_path}' "
                             f"escapes the repository root")
            elif not os.path.isfile(safe_path):
                results.error("registry",
                             f"Registry '{item_id}': downloadUrl path '{url_path}' "
                             f"does not match any file")

    results.ok("registry", f"Checked {len(entries)} registry entries, {len(seen_ids)} unique IDs")


def check_registry_sha256(base, results):
    """Validate every registry entry's ``sha256`` integrity field.

    Console's marketplace installer
    (``web/src/hooks/useMarketplace/actions.ts`` in kubestellar/console)
    refuses to install any item whose registry entry omits ``sha256``
    (``MissingIntegrityError``, raised before the download even starts)
    and verifies the downloaded payload against it after the fetch. That
    contract has been live since console #16844 (June 2026), but nothing
    on the marketplace side enforced or provided the field: all 77
    entries shipped without it, so every install click in production
    console failed with "Failed to install" while every gate stayed
    green — the render-smoke spec seeds post-install state directly and
    never calls ``installItem()``, and the e2e mock registry carries no
    ``sha256`` either.

    This check enforces the producer half of that contract at PR time:

    * every entry must carry a ``sha256`` field;
    * it must be a 64-char lowercase hex digest (the shape
      ``verifyIntegrity`` compares after ``toLowerCase().trim()``);
    * for SHA-pinned downloadUrls it must equal the SHA-256 of the
      working-tree file at the extracted path. For ``main``-tracking
      entries the working-tree file is what ``main`` serves, so the same
      comparison holds; only when the pinned blob and the working tree
      already disagree does this check defer to
      ``check_pinned_content``'s "re-pin or revert" error rather than
      double-reporting a hash mismatch.
    """
    data, err = load_json(os.path.join(base, "registry.json"))
    if err:
        return

    _HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
    checked = 0
    for item in get_registry_entries(data):
        item_id = item.get("id", "<no-id>")
        digest = item.get("sha256")
        if not isinstance(digest, str) or not _HEX64_RE.match(digest):
            results.error(
                "registry-sha256",
                f"Registry '{item_id}': missing or malformed sha256 field "
                f"(console refuses installs without a 64-hex sha256; see "
                f"CONTRIBUTING.md § Re-pinning the registry)",
            )
            continue

        url_path = registry_download_url_path(item.get("downloadUrl", ""))
        if not url_path:
            # A malformed downloadUrl is check_registry_consistency's
            # error; there is no file to hash here.
            continue
        safe_path = safe_repo_relative_path(base, url_path)
        if safe_path is None or not os.path.isfile(safe_path):
            # Path traversal / missing file: already reported by
            # check_registry_consistency.
            continue

        with open(safe_path, "rb") as f:
            actual = hashlib.sha256(f.read()).hexdigest()
        if actual != digest:
            results.error(
                "registry-sha256",
                f"Registry '{item_id}': sha256 does not match the working-tree "
                f"file '{url_path}' — refresh the hash alongside the re-pin",
            )
        else:
            checked += 1

    if checked:
        results.ok(
            "registry-sha256",
            f"{checked} registry entries carry a sha256 matching the "
            f"working-tree file",
        )


def get_all_marketplace_card_types(base):
    """Collect all card_type values referenced in marketplace JSON."""
    card_types = set()
    files = find_json_files(base, [*PRESET_DIRS, "dashboards/*/dashboard.json"])
    for f in files:
        data, err = load_json(f)
        if err:
            continue
        if "card_type" in data:
            card_types.add(data["card_type"])
        for card in data.get("cards", []):
            if "card_type" in card:
                card_types.add(card["card_type"])
    return card_types


def check_preset_metadata_consistency(base, results):
    """Tie a card preset's display name/description across its three sites.

    A card preset's user-visible name and description are maintained
    independently in three places (issue #1124):

    1. ``registry.json`` ``presets[].name``/``description`` -- what the
       console Marketplace tile renders (``item.name``/``item.description``).
    2. The preset file's ``title`` (and, when carried, ``description``) --
       what the installed card's header shows (console's install flow puts
       the payload's ``title`` on the new card).
    3. ``web/src/locales/en/cards.json`` ``<card_type>.title`` -- a third
       copy whose only consumer is the i18n gate's preset-only branch.

    Nothing compared the values: the registry-consistency arm checks file
    existence and downloadUrl paths, and the i18n arm checks only that *a*
    key exists. This check pins the first two sites together (name ==
    title; both-carried descriptions equal) and the third against the
    preset file (locale title == preset title), so the copies cannot drift
    apart silently. Fields that exist on only one side are out of scope:
    the 63 CNCF presets that carry a description only in ``registry.json``
    pass untouched, so the gate turns on without a bulk back-fill.
    """
    registry_data, err = load_json(os.path.join(base, "registry.json"))
    if err:
        # check_registry_consistency already reported the parse error.
        return

    cards_locale_path = os.path.join(
        base, "web", "src", "locales", "en", "cards.json"
    )
    cards_locale = {}
    if os.path.isfile(cards_locale_path):
        locale_data, locale_err = load_json(cards_locale_path)
        if not locale_err and isinstance(locale_data, dict):
            cards_locale = locale_data

    # Load every preset file once, keyed by registry id, so shared
    # card_types can be detected before the locale comparison.
    presets_by_id = {}
    titles_by_card_type = {}
    for item in registry_data.get("presets", []):
        item_id = item.get("id", "<no-id>")
        item_type = item.get("type", "")
        if item_type != "card-preset" or not isinstance(item_id, str):
            continue

        # Locate the preset file by the same path rules the
        # registry-consistency arm uses (presets/ then card-presets/).
        preset_path = None
        for rel in (os.path.join("presets", f"{item_id}.json"),
                    os.path.join("card-presets", f"{item_id}.json")):
            candidate = os.path.join(base, rel)
            if os.path.isfile(candidate):
                preset_path = candidate
                break
        if preset_path is None:
            # File existence is check_registry_consistency's finding.
            continue

        preset, preset_err = load_json(preset_path)
        if preset_err or not isinstance(preset, dict):
            # Parse errors are check_json_syntax's finding.
            continue

        presets_by_id[item_id] = preset
        card_type = preset.get("card_type")
        if isinstance(card_type, str):
            titles_by_card_type.setdefault(card_type, set()).add(
                preset.get("title")
            )

    checked = 0
    for item in registry_data.get("presets", []):
        item_id = item.get("id", "<no-id>")
        if item_id not in presets_by_id:
            continue

        preset = presets_by_id[item_id]
        checked += 1
        preset_title = preset.get("title")
        preset_desc = preset.get("description")

        # Site 1 vs site 2: the tile name must equal the installed card's
        # title (cilium shipped "Cilium Status" on the tile and "Cilium"
        # on the installed card).
        registry_name = item.get("name")
        if (isinstance(preset_title, str) and isinstance(registry_name, str)
                and preset_title != registry_name):
            results.error(
                "preset-metadata",
                f"Registry preset '{item_id}': name {registry_name!r} does "
                f"not match the preset file's title {preset_title!r} - the "
                f"marketplace tile and the installed card render different "
                f"names",
            )

        # Descriptions: compared only when BOTH sides carry one, so the
        # registry-only descriptions (63 CNCF presets) stay out of scope.
        registry_desc = item.get("description")
        if (isinstance(preset_desc, str) and preset_desc != ""
                and isinstance(registry_desc, str) and registry_desc != ""
                and preset_desc != registry_desc):
            results.error(
                "preset-metadata",
                f"Registry preset '{item_id}': registry description "
                f"{registry_desc[:60]!r}... does not match the preset "
                f"file's description {preset_desc[:60]!r}...",
            )

        # Site 3 vs site 2: the locale title must agree with the preset
        # file it mirrors (pod_issues shipped locale "Pod Issues" against
        # preset "Pod Health Monitor"). Only compared when the locale copy
        # exists AND the card_type maps to exactly one distinct preset
        # title: cluster_health and kubeflow_status are each shared by two
        # legitimately differently-titled presets (first-party recipe vs
        # CNCF catalog entry), and a card_type-keyed locale key cannot
        # mirror both; a missing locale copy is the i18n gate's finding.
        card_type = preset.get("card_type")
        if isinstance(card_type, str) and len(
            titles_by_card_type.get(card_type, set())
        ) == 1:
            locale_entry = cards_locale.get(card_type)
            if isinstance(locale_entry, dict):
                locale_title = locale_entry.get("title")
                if (isinstance(locale_title, str)
                        and isinstance(preset_title, str)
                        and locale_title != preset_title):
                    results.error(
                        "preset-metadata",
                        f"Registry preset '{item_id}': cards.json locale "
                        f"title {locale_title!r} for card_type "
                        f"{card_type!r} does not match the preset file's "
                        f"title {preset_title!r}",
                    )

    results.ok(
        "preset-metadata",
        f"Checked {checked} card-preset entries for name/description "
        f"consistency across registry, preset file, and cards.json locale",
    )
