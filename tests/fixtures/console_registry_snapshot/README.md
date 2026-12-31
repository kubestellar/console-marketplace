# Console registry golden snapshot

These `cardRegistry*.ts` / `cardDescriptors.registry.ts` /
`card-registry-manifest.json` files are a verbatim
copy of `kubestellar/console`'s `web/src/components/cards/` directory at the
commit pinned in `.github/actions/checkout-console-pin/action.yml`:

```
766b1be9575acc7bba450dc46e8cf0b92eeda5d5
```

`expected.json` records what `scripts/validate_marketplace_lib/ts_parsing.py`'s
`parse_card_registry`, `parse_sub_registry_categories`, and
`parse_card_descriptors` return when pointed at this exact snapshot, plus the
`cardTypes` list of the pin's `card-registry-manifest.json` under
`manifest_card_types`.

## Why this exists

See [kubestellar/console-marketplace#953](https://github.com/kubestellar/console-marketplace/issues/953):
these three functions reverse-engineer console's internal TypeScript source
with regex/brace-matching rather than reading a published contract. Before
any refactor toward a real interface (a generated manifest, a real TS
parser, or a scheduled drift check against console's live `main`), this
snapshot pins today's regex behaviour against real source so a refactor that
accidentally changes the result set fails a test instead of silently
degrading the "card type registered" check.

The manifest copy and the `manifest_card_types` record exist because the
quality gate no longer classifies through the regex parsers: since the
2026-12-12 pin shipped console's `card-registry-manifest.json`,
`get_all_console_card_types` reads the manifest first and keeps the regex
parsers only as a pre-manifest fallback. Console's `makeUnifiedEntry`
registrations are invisible to the regex anchors (19 types at the 2026-12-30
pin, `node_status` among them), so a snapshot that records only the regex
lists classifies presets against a narrower set than the gate renders
against. `tests/repo_paths.py`'s `snapshot_console_types()` prefers
`manifest_card_types` for exactly the classification the gate performs, and
`tests/test_snapshot_classification_contract.py` pins the two sources to
that contract.

## Regenerating

Only regenerate this snapshot when intentionally re-pinning to a newer
console commit (i.e. together with a bump of
`.github/actions/checkout-console-pin/action.yml`'s `ref`). Regenerating it
for any other reason defeats its purpose as a pinned baseline.

```bash
# from the repo root, with a local checkout of console at the new pin:
rm -f tests/fixtures/console_registry_snapshot/web/src/components/cards/cardRegistry*.ts
rm -f tests/fixtures/console_registry_snapshot/web/src/components/cards/cardDescriptors.registry.ts
rm -f tests/fixtures/console_registry_snapshot/web/src/components/cards/card-registry-manifest.json
cp <console>/web/src/components/cards/cardRegistry*.ts \
   <console>/web/src/components/cards/cardDescriptors.registry.ts \
   <console>/web/src/components/cards/card-registry-manifest.json \
   tests/fixtures/console_registry_snapshot/web/src/components/cards/

python3 - <<'PY'
import json, sys
sys.path.insert(0, "scripts")
from validate_marketplace_lib import ts_parsing as tp

cards_dir = "tests/fixtures/console_registry_snapshot/web/src/components/cards"
manifest = json.load(open(cards_dir + "/card-registry-manifest.json"))
expected = {
    "console_pin": "<new-pin-sha>",
    "manifest_card_types": sorted(manifest["cardTypes"]),
    "parse_card_registry": sorted(tp.parse_card_registry(cards_dir + "/cardRegistry.ts")),
    "parse_sub_registry_categories": sorted(tp.parse_sub_registry_categories(cards_dir)),
    "parse_card_descriptors": sorted(tp.parse_card_descriptors(cards_dir + "/cardDescriptors.registry.ts")),
}
with open("tests/fixtures/console_registry_snapshot/expected.json", "w") as f:
    json.dump(expected, f, indent=2, sort_keys=True)
    f.write("\n")
PY
```

Then update the pin SHA in this README and re-run
`pytest tests/test_ts_parsing_golden.py tests/test_snapshot_classification_contract.py`
to confirm they pass. If console's manifest ever stops shipping at the pin,
copying it fails loudly rather than silently: leave the `rm`/`cp` pair in and
let the pipeline report the missing file, because a snapshot without the
manifest degrades every classification test back to the regex union.
