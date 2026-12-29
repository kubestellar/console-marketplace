// Guards CONTRIBUTING.md's "Seeding a help-wanted entry" example citation
// against graduation drift (PR #1563's review follow-up): the section's
// first bullet said "see `presets/cncf-kubeedge.json` for a live example",
// but #1563 graduated the fourth help-wanted generation — dropping the
// `_placeholder`/`_help_wanted` blocks from all three seeded presets — so
// the cited file no longer carried the block the doc cites it for, and the
// doc taught a reader to copy from a preset that cannot exist in that
// state. The same promise goes stale at EVERY graduation (each generation's
// "live example" is exactly the preset the next graduation strips), which
// is why this pin reads the tree rather than naming one preset.
//
// The fix the pin lands with points the section at the fourth generation's
// seed commit (047b90d, the #1494 option-A re-seed) instead of a live file,
// because a seed commit's diff is the one stable carrier of the shape.
//
// Both directions, the same shape every doc-drift pin in this family
// carries (readme-inventory-counts-drift, funnel-checked-count-drift):
//
//   1. the doc side: the seeding bullet must cite the seed commit
//      (047b90d) and must NOT promise a "live example" preset — the phrase
//      "for a live example" is exactly the promise graduation breaks;
//   2. the tree side: if the doc ever names a preset file as carrying the
//      `_placeholder` block, that file must actually carry it (a
//      graduated/re-flagged preset makes the doc wrong, not the tree).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const contributing = readFileSync(
  new URL('../CONTRIBUTING.md', import.meta.url),
  'utf8',
);

const SEED_COMMIT = '047b90d';

// Locate the "Seeding a help-wanted entry" section and its first bullet.
const seedHeader = contributing.indexOf('### Seeding a help-wanted entry');
assert.ok(seedHeader !== -1, 'CONTRIBUTING.md must keep the seeding section header');
const seedSectionEnd = contributing.indexOf('###', seedHeader + 1);
const seedSection = contributing.slice(seedHeader, seedSectionEnd === -1 ? undefined : seedSectionEnd);
const presetBullet = seedSection.split('\n').find((l) => l.includes('**The preset file**'));
assert.ok(presetBullet !== undefined || seedSection.includes('**The preset file**'),
  'the seeding section must keep its preset-file bullet');

test('the seeding section cites the seed commit, not a graduated preset', () => {
  assert.ok(
    seedSection.includes(SEED_COMMIT),
    `the seeding section must cite the seed commit ${SEED_COMMIT} as the shape reference`,
  );
  assert.ok(
    !seedSection.includes('for a live example'),
    'the seeding section must not promise a "live example" preset — every live placeholder graduates',
  );
});

test('any preset the seeding section names as carrying the placeholder block actually carries it', () => {
  // Re-read CONTRIBUTING.md's seed section for any presets/<file>.json mention
  // and require each named file to carry the _placeholder block it is cited for.
  const named = [...seedSection.matchAll(/`presets\/([a-z0-9-]+\.json)`/g)].map((m) => m[1]);
  for (const name of named) {
    let preset;
    try {
      preset = readFileSync(new URL(`../presets/${name}`, import.meta.url), 'utf8');
    } catch {
      // A renamed/deleted preset is a different drift; the citation arm above
      // owns commit references, so only files that exist are checked here.
      continue;
    }
    assert.ok(
      preset.includes('"_placeholder"'),
      `presets/${name} is named in the seeding section but no longer carries the _placeholder block — re-point the section at a seed commit instead`,
    );
  }
});
