// The mode-registry derivation gate (issue #1379, Option A as ruled):
// scripts/startup_failure_patrol.sh's dispatch is its public contract
// (`startup_failure_patrol.sh <mode>`), so every new detector lands as one
// more `case` arm in the same file plus one more name in the unknown-mode
// error string plus one more invocation section in the flat suite - three
// lockstep sites per landing, none derived from the others. The suite's own
// unknown-mode assertions are spot-checks (5 of 13 names at the time of
// filing), so a 14th case arm that forgets its error-string name passes
// every existing test: dispatchable and invisible. That is the exact gap
// that orphaned the split in the kubestellar-mcp sibling (its #1611 fold
// closed via #1612 without the split landing) and let this repository's
// copy reach 13 modes / 2295 lines with nothing in CI bounding any
// lockstep dimension.
//
// This suite derives the arm set from the script's own text and holds the
// other two lockstep sites to it in BOTH directions (the
// scheduled-workflow-failure-signal-drift shape, issue #1200): a mode
// missing from the error string fails here, a name with no case arm fails
// here, and a mode the flat suite never invokes fails here. The next mode
// landing costs one arm, one name, one section - and this gate fails the
// PR if any of the three is missed.
//
// The per-mode file split itself (scripts/patrol-modes/, the 12 literal
// drift-suite anchors re-pointed, the flat suite split with the harness
// taught recursive discovery) is the follow-up the same ruling records,
// tracked in issue #1382 on the #1465 timing rule (when-the-file-quiets,
// not today): this gate is what makes every future landing honest while
// the split waits, and what holds the three sites together through it.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);
// The suite after the #1382 split: the harness
// (scripts/test_startup_failure_patrol.sh) sources every part in
// scripts/patrol-suite/*.test.sh, so the suite text the invocation
// pin needs is the harness plus all parts - exactly the text the
// pre-split flat file held.
const suite = [
  readFileSync(
    new URL('../scripts/test_startup_failure_patrol.sh', import.meta.url),
    'utf8',
  ),
  ...readdirSync(new URL('../scripts/patrol-suite/', import.meta.url))
    .filter((f) => f.endsWith('.test.sh'))
    .sort()
    .map((f) =>
      readFileSync(new URL(`../scripts/patrol-suite/${f}`, import.meta.url), 'utf8'),
    ),
].join('\n');

// ── Derivation 1: the arm set from the dispatch block ──

// The top-level `case "$mode" in` block runs to the only column-0 `esac`
// in the file; the mode arms are exactly the two-space-indented
// `name)` pattern lines inside it. Nested `case` statements inside mode
// bodies (the status/action vocabularies) sit at deeper indentation and
// close at indented `esac` lines, so neither their arms nor their bodies
// can satisfy the arm match.
function modeArms() {
  const dispatch =
    script.split(/^case "\$mode" in$/m, 2)[1]?.split(/^esac$/m, 1)[0] ?? '';
  const arms = [];
  for (const line of dispatch.split('\n')) {
    const match = line.match(/^  ([a-z0-9-]+)\)$/);
    if (match) arms.push(match[1]);
  }
  return arms;
}

// ── Derivation 2: the name list from the unknown-mode error string ──

// The default arm's message: `unknown mode '$mode' (expected a|b|c)`.
// The parenthesized list is the second lockstep site; nothing but this
// gate compares it to the arms.
function errorStringModes() {
  const match = script.match(
    /unknown mode '\$mode' \(expected ([a-z0-9|-]+)\)/,
  );
  return match ? match[1].split('|') : [];
}

// ── Derivation 3: per-mode invocation coverage in the flat suite ──

// The third lockstep site: every mode must be exercised by at least one
// `"$SCRIPT" <mode>` invocation in scripts/test_startup_failure_patrol.sh.
// The negative lookahead keeps a mode name that prefixes another
// (hypothetically) from satisfying its neighbor's pin.
function suiteInvokes(mode) {
  return new RegExp(`"\\$SCRIPT" ${mode}(?![a-z0-9-])`).test(suite);
}

// ── Regex-rot guard: the derivations must derive ──

test('the derivations found the dispatch, the error string and the arms', () => {
  // If the script's dispatch shape changes (the split's dispatch will
  // delegate by name instead of inlining bodies), these assertions fail
  // loudly here first instead of every pin below quietly vacuously
  // passing on an empty set - the empty-derivation shape that reads as
  // a green gate over nothing.
  const arms = modeArms();
  assert.ok(
    arms.length > 0,
    'the case "$mode" arm derivation found no arms: the dispatch block moved or its indentation changed - update modeArms() in the same change (the split tracked in #1382 will be exactly such a change)',
  );
  assert.strictEqual(
    new Set(arms).size,
    arms.length,
    'the dispatch block has duplicate mode arms',
  );
  const names = errorStringModes();
  assert.ok(
    names.length > 0,
    "the unknown-mode error string's (expected ...) name list was not found - update errorStringModes() in the same change",
  );
  assert.strictEqual(
    new Set(names).size,
    names.length,
    "the unknown-mode error string lists a mode name twice",
  );
});

// ── Lockstep site 2: the error string names exactly the arm set ──

test('every case arm is named in the unknown-mode error string', () => {
  const arms = modeArms();
  const names = errorStringModes();
  const missing = arms.filter((arm) => !names.includes(arm));
  assert.deepStrictEqual(
    missing,
    [],
    `case arm(s) missing from the unknown-mode error string: ${missing.join(', ')} - a new mode is dispatchable but its name is absent from the message a caller sees on a typo (instance of the #1379 class: the suite's own unknown-mode assertions are spot-checks and will not catch it)`,
  );
});

test('every error-string name is a real case arm', () => {
  const arms = modeArms();
  const stale = errorStringModes().filter((name) => !arms.includes(name));
  assert.deepStrictEqual(
    stale,
    [],
    `the unknown-mode error string names mode(s) with no case arm: ${stale.join(', ')} - a removed or renamed mode left a dead name in the message (the mirror direction of the #1379 class)`,
  );
});

// ── Lockstep site 3: the flat suite exercises every arm ──

test('every case arm is invoked by the regression suite', () => {
  const unexercised = modeArms().filter((mode) => !suiteInvokes(mode));
  assert.deepStrictEqual(
    unexercised,
    [],
    `mode(s) never invoked via "$SCRIPT" <mode> in scripts/test_startup_failure_patrol.sh: ${unexercised.join(', ')} - a mode that lands without its suite section is dispatchable and untested (the third lockstep site of the #1379 class)`,
  );
});
