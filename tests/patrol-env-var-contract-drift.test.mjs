// The env-var contract derivation gate (issue #1489, the fourth lockstep
// site of the #1379 class): scripts/startup_failure_patrol.sh's comment
// block hand-maintains a "Required env vars" / "Optional" list - 34
// documented variables when #1489 was filed - that is a hand-copied
// inventory of what the dispatcher, scripts/patrol-modes/patrol_lib.sh
// and every scripts/patrol-modes/<mode>.sh actually read. Nothing derived
// the list from the reads, which is how two live overrides
// (AUDIT_BASELINE_VIOLATIONS, read by audit-tracker-closes.sh with a
// default and exercised by the suite; REGISTRY_PATH, read by
// check-issue-urls.sh the same way) shipped missing from it while their
// BADGE_RATCHET_BASELINE sibling was documented.
//
// This suite derives the read set from the scripts' own non-comment
// code and holds the doc lists to it in BOTH directions (the
// patrol-mode-registry-drift shape, issue #1379 Option A): an env
// override the code reads that no doc entry names fails here, and a
// documented variable nothing reads fails here as a stale entry.
// Bash builtins and shell internals the tree cannot control
// (BASH_SOURCE), plus variables the tree itself assigns (internal
// constants and vocabularies), are implementation, not interface, and
// are filtered before the comparison - a widening of that filter is a
// change to this suite's own test, visible in review.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const dispatcher = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);
const lib = readFileSync(
  new URL('../scripts/patrol-modes/patrol_lib.sh', import.meta.url),
  'utf8',
);
const modeFiles = readdirSync(new URL('../scripts/patrol-modes/', import.meta.url))
  .filter((f) => f.endsWith('.sh') && f !== 'patrol_lib.sh')
  .sort();
const modeSources = modeFiles.map((f) =>
  readFileSync(new URL(`../scripts/patrol-modes/${f}`, import.meta.url), 'utf8'),
);
// The concatenated non-comment code the read set is derived from: the
// same text patrol_script_text.mjs assembles, minus its comment lines.
const code = [dispatcher, lib, ...modeSources]
  .join('\n')
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('#'))
  .join('\n');

// ── Derivation 1: the env read set from the code ──

// Direct parameter-expansion reads: ${VAR...} and $VAR.
const directReads = new Set();
for (const m of code.matchAll(/\$\{([A-Z_][A-Z0-9_]*)[:-\}]?/g)) directReads.add(m[1]);
for (const m of code.matchAll(/\$([A-Z_][A-Z0-9_]*)/g)) directReads.add(m[1]);

// Indirect reads through the two helpers that take the env var NAME as
// an argument: `require VAR` (patrol_lib.sh) and
// `validate_action_leg VAR ...` (every action leg). The name list of
// each call site is part of the interface the doc lists describe.
for (const m of code.matchAll(/\brequire\s+([A-Z_][A-Z0-9_]*)/g)) directReads.add(m[1]);
for (const m of code.matchAll(/\bvalidate_action_leg\s+([A-Z_][A-Z0-9_]*)/g)) directReads.add(m[1]);

// Variables the tree itself assigns are implementation, not interface:
// `VAR=` assignments and local/readonly/export declarations name
// internal constants (MAX_PAGES, vocabularies, defaults), never an env
// override a caller can set.
const assigned = new Set();
for (const m of code.matchAll(/(?:^|[;&]\s*)([A-Z_][A-Z0-9_]*)=/gm)) assigned.add(m[1]);
for (const m of code.matchAll(/\b(?:local|readonly|export)\s+([A-Z_][A-Z0-9_]*)=/g)) assigned.add(m[1]);

// Shell internals the script cannot control and no operator sets as an
// override of this contract.
const SHELL_INTERNALS = new Set(['BASH_SOURCE']);

const envReads = [...directReads]
  .filter((v) => !assigned.has(v) && !SHELL_INTERNALS.has(v))
  .sort();

// ── Derivation 2: the doc lists from the contract block ──

// The block runs from "# Required env vars:" to "# list-runs exit
// status:"; its entries have the `#   NAME -` shape the block has used
// since before the #1382 split.
const contractBlock = dispatcher
  .split('# Required env vars:', 2)[1]
  ?.split('# list-runs exit status:', 1)[0] ?? '';
const documented = new Set();
for (const m of contractBlock.matchAll(/^#\s+([A-Z_][A-Z0-9_]*)\s+-/gm)) documented.add(m[1]);

// ── Regex-rot guard: the derivations must derive ──

test('the derivations found the contract block and env reads', () => {
  // If the contract block moves or the `#   NAME -` entry shape
  // changes, these assertions fail loudly here first instead of every
  // pin below quietly vacuously passing on an empty set - the
  // empty-derivation shape that reads as a green gate over nothing.
  assert.ok(
    documented.size >= 10,
    `the contract-block entry derivation found only ${documented.size} documented variables: the block moved or its '#   NAME -' shape changed - update the contractBlock extraction in the same change`,
  );
  assert.ok(
    envReads.length >= 10,
    `the env-read derivation found only ${envReads.length} reads: the scripts' read shape changed - update the directReads/indirect collection in the same change`,
  );
});

// ── Lockstep: every env read is documented, every doc entry is read ──

test('every env var the code reads is documented in the contract block', () => {
  const missing = envReads.filter((v) => !documented.has(v));
  assert.deepStrictEqual(
    missing,
    [],
    `env override(s) read by the patrol code but absent from the contract block's Required/Optional lists: ${missing.join(', ')} - an operator overriding them on a manual dispatch has no doc list naming them (instance of the #1379 class on the fourth lockstep site, issue #1489)`,
  );
});

test('every documented env var is read by the code', () => {
  const stale = [...documented].filter((v) => !directReads.has(v)).sort();
  assert.deepStrictEqual(
    stale,
    [],
    `the contract block documents env var(s) nothing reads: ${stale.join(', ')} - a removed or renamed read left a dead doc entry (the mirror direction of the #1379 class)`,
  );
});
