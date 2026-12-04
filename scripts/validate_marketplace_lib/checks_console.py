"""Console cross-repo consistency checks for the marketplace quality gate.

Extracted from scripts/validate_marketplace.py (see issue #670).

The ``check_demo_data`` / ``check_is_demo_data_wiring`` /
``check_consecutive_failures`` trio and its ``_load_registry_maps`` /
``_check_component_wiring`` helpers were removed per the maintainer
decision on issue #1077 (Option B, 2026-12-04): all three gated every
card type on ``parse_card_type_to_component``/``parse_lazy_imports``,
which parse a ``RAW_CARD_COMPONENTS``/``lazy()`` registry format
console deleted before 2026-10-01, so the checks emitted zero findings
while appearing green for two months. Their invariants are re-homed
console-side, against console's own registry and manifest, rather than
kept as a cross-repo regex parse of console source.
"""
import glob
import os
import re

from .checks_schema import get_all_marketplace_card_types
from .ts_parsing import get_all_console_card_types, load_json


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

    known = set()
    for ct in sorted(marketplace_types):
        if ct in console_types:
            results.ok("card-type", f"`{ct}` exists in console registry")
            known.add(ct)
        elif ct.endswith("_status"):
            # CNCF dynamic card pattern — placeholder awaiting dedicated implementation
            results.ok("card-type",
                        f"`{ct}` recognized as CNCF dynamic card placeholder")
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
        # Check for the card_type as a key or prefix
        has_key = any(k == ct or k.startswith(f"{ct}.") or k.startswith(f"{ct}_")
                      for k in all_keys)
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
