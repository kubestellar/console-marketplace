"""Console cross-repo consistency checks for the marketplace quality gate.

Extracted from scripts/validate_marketplace.py (see issue #670).
"""
import glob
import os
import re

from .checks_schema import PRESET_DIRS, get_all_marketplace_card_types
from .ts_parsing import (
    find_json_files,
    get_all_console_card_types,
    load_json,
)


def _marketplace_placeholder_card_types(base):
    """Card types carried by a preset that declares ``_placeholder: true``.

    The ``_status`` suffix fallback in ``check_card_type_existence`` exists
    for the CNCF dynamic-card pattern ("placeholder awaiting dedicated
    implementation"), but post-#1078 the manifest read already tells the
    gate whether a type is registered in console. This helper answers the
    complementary half: which unregistered types have actually declared
    themselves placeholders, so the fallback can stop passing abandoned
    presets with the same message as self-declared ones (#1093).
    """
    placeholders = set()
    for f in find_json_files(base, PRESET_DIRS):
        data, err = load_json(f)
        if err or not isinstance(data, dict):
            continue
        if data.get("_placeholder") is True and "card_type" in data:
            placeholders.add(data["card_type"])
    return placeholders


def _marketplace_local_card_dirs(base, card_types):
    """Subset of ``card_types`` with a marketplace-local component directory.

    A card type that console does not register can still render in this
    repo's component library (``web/src/components/cards/<card_type>/``) —
    those are local implementations, not placeholders, and the fallback
    keeps passing them.
    """
    local = set()
    for ct in card_types:
        comp_dir = os.path.join(base, "web/src/components/cards", ct)
        if os.path.isdir(comp_dir):
            local.add(ct)
    return local


# Mirrors T_CALL_RE in web/src/test/cardI18nKeys.test.ts (issue #1063): a
# static t('ns.key') call. Template-literal calls are not statically
# resolvable and are intentionally skipped, same as the test.
_T_CALL_RE = re.compile(r"\bt\(\s*['\"]([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)['\"]")


def _card_t_namespaces(comp_dir):
    """CamelCase i18n namespaces a card component actually renders through.

    Components in this repo render translations via camelCase namespaces
    (``t('corednsStatus.noResults')``) while the registry ``card_type`` is
    snake_case (``coredns_status``). The i18n gate historically checked only
    the card_type spelling, so cards.json grew snake_case twins that nothing
    reads (issue #1102). This extracts the namespaces the component really
    uses, from the same static-literal shape the TS regression test reads.
    """
    namespaces = set()
    for root, _dirs, files in os.walk(comp_dir):
        for f in files:
            if not f.endswith((".ts", ".tsx")) or ".test." in f or ".spec." in f:
                continue
            try:
                source = open(os.path.join(root, f), encoding="utf-8").read()
            except OSError:
                continue
            for match in _T_CALL_RE.finditer(source):
                # `t('common:common.failed')`-style explicit namespace
                # prefixes cannot match _T_CALL_RE: ':' is outside its
                # character classes, so such calls resolve against
                # console's shared bundles and never reach here (the same
                # effect as the TS test's colon exclusion).
                namespaces.add(match.group(1).split(".")[0])
    return namespaces


def check_card_type_existence(base, console_path, results):
    """Check that marketplace card_types exist in console's card registry."""
    registry_ts = os.path.join(console_path, "web/src/components/cards/cardRegistry.ts")
    cards_dir = os.path.join(console_path, "web/src/components/cards")
    if not os.path.isfile(registry_ts):
        results.error("card-type", f"Console card registry not found at {registry_ts}")
        return set()

    # Merge all registry sources: legacy RAW_CARD_COMPONENTS, descriptor-based
    # registry, and the newer CardRegistryCategory sub-files.
    console_types = get_all_console_card_types(cards_dir, results=results)
    marketplace_types = get_all_marketplace_card_types(base)

    # Classification inputs for the _status fallback (#1093): a preset that
    # declares itself a placeholder, or a marketplace-local component
    # directory, is a recognized dynamic-card pattern; anything else is an
    # unimplemented type the fallback used to wave through as "placeholder".
    placeholder_types = _marketplace_placeholder_card_types(base)
    local_types = _marketplace_local_card_dirs(base, marketplace_types)

    known = set()
    for ct in sorted(marketplace_types):
        if ct in console_types:
            results.ok("card-type", f"`{ct}` exists in console registry")
            known.add(ct)
        elif ct.endswith("_status"):
            if ct in placeholder_types or ct in local_types:
                # CNCF dynamic card pattern — placeholder awaiting dedicated
                # implementation, self-declared via ``_placeholder: true``
                # (#499) or carried by a marketplace-local component.
                results.ok("card-type",
                            f"`{ct}` recognized as CNCF dynamic card placeholder")
                known.add(ct)
            else:
                # Warn, not error: the fallback exists deliberately for the
                # dynamic-card pattern, so a registered-or-declared type must
                # keep passing; but an unregistered type with no placeholder
                # flag and no local component renders as a permanently empty
                # card with no banner in the marketplace UI (#1093).
                results.warn("card-type",
                             f"`{ct}` is not registered in the console card "
                             f"registry, carries no `_placeholder` flag, and "
                             f"has no marketplace-local component — it will "
                             f"render as an empty card; flag it as a "
                             f"placeholder, implement it locally, or drop it")
                known.add(ct)
        else:
            results.error("card-type",
                         f"`{ct}` not found in console registry (not a recognized card type)")

    return known


def check_i18n_keys(base, console_path, known_types, results):
    """Check that marketplace card_types have i18n translation keys."""
    cards_json_path = os.path.join(console_path, "web/src/locales/en/cards.json")
    marketplace_cards_json_path = os.path.join(base, "web/src/locales/en/cards.json")

    if not os.path.isfile(cards_json_path) and not os.path.isfile(marketplace_cards_json_path):
        results.warn("i18n", "Console cards.json not found — skipping i18n check")
        return

    # Flatten keys — cards.json may be nested
    all_keys = set()

    def flatten(obj, prefix=""):
        if isinstance(obj, dict):
            for k, v in obj.items():
                flatten(v, f"{prefix}{k}." if prefix else f"{k}.")
        else:
            all_keys.add(prefix.rstrip("."))

    def load_keys_from(path):
        data, err = load_json(path)
        if err:
            results.warn("i18n", f"Failed to parse {os.path.basename(path)}: {err}")
            return
        flatten(data)
        if isinstance(data, dict):
            all_keys.update(data.keys())

    if os.path.isfile(cards_json_path):
        load_keys_from(cards_json_path)

    # Also merge marketplace-local translations so marketplace repo can
    # self-document i18n keys without requiring console changes
    if os.path.isfile(marketplace_cards_json_path):
        load_keys_from(marketplace_cards_json_path)

    for ct in sorted(known_types):
        # Component directories are mostly the card_type verbatim
        # (coredns_status) but at least one predates that convention
        # (buildpacks_status vs buildpacks-status), so try the kebab-case
        # spelling too.
        comp_dir = os.path.join(base, "web/src/components/cards", ct)
        if not os.path.isdir(comp_dir):
            kebab = os.path.join(
                base, "web/src/components/cards", ct.replace("_", "-")
            )
            if os.path.isdir(kebab):
                comp_dir = kebab
        if os.path.isdir(comp_dir):
            # This card has a marketplace-local component: check the
            # camelCase namespaces it actually renders through (issue #1102).
            # The card_type-prefix rule alone would pass on an unread
            # snake_case twin while the real namespace is missing - exactly
            # the #1063 bug class this gate arm exists to catch.
            namespaces = _card_t_namespaces(comp_dir)
            if not namespaces:
                # No statically-resolvable t() calls (template-literal-only
                # component): fall back to the card_type rule rather than
                # warn on nothing.
                namespaces = {ct}
            for ns in sorted(namespaces):
                if not any(k == ns or k.startswith(f"{ns}.") for k in all_keys):
                    results.warn(
                        "i18n",
                        f"`{ct}` renders through namespace `{ns}` with no "
                        f"translation keys in cards.json",
                    )
        else:
            # Preset-only card (no local component): the snake_case
            # card_type spelling is the only convention available.
            has_key = any(
                k == ct or k.startswith(f"{ct}.") or k.startswith(f"{ct}_")
                for k in all_keys
            )
            if not has_key:
                results.warn("i18n", f"`{ct}` has no translation keys in cards.json")


def check_cors_proxy(base, console_path, known_types, results):
    """Check that marketplace hooks don't make direct external fetch calls."""
    # Only scan the marketplace's own hooks directory; the console repo is an
    # external dependency with its own CI/QA and is outside marketplace control.
    scan_roots = []

    marketplace_hooks = os.path.join(base, "web/src/hooks")
    if os.path.isdir(marketplace_hooks):
        scan_roots.append((marketplace_hooks, base))

    if not scan_roots:
        results.warn("cors", "No hooks directory found — skipping CORS check")
        return

    # Check for direct external fetch (not through proxy)
    patterns = [
        r"""fetch\(\s*['"`]https?://(?!localhost|127\.0\.0\.1)""",
        r"""axios\.\w+\(\s*['"`]https?://(?!localhost|127\.0\.0\.1)""",
    ]

    for hooks_dir, rel_root in scan_roots:
        hook_files = glob.glob(os.path.join(hooks_dir, "**/*.ts"), recursive=True) + \
                     glob.glob(os.path.join(hooks_dir, "**/*.tsx"), recursive=True)

        for hf in hook_files:
            rel = os.path.relpath(hf, rel_root)
            try:
                with open(hf) as f:
                    content = f.read()
            except Exception as e:
                results.warn("cors", f"could not read `{rel}`: {e}")
                continue

            for pat in patterns:
                matches = re.findall(pat, content)
                if matches:
                    results.warn("cors",
                                f"`{rel}` contains direct external fetch — "
                                f"should use backend proxy `/api/proxy/`")
