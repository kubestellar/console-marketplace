"""Regression tests for parse_sub_registry_categories' anchor shapes.

The 2026-12-26 registry-drift incident (console-registry-drift.yml run
51913070179, red on the scheduled 07:05Z leg): console's #12240 registry
split declares each domain sub-registry's component map with a type
annotation, ``const components: Record<string, CardComponent> = {...}``,
while ``parse_sub_registry_categories`` anchored only on the literal
``components: {``. Every domain file parsed as zero (the live count read
5, all from quantum's legacy inline shape), and the moment console's
#26498 deleted the five legacy-shape split files the old anchor still
read, the daily drift check went red on a "live shrank below pinned"
verdict - while the pinned half only kept parsing because the fixture
tree still carried the dead files.

These tests pin BOTH anchor shapes against synthetic fixtures (the
conftest_cross_repo._make_console shape, applied to sub-registry files):
a domain file written in the typed form must contribute its types, and a
file written in the legacy inline form must keep contributing its own.
The golden-snapshot suite (test_ts_parsing_golden.py) pins the behavior
against the pinned console tree as a whole; this module pins the two
anchor shapes in isolation so a future anchor regression fails here with
a fixture that names the shape it lost, not a 51-type count diff.
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from scripts.validate_marketplace_lib import ts_parsing as tp  # noqa: E402

TYPED_DOMAIN_FILE = """\
import type { CardComponent } from './cardRegistry.types'

const FirstCard = () => import('./FirstCard')
const SecondCard = () => import('./SecondCard')

const components: Record<string, CardComponent> = {
  first_card_type: FirstCard,
  second_card_type: SecondCard,
}

export const exampleCardRegistry = {
  components,
  demoDataCards: new Set(['first_card_type']),
}
"""

# The pre-#12240 inline shape (still live in console's quantum domain at
# the time of the incident): the components map is an inline property of
# the exported category object.
LEGACY_INLINE_FILE = """\
export const legacyCardRegistry = {
  components: {
    legacy_card_type: () => import('./LegacyCard'),
  },
}
"""


@pytest.fixture()
def cards_dir(tmp_path):
    d = tmp_path / "web" / "src" / "components" / "cards"
    d.mkdir(parents=True)
    # The root registry file the parser skips (its own docstring names
    # the skip); present so the glob's skip branch is exercised too.
    (d / "cardRegistry.ts").write_text(
        "export const cardRegistry = Object.assign({});\n"
    )
    return d


def test_typed_domain_file_contributes_its_types(cards_dir):
    (cards_dir / "cardRegistry.example.ts").write_text(TYPED_DOMAIN_FILE)
    result = tp.parse_sub_registry_categories(str(cards_dir))
    assert result == {"first_card_type", "second_card_type"}


def test_legacy_inline_file_still_contributes_its_types(cards_dir):
    (cards_dir / "cardRegistry.legacy.ts").write_text(LEGACY_INLINE_FILE)
    result = tp.parse_sub_registry_categories(str(cards_dir))
    assert result == {"legacy_card_type"}


def test_both_shapes_together_union_without_duplicates(cards_dir):
    # The shape the incident found in the wild: typed domain files beside
    # a legacy inline file. The union must carry every file's types.
    (cards_dir / "cardRegistry.example.ts").write_text(TYPED_DOMAIN_FILE)
    (cards_dir / "cardRegistry.legacy.ts").write_text(LEGACY_INLINE_FILE)
    result = tp.parse_sub_registry_categories(str(cards_dir))
    assert result == {
        "first_card_type",
        "second_card_type",
        "legacy_card_type",
    }


def test_interface_field_anchor_does_not_win_over_typed_declaration(cards_dir):
    # The reason the typed anchor must be tried FIRST (the same comment
    # parse_card_registry's category loop carries): a file whose
    # interface declares a ``components`` field before the real typed
    # declaration must contribute the DECLARATION's keys, not treat the
    # interface's following brace as the block.
    src = """\
interface CardRegistryCategory {
  components: Record<string, CardComponent>
  demoDataCards: Set<string>
}

const components: Record<string, CardComponent> = {
  real_card_type: () => import('./RealCard'),
}

export const registry: CardRegistryCategory = { components }
"""
    (cards_dir / "cardRegistry.typed.ts").write_text(src)
    result = tp.parse_sub_registry_categories(str(cards_dir))
    assert "real_card_type" in result
    # The interface's own field list must not leak snake_case-looking
    # keys that only exist as type annotations. (The Record generic's
    # braces are empty of snake_case keys, so the strict assertion is
    # that exactly the declaration's keys are present.)
    assert result == {"real_card_type"}
