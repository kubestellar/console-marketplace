// Guards the tsconfig.marketplace.json copy against console's pinned
// source (issue #1429): the file is a self-contained copy of
// kubestellar/console's web/tsconfig.json compilerOptions (its own header
// comment says "Keep in sync with console's web/tsconfig.json if its
// compilerOptions change"), but nothing enforced the contract - the
// typecheck CI job runs tsc --noEmit against the marketplace copy without
// comparing the two, and the pytest job that runs the drift suites has no
// console checkout at all. So a console strictness change (a new
// noImplicit* flag, a target/lib bump) landed in console's build and
// silently did NOT land here - the same hand-synced-cross-repo-copy drift
// class as #991 (local test stubs drifting behind real console prop
// types).
//
// The pin shape is the repo's established pattern for cross-repo sources
// without a live checkout (tests/fixtures/console_registry_snapshot/,
// established for #953, held together by tests/test_console_pin_consistency.py):
// a verbatim snapshot of console's web/tsconfig.json at the shared pin
// SHA, compared against the copy. Both directions fail:
//   - a pin bump whose snapshot regen is not mirrored into
//     tsconfig.marketplace.json (the stale-copy direction: marketplace
//     keeps compiling under the old looser options);
//   - a hand edit to tsconfig.marketplace.json with no console change
//     (the fork direction: the copy silently forks from the pinned
//     source).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const marketText = readFileSync(new URL('../tsconfig.marketplace.json', import.meta.url), 'utf8');
const snapshotText = readFileSync(
  new URL('../tests/fixtures/console_tsconfig_snapshot/tsconfig.json', import.meta.url),
  'utf8',
);
const snapshotReadme = readFileSync(
  new URL('../tests/fixtures/console_tsconfig_snapshot/README.md', import.meta.url),
  'utf8',
);
const actionYml = readFileSync(
  new URL('../.github/actions/checkout-console-pin/action.yml', import.meta.url),
  'utf8',
);

const market = JSON.parse(marketText);
const snapshot = JSON.parse(snapshotText);
const marketOptions = market.compilerOptions ?? {};
const snapshotOptions = snapshot.compilerOptions ?? {};

// The two known structural key-set differences, each with its reason (the
// issue's measured drift: zero value differences, two structural keys).
// A key leaving this allowlist is fine (its direction is then guarded like
// every shared key); a key JOINING it must carry a reason here or the
// allowlist assertion below fails, so the list cannot quietly grow to
// swallow real drift.
const MARKETPLACE_ONLY_KEYS = new Set([
  // This repo has no web/package.json, so tsc cannot discover @types/node
  // relative to the config; the copy points at console's installed types
  // through the sibling-checkout symlink CONTRIBUTING documents.
  'typeRoots',
]);
const SNAPSHOT_ONLY_KEYS = new Set([
  // Console's own path aliases (@/*, echarts-for-react) resolve inside
  // console's tree; the marketplace copy typechecks only web/src files
  // whose imports resolve through those aliases in the console checkout,
  // so the alias map itself is not part of the copied contract.
  'paths',
]);

// ── The provenance arm: the snapshot is pinned at the shared pin SHA ──

test('the snapshot README and the checkout-console-pin action name the same SHA', () => {
  // The same three-sites-agree shape tests/test_console_pin_consistency.py
  // holds for the registry snapshot: a snapshot whose provenance SHA
  // diverges from the action pin stops pinning what CI actually checks
  // out (#953's failure mode).
  const shas = [...snapshotReadme.matchAll(/\b([0-9a-f]{40})\b/g)].map((m) => m[1]);
  assert.ok(
    shas.length > 0,
    'the tsconfig snapshot README no longer records a pin SHA in its provenance code block',
  );
  assert.equal(
    new Set(shas).size,
    1,
    `the tsconfig snapshot README records multiple distinct SHAs (${shas}): the provenance block is internally inconsistent`,
  );
  const refMatch = actionYml.match(/^\s*ref:\s*([0-9a-f]{40})\s*#/m);
  assert.ok(refMatch, 'checkout-console-pin/action.yml no longer carries a pinned ref SHA');
  assert.equal(
    shas[0],
    refMatch[1],
    `the tsconfig snapshot README's pin (${shas[0].slice(0, 12)}) does not match checkout-console-pin/action.yml's ref (${refMatch[1].slice(0, 12)}): regenerate the snapshot (README § Regenerating) together with the pin bump, in the same PR`,
  );
});

// ── The drift gate: every shared key's value must be identical ──

test('every compilerOptions key the two configs share carries the same value', () => {
  const failures = [];
  for (const key of Object.keys(snapshotOptions)) {
    if (SNAPSHOT_ONLY_KEYS.has(key)) continue;
    const expected = JSON.stringify(snapshotOptions[key]);
    const actual = JSON.stringify(marketOptions[key]);
    if (expected !== actual) {
      failures.push(
        `'${key}': snapshot (console pin) has ${expected}, tsconfig.marketplace.json has ${actual === undefined ? '<absent>' : actual}`,
      );
    }
  }
  assert.deepEqual(
    failures,
    [],
    `tsconfig.marketplace.json drifted from console's pinned web/tsconfig.json (the header's keep-in-sync contract):\n  ${failures.join('\n  ')}\nUpdate the copy together with the pin bump (see tests/fixtures/console_tsconfig_snapshot/README.md § Regenerating), or update the snapshot if console genuinely changed (CONTRIBUTING.md § Bumping the console pin).`,
  );
});

test('every marketplace-only compilerOptions key is on the documented allowlist', () => {
  // The fork direction: a key that exists ONLY in the marketplace copy is
  // either a documented structural key or a fork from the pinned source.
  // A new one must join MARKETPLACE_ONLY_KEYS with a reason in the same
  // PR or this fails naming it.
  const undocumented = Object.keys(marketOptions).filter(
    (key) => !(key in snapshotOptions) && !MARKETPLACE_ONLY_KEYS.has(key),
  );
  assert.deepEqual(
    undocumented,
    [],
    `tsconfig.marketplace.json carries compilerOptions keys console's pinned web/tsconfig.json does not (${undocumented.join(', ')}): either revert them or document them on this suite's MARKETPLACE_ONLY_KEYS allowlist with a reason (issue #1429)`,
  );
});

test('every snapshot-only compilerOptions key is on the documented allowlist', () => {
  // The stale-copy direction: a key that exists ONLY in the pinned console
  // source is a console option the copy dropped (or never picked up on
  // the last pin bump) - exactly the silent-divergence the issue filed.
  // A new one must join SNAPSHOT_ONLY_KEYS with a reason, or better, be
  // copied into tsconfig.marketplace.json.
  const dropped = Object.keys(snapshotOptions).filter(
    (key) => !(key in marketOptions) && !SNAPSHOT_ONLY_KEYS.has(key),
  );
  assert.deepEqual(
    dropped,
    [],
    `console's pinned web/tsconfig.json carries compilerOptions keys tsconfig.marketplace.json dropped (${dropped.join(', ')}): copy them into the marketplace copy or document them on this suite's SNAPSHOT_ONLY_KEYS allowlist with a reason (issue #1429)`,
  );
});

// ── The allowlist cannot quietly grow ──

test('every allowlisted marketplace-only key exists only in the marketplace copy', () => {
  // A stale allowlist entry (the key later copied from console) is dead
  // weight that hides nothing today but teaches the wrong lesson; keep
  // the two sets exact.
  for (const key of MARKETPLACE_ONLY_KEYS) {
    assert.ok(
      !(key in snapshotOptions),
      `'${key}' is allowlisted as marketplace-only but the pinned console tsconfig also carries it: the allowlist entry is stale, remove it`,
    );
  }
});

test('every allowlisted snapshot-only key exists only in the snapshot', () => {
  for (const key of SNAPSHOT_ONLY_KEYS) {
    assert.ok(
      !(key in marketOptions),
      `'${key}' is allowlisted as snapshot-only but tsconfig.marketplace.json also carries it: the allowlist entry is stale, remove it`,
    );
  }
});

// ── The copy's own contract: the header must keep naming the sync rule ──

test('tsconfig.marketplace.json keeps its keep-in-sync header', () => {
  // The header comment IS the contract this suite enforces; if it is
  // dropped the next reader has no reason to believe the copy is one, and
  // the suite looks like an unmotivated pin.
  assert.match(
    marketText,
    /Keep in sync with console's web\/tsconfig\.json/,
    "tsconfig.marketplace.json lost its keep-in-sync header comment; the copy's contract is now undocumented",
  );
});
