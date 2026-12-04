"""TypeScript/registry parsing helpers for the marketplace quality gate.

Extracted from scripts/validate_marketplace.py (see issue #670).
"""
import glob
import json
import os
import re


def load_json(path):
    """Load and parse a JSON file, return (data, error_msg)."""
    try:
        with open(path) as f:
            return json.load(f), None
    except json.JSONDecodeError as e:
        return None, f"Invalid JSON: {e}"
    except FileNotFoundError:
        return None, f"File not found: {path}"


def find_json_files(base, patterns):
    """Find all JSON files matching glob patterns relative to base."""
    files = []
    for pat in patterns:
        files.extend(glob.glob(os.path.join(base, pat), recursive=True))
    return sorted(set(files))


def _read_text_or_warn(path, results, on_error):
    """Read a file's full text, degrading to ``None`` instead of raising.

    Centralizes the open/except-OSError guard that this module's console
    TS parsers each need: a path can pass a caller's ``os.path.isfile``
    check and still fail to open — deleted/replaced between the check and
    the read (a TOCTOU race), or simply unreadable (permissions). That
    exact bug class was hand-patched at individual call sites four times
    (issues #956, #957, #962, #965) before this helper existed; use it for
    every new console-file read instead of re-adding another try/except.

    ``on_error(path, exc)`` is called to record a warning when the read
    fails; callers control the exact message so existing warning text
    (asserted on by name in tests) is unaffected by this refactor.
    """
    try:
        with open(path) as f:
            return f.read()
    except OSError as e:
        if results is not None:
            on_error(path, e)
        return None


def _extract_object_block(content, anchor):
    """Return the object literal body following anchor, handling nested braces."""
    anchor_idx = content.find(anchor)
    if anchor_idx == -1:
        return ""

    block_start = content.find("{", anchor_idx)
    if block_start == -1:
        return ""

    depth = 0
    for idx in range(block_start, len(content)):
        char = content[idx]
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return content[block_start + 1:idx]

    return ""


def parse_card_registry(registry_ts_path, results=None):
    """Extract card type keys from console card registry (main + category files).

    `results` is optional (callers that don't track findings can omit it),
    but when given, an unreadable `cardRegistry.*.ts` category file is
    recorded as a warning instead of raising — this walks the same
    `cardRegistry.*.ts` glob that `parse_sub_registry_categories` also
    protects (see issue #864), so a crash here would defeat that fix
    before it ever runs: `get_all_console_card_types` calls this function
    first, and an unhandled `OSError` would abort the whole quality gate
    instead of degrading to a recorded warning.

    `registry_ts_path` itself is read the same guarded way: every caller
    checks `os.path.isfile(registry_ts_path)` before calling this
    function, but that only rules out a missing file, not one that
    exists but is unreadable (permission error, or deleted/replaced
    between the `isfile` check and this `open` — a TOCTOU race). Without
    a guard here, that case raised an unhandled `OSError` straight out
    of `get_all_console_card_types`, crashing `check_card_type_existence`,
    `check_cncf_coverage`, and `generate_quality_table` — the same
    degrade-not-crash gap `_load_registry_maps` closed for the *other*
    `cardRegistry.ts` reads in `checks_console.py` (see issue #962).
    """
    def _warn_main(path, e):
        results.warn("card-type",
                    f"could not read console card registry at "
                    f"`{path}`: {e} — card types it defines "
                    f"may appear missing")

    content = _read_text_or_warn(registry_ts_path, results, _warn_main)
    if content is None:
        return set()

    registry_dir = os.path.dirname(registry_ts_path)
    card_types = set()

    # Parse inline types from the Object.assign({ ... }) call in cardRegistry.ts.
    inline_components = _extract_object_block(content, "Object.assign(")
    for match in re.finditer(r"(\w+)\s*:", inline_components):
        card_types.add(match.group(1))

    unified_match = re.search(r"_UNIFIED_ONLY_TYPES\s*=\s*\[(.*?)\]", content, re.DOTALL)
    if unified_match:
        for card_type in re.findall(r"['\"]([\w-]+)['\"]", unified_match.group(1)):
            card_types.add(card_type)

    category_pattern = os.path.join(registry_dir, "cardRegistry.*.ts")
    for category_file in sorted(glob.glob(category_pattern)):
        if os.path.basename(category_file) == "cardRegistry.types.ts":
            continue

        def _warn_category(path, e):
            results.warn("card-type",
                        f"could not read category file `{os.path.basename(path)}`: "
                        f"{e} — card types it defines may appear missing")

        category_content = _read_text_or_warn(category_file, results, _warn_category)
        if category_content is None:
            continue

        # Try "const components" first (handles `const components: Record<...> = {...}`)
        # then fall back to "components:" anchor for inline object patterns.
        # We must try `const components` first because `components:` can match
        # inside interface/type definitions (e.g., CardRegistryDomain) where the
        # next `{` belongs to an unrelated function body.
        components_block = _extract_object_block(category_content, "const components")
        if not components_block:
            components_block = _extract_object_block(category_content, "components:")
        for match in re.finditer(r"(\w+)\s*:", components_block):
            card_types.add(match.group(1))

    return card_types


def parse_card_descriptors(descriptors_ts_path, results=None):
    """Extract card type ids from the unified cardDescriptors.registry.ts.

    The console has migrated some cards from the legacy RAW_CARD_COMPONENTS
    map to a descriptor-based registry (CardDescriptor[]). Each descriptor
    entry is an object literal with an `id: '<type>'` field. Without
    reading this file, cards migrated to the descriptor system appear
    "not found in console registry" even though they are present.

    `results` is optional (callers that don't track findings can omit it),
    but when given, an unreadable descriptors file is recorded as a
    warning instead of raising: the `os.path.isfile` check below only
    rules out a missing file, not one that exists but is unreadable or is
    deleted/replaced between the check and the `open` (a TOCTOU race) —
    the same gap closed for the main registry read in `parse_card_registry`
    (see issue #965).
    """
    if not os.path.isfile(descriptors_ts_path):
        return set()

    def _warn_descriptors(path, e):
        results.warn("card-type",
                    f"could not read card descriptors registry at "
                    f"`{path}`: {e} — card types it defines may appear missing")

    content = _read_text_or_warn(descriptors_ts_path, results, _warn_descriptors)
    if content is None:
        return set()
    # Match `id: 'card_type',` or `id: "card_type",` — the descriptor
    # registry uses single-quoted string ids on their own line.
    return set(re.findall(r"^\s*id:\s*['\"]([\w-]+)['\"]\s*,", content, re.MULTILINE))


def parse_sub_registry_categories(cards_dir, results=None):
    """Extract card type keys from CardRegistryCategory sub-files.

    The console splits RAW_CARD_COMPONENTS across multiple category files
    (cardRegistry.cluster.ts, cardRegistry.security.ts, etc.).  Each file
    exports a CardRegistryCategory whose `components` object is keyed by
    snake_case card type.  Without scanning these files, every card defined
    in a sub-registry appears "not found" even though it is fully registered.

    `results` is optional (callers that don't track findings can omit it),
    but when given, an unreadable sub-registry file is recorded as a
    warning instead of being silently dropped — otherwise every card type
    it defines would spuriously fail the "not found in console registry"
    check with no trace of the real cause in the scan output.
    """
    card_types = set()
    for path in glob.glob(os.path.join(cards_dir, "cardRegistry.*.ts")):
        if os.path.basename(path) == "cardRegistry.ts":
            continue  # Skip the root registry file
        def _warn_subregistry(p, e):
            results.warn("card-type",
                        f"could not read sub-registry `{os.path.basename(p)}`: "
                        f"{e} — card types it defines may appear missing")

        content = _read_text_or_warn(path, results, _warn_subregistry)
        if content is None:
            continue

        # Locate the `components: {` block and extract snake_case card type keys.
        # Track brace depth so nested braces (e.g. safeLazy calls) are handled.
        start = content.find("components: {")
        if start == -1:
            continue
        start += len("components: {")
        depth = 1
        pos = start
        while pos < len(content) and depth > 0:
            if content[pos] == "{":
                depth += 1
            elif content[pos] == "}":
                depth -= 1
            pos += 1
        comp_block = content[start:pos - 1]

        # Card type keys are always snake_case (lowercase with at least one
        # underscore, e.g. `cluster_health`).  TypeScript identifiers in the
        # values are CamelCase (e.g. `ClusterHealth`) and are therefore
        # excluded by requiring at least one `_` in the matched token.
        for m in re.finditer(r"\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\s*:", comp_block):
            card_types.add(m.group(1))

    return card_types


# Console's published contract for "which card types exist": a checked-in,
# schema-versioned manifest generated from the real CARD_COMPONENTS map by
# kubestellar/console's cardRegistryManifest.ts (console PR #24351, step 2 of
# the console-marketplace#953 plan). Reading it replaces regex-parsing
# console's TypeScript internals; the fallback below covers console refs that
# predate the manifest.
CARD_MANIFEST_FILENAME = "card-registry-manifest.json"
CARD_MANIFEST_SCHEMA_VERSION = 1


def load_card_registry_manifest(manifest_path, results=None):
    """Read console's ``card-registry-manifest.json``.

    Returns the set of card type ids it lists, or ``None`` when the manifest
    is absent, unreadable, or not the schema version this validator knows
    how to read — callers treat ``None`` as "manifest unavailable, use the
    regex parsers" and record a warning naming the reason.
    """
    try:
        with open(manifest_path) as f:
            manifest = json.load(f)
    except FileNotFoundError:
        return None
    except (OSError, json.JSONDecodeError) as e:
        if results is not None:
            results.warn("card-type",
                        f"could not read console card-registry manifest at "
                        f"`{manifest_path}`: {e} — falling back to regex "
                        f"parsers")
        return None

    version = manifest.get("schemaVersion")
    if version != CARD_MANIFEST_SCHEMA_VERSION:
        if results is not None:
            results.warn("card-type",
                        f"console card-registry manifest at "
                        f"`{manifest_path}` has schemaVersion {version!r}, "
                        f"expected {CARD_MANIFEST_SCHEMA_VERSION} — falling "
                        f"back to regex parsers")
        return None

    card_types = manifest.get("cardTypes")
    if not isinstance(card_types, list) or not all(
        isinstance(ct, str) for ct in card_types
    ):
        if results is not None:
            results.warn("card-type",
                        f"console card-registry manifest at "
                        f"`{manifest_path}` has no valid 'cardTypes' array — "
                        f"falling back to regex parsers")
        return None

    return set(card_types)


def _card_manifest_path(cards_dir):
    """Default manifest location inside a console checkout (beside
    ``cardRegistry.ts``), overridable via ``CONSOLE_CARD_MANIFEST_PATH``
    (absolute, or relative to the console checkout's repo root)."""
    override = os.environ.get("CONSOLE_CARD_MANIFEST_PATH")
    if override:
        if os.path.isabs(override):
            return override
        # cards_dir is <console>/web/src/components/cards; the console root
        # is four levels up from it.
        console_root = os.path.abspath(
            os.path.join(cards_dir, "..", "..", "..", "..")
        )
        return os.path.join(console_root, override)
    return os.path.join(cards_dir, CARD_MANIFEST_FILENAME)


def get_all_console_card_types(cards_dir, results=None):
    """Collect every registered card type from the console card registry.

    Prefers console's published ``card-registry-manifest.json`` (a stable,
    schema-versioned contract; see :data:`CARD_MANIFEST_FILENAME`) when it is
    present and readable, and falls back to merging the three regex-parsed
    sources it replaced when it is not, so that cards are found regardless
    of which registration mechanism the console checkout uses:
      1. RAW_CARD_COMPONENTS block in cardRegistry.ts (legacy static map)
      2. CardDescriptor ids in cardDescriptors.registry.ts
      3. CardRegistryCategory components in cardRegistry.*.ts sub-files

    `results` is forwarded to the manifest loader and the descriptor and
    sub-registry parsers so an unreadable file is recorded as a warning
    rather than silently dropped or crashing; omit it for callers that
    don't track findings.
    """
    manifest_types = load_card_registry_manifest(
        _card_manifest_path(cards_dir), results=results
    )
    if manifest_types is not None:
        return manifest_types

    registry_ts = os.path.join(cards_dir, "cardRegistry.ts")
    descriptors_ts = os.path.join(cards_dir, "cardDescriptors.registry.ts")
    types = set()
    if os.path.isfile(registry_ts):
        types |= parse_card_registry(registry_ts, results=results)
    if os.path.isfile(descriptors_ts):
        types |= parse_card_descriptors(descriptors_ts, results=results)
    types |= parse_sub_registry_categories(cards_dir, results=results)
    return types


def parse_lazy_imports(registry_ts_path):
    """Map ComponentName -> import path from lazy() calls."""
    with open(registry_ts_path) as f:
        content = f.read()

    imports = {}
    for line in content.split("\n"):
        m = re.match(r"const (\w+)\s*=\s*lazy\(\(\)\s*=>\s*import\(['\"]\.\/([^'\"]+)['\"]\)", line)
        if m:
            imports[m.group(1)] = m.group(2)
        # Also handle bundle patterns: lazy(() => _bundle.then(...))
        m2 = re.match(r"const (\w+)\s*=\s*lazy\(\(\)\s*=>\s*_(\w+)Bundle\.then\(", line)
        if m2:
            # These use shared bundles — need the barrel import path
            pass  # Handled by bundle mapping below

    # Parse bundle imports: const _deployBundle = import('./deploy-bundle')
    bundles = {}
    for line in content.split("\n"):
        m = re.match(r"const _(\w+)\s*=\s*import\(['\"]\.\/([^'\"]+)['\"]\)", line)
        if m:
            bundles[m.group(1)] = m.group(2)

    # Map bundle component names to bundle paths
    for line in content.split("\n"):
        m = re.match(r"const (\w+)\s*=\s*lazy\(\(\)\s*=>\s*_(\w+)\.then\(", line)
        if m:
            comp_name = m.group(1)
            bundle_var = m.group(2)
            # Strip "Bundle" suffix if present
            bundle_key = bundle_var.replace("Bundle", "")
            if bundle_key in bundles:
                imports[comp_name] = bundles[bundle_key]

    return imports


def parse_card_type_to_component(registry_ts_path):
    """Map card_type -> ComponentName from RAW_CARD_COMPONENTS."""
    with open(registry_ts_path) as f:
        content = f.read()

    mapping = {}
    in_block = False
    for line in content.split("\n"):
        if "RAW_CARD_COMPONENTS" in line and "{" in line:
            in_block = True
            continue
        if in_block and line.strip() == "}":
            break
        if in_block:
            stripped = line.strip()
            if stripped.startswith("//"):
                continue
            m = re.match(r"\s+(\w+):\s*(\w+)", line)
            if m:
                mapping[m.group(1)] = m.group(2)

    return mapping
