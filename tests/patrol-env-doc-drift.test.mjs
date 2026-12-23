// The env-var contract block is the fourth lockstep site of the #1379
// class (issue #1489): the entry script's "Required env vars" and
// "Optional" lists are a hand-maintained inventory of what the patrol
// tree's mode files READ, held in a different file from the reads. The
// ruled #1379 derivation gate (tests/patrol-mode-registry-drift.test.mjs)
// already derives the dispatch's three lockstep sites - the case arms,
// the unknown-mode error string, the suite's per-mode invocations - from
// the script's own text, both directions. This suite extends that shape
// to the env-var inventory:
//
//   - derivation 1: the READ set, from the non-comment code of the
//     dispatcher, patrol_lib.sh and every scripts/patrol-modes/*.sh
//     (the parts tests/patrol_script_text.mjs concatenates), minus the
//     variables the tree itself ASSIGNS (internal constants like
//     MAX_PAGES, PER_PAGE, the vocabularies - implementation, not
//     interface: an override an operator can set on a dispatch is the
//     interface, a constant the library computes is not);
//   - derivation 2: the DOCUMENTED set, parsed from the entry script's
//     `#   NAME -` list entries (the same shape the block has carried
//     since before the #1382 split);
//   - both directions: an env override the mode files read that no doc
//     list names fails here (the exact gap #1489 filed: at the time of
//     landing, AUDIT_BASELINE_VIOLATIONS and REGISTRY_PATH were read,
//     suite-exercised and runbook/workflow-documented overrides absent
//     from the script's own list), and a documented variable nothing
//     reads fails as a stale entry (the dead-doc direction).
//
// Red-first evidence: on the pre-fix tree (main bbb22be) the missing-
// override arm fails naming exactly the two live gaps, and both close
// with the doc entries this PR adds. The gate reads only files already
// read by other suites (the dispatcher and the mode files), so no new
// source-read surface enters the workflow-paths derivation.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);

// The patrol tree's parts in split order (dispatcher, lib, mode files
// sorted) - the same assembly tests/patrol_script_text.mjs performs,
// inlined here because this suite also needs per-file assignment
// filtering, which the shared helper's single concatenated string
// cannot give.
const base = new URL('../scripts/', import.meta.url);
const lib = readFileSync(new URL('patrol-modes/patrol_lib.sh', base), 'utf8');
const modeFiles = readdirSync(new URL('patrol-modes/', base))
  .filter((f) => f.endsWith('.sh') && f !== 'patrol_lib.sh')
  .sort()
  .map((f) => ({
    name: f,
    text: readFileSync(new URL(`patrol-modes/${f}`, base), 'utf8'),
  }));

// Strip comment lines: a doc mention inside a `#` comment is not a
// read, and an assignment inside a comment is not an assignment.
function codeLines(text) {
  return text
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
}

const dispatcherCode = codeLines(script);
const libCode = codeLines(lib);
const modeCode = modeFiles.map((m) => codeLines(m.text)).join('\n');
const treeCode = [dispatcherCode, libCode, modeCode].join('\n');

// ── Derivation 1: the read set ──

// Every variable the tree READS as an environment override:
//   ${VAR}, ${VAR:-default}, $VAR (bare), and the bash-indirect
//   validate_action_leg VAR form (patrol_lib.sh's action-leg helper
//   reads ${!env_name:-unknown}, so the variable NAME arrives as the
//   helper's first argument).
function readVars() {
  const vars = new Set();
  for (const match of treeCode.matchAll(/\$\{([A-Z][A-Z_0-9]+)(?::[^}]*)?\}/g)) {
    vars.add(match[1]);
  }
  for (const match of treeCode.matchAll(/\$([A-Z][A-Z_0-9]{2,})/g)) {
    vars.add(match[1]);
  }
  for (const match of treeCode.matchAll(/\bvalidate_action_leg ([A-Z][A-Z_0-9]+)/g)) {
    vars.add(match[1]);
  }
  return vars;
}

// Variables the tree itself ASSIGNS at the top level of any part:
// internal constants and vocabularies (patrol_lib.sh's defaults, the
// mode files' working locals). These are computed, not inherited, so
// they are implementation and stay out of the interface inventory.
// The assignment must be a real `NAME=` assignment in code (comment
// lines already stripped), not a `${VAR:-...}` default read.
function assignedVars() {
  const vars = new Set();
  for (const match of treeCode.matchAll(/^([A-Z][A-Z_0-9]+)=/gm)) {
    vars.add(match[1]);
  }
  return vars;
}

// A read counts as an env override when it is read with a `:-` default
// (the tree names a fallback, so the variable is genuinely optional and
// inheritable) OR it is a `require`d name (the require helper in
// patrol_lib.sh refuses when unset: the variable is inherited, not
// assigned in-tree). A bare `$VAR` read of a never-assigned name is
// also an override (the workflow exports it before the call).
function envOverrides() {
  const reads = readVars();
  const assigned = assignedVars();
  // `require VAR` lines in mode code name mandatory inherited vars.
  const required = new Set(
    [...treeCode.matchAll(/^\s*require ([A-Z][A-Z_0-9]+)/gm)].map((m) => m[1]),
  );
  const overrides = new Set();
  for (const v of reads) {
    if (assigned.has(v)) continue;
    if (required.has(v)) {
      overrides.add(v);
      continue;
    }
    if (new RegExp(`\\$\\{${v}:-`).test(treeCode)) overrides.add(v);
    else if (!assigned.has(v) && new RegExp(`\\$${v}(?![A-Z_0-9])`).test(treeCode)) {
      // read bare and never assigned in-tree: inherited by construction
      overrides.add(v);
    }
  }
  return overrides;
}

// ── Derivation 2: the documented set ──

// The contract block's list entries: `#   NAME - description...`
// under the "Required env vars:" and "Optional:" headings. The block
// ends at the dispatcher's `set -uo pipefail` line; entries are the
// two-or-more-space-indented NAME followed by ` - ` at a comment line.
function documentedVars() {
  const block = script.slice(0, script.indexOf('set -uo pipefail'));
  const vars = new Set();
  for (const match of block.matchAll(/^#\s+([A-Z][A-Z_0-9]+)\s+-/gm)) {
    vars.add(match[1]);
  }
  return vars;
}

// ── Regex-rot guard: the derivations must derive ──

test('the derivations found reads, assignments and documented entries', () => {
  // If the doc block's shape changes (a restructure drops the
  // `#   NAME -` list form) or every read moves behind a construct the
  // regexes miss, these assertions fail loudly here first instead of
  // every pin below quietly vacuously passing on an empty set - the
  // empty-derivation shape that reads as a green gate over nothing
  // (the same guard the mode-registry gate carries).
  const overrides = envOverrides();
  assert.ok(
    overrides.size >= 20,
    `the env-override derivation found only ${overrides.size} overrides: the read or assignment regex rotted - update readVars()/assignedVars() in the same change`,
  );
  const documented = documentedVars();
  assert.ok(
    documented.size >= 20,
    `the documented-set derivation found only ${documented.size} entries: the contract block's list shape changed - update documentedVars() in the same change`,
  );
});

// ── Both directions ──

test('every env override the patrol tree reads is documented', () => {
  const missing = [...envOverrides()].filter((v) => !documentedVars().has(v)).sort();
  assert.deepStrictEqual(
    missing,
    [],
    `env override(s) read by the patrol tree but absent from the entry script's Required/Optional lists: ${missing.join(', ')} - an operator overriding them on a dispatch has no doc entry naming them (the fourth lockstep site of the #1379 class, #1489; the two live instances at this gate's landing were AUDIT_BASELINE_VIOLATIONS and REGISTRY_PATH)`,
  );
});

test('every documented env var is actually read', () => {
  const reads = readVars();
  const stale = [...documentedVars()].filter((v) => !reads.has(v)).sort();
  assert.deepStrictEqual(
    stale,
    [],
    `documented env var(s) nothing in the patrol tree reads: ${stale.join(', ')} - a removed or renamed read left a dead doc entry (the dead-doc direction of the #1489 class; an override only the workflow half exports still counts as read because the mode consumes it)`,
  );
});
