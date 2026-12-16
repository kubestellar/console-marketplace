// Guards the README's two hand-maintained inventories against the sources
// they describe (issue #1394; the second tree drift at the same site since
// #1099, and the Registry Format counts' first drift since #1363's
// reconciliation #1364 landed one day before the 78th registry entry did).
//
// The Repository Structure tree and the Registry Format optional-field
// counts are both hand-written copies of repository content: the tree lists
// runbooks/*.md members, the counts table states "N of M" per optional
// field. Nothing in CI compared either to its source: the runbooks-table
// drift suites (readme-operational-runbooks-table-drift, lint-summary-drift)
// pin the Operational Runbooks TABLE's shape and named rows, not the tree,
// and tests/test_registry_optional_field_invariants.py pins the fields'
// enum shapes over registry.json without recomputing the README's counts.
// So a runbook PR that lands a file without a tree line, or a registry PR
// that adds an entry without touching the six cells, merges green with the
// README teaching a reader a wrong inventory.
//
// Source of truth is the tree itself (the ruling shape on
// kubestellar/kubestellar-mcp#1400, source-driven inventory gates, already
// applied to the same runbooks-catalog shape in kubestellar/console-kb#4009;
// the counts arm applies kubestellar/console#25685's option A, recompute
// from source): read runbooks/ and registry.json straight from disk, never
// a hand-maintained list.
//
// Pure filesystem reads; no network, no build. Runs inside the existing
// node step of Python Unit Tests (tests/**/*.test.mjs), so no workflow
// change is needed.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const runbooksDir = readdirSync(new URL('../runbooks/', import.meta.url));
const registry = JSON.parse(
  readFileSync(new URL('../registry.json', import.meta.url), 'utf8'),
);

// ── The Repository Structure tree membership arm ──
// Catalog -> README (the kb#4009 direction): every top-level runbooks/*.md
// file must appear by name in the tree block. The split directory
// scheduled-scan-alert-gap/ is covered by its single tree entry (line 41)
// and its table deep-links; postmortems/ likewise by its own entry.

function treeBlock() {
  const start = readme.indexOf('## Repository Structure');
  assert.ok(start >= 0, 'the Repository Structure section must exist in the README');
  const end = readme.indexOf('## ', start + 1);
  return readme.slice(start, end < 0 ? readme.length : end);
}

test('every top-level runbooks/*.md file appears in the Repository Structure tree', () => {
  const tree = treeBlock();
  const members = runbooksDir.filter((name) => name.endsWith('.md')).sort();
  assert.ok(members.length > 0, 'runbooks/ must contain .md files to guard');
  const missing = members.filter((name) => !tree.includes(name));
  assert.deepEqual(
    missing,
    [],
    `runbooks/ members with no line in the Repository Structure tree (add the file to the runbooks/ subtree of the tree in README.md in the same PR that adds the runbook): ${missing.join(', ')} (issue #1394, the second tree drift since #1099)`,
  );
});

test('every .md name the tree lists under runbooks/ exists in runbooks/ (no dead tree lines)', () => {
  const tree = treeBlock();
  const runbooksSection = tree.slice(tree.indexOf('├── runbooks/'));
  const listed = [...runbooksSection.matchAll(/^\s*│   ├── ([a-z0-9-]+\.md)\s*$/gm)].map(
    (m) => m[1],
  );
  assert.ok(listed.length > 0, 'the tree must list runbooks/*.md members to guard');
  const dead = listed.filter((name) => !runbooksDir.includes(name));
  assert.deepEqual(
    dead,
    [],
    `Repository Structure tree lines under runbooks/ naming files that do not exist (a renamed or deleted runbook must take its tree line with it): ${dead.join(', ')}`,
  );
});

// ── The Registry Format optional-field counts arm ──
// Recompute every "N of M" cell the Registry Format table states from
// registry.json (items + presets both count; the entry that drives the
// table is whatever registry.json holds, so a registry PR that adds the
// 79th entry without touching the six cells fails its own checks).

const entries = [...(registry.items ?? []), ...(registry.presets ?? [])];
const total = entries.length;
const COUNTED_FIELDS = [
  'authorGithub',
  'status',
  'cncfProject',
  'difficulty',
  'skills',
  'issueUrl',
];

function actualCount(field) {
  return entries.filter((entry) => entry[field] !== undefined && entry[field] !== null).length;
}

// The table row text for a field, so the assertion failure names the line
// a contributor must edit (the authorGithub row carries its count inline).
function fieldRow(field) {
  const line = readme.split('\n').find((l) => l.startsWith(`| \`${field}\` |`));
  assert.ok(line, `the Registry Format table must keep a row for \`${field}\``);
  return line;
}

test('the Registry Format optional-field counts match registry.json', () => {
  assert.ok(total > 0, 'registry.json must hold entries to count');
  for (const field of COUNTED_FIELDS) {
    const row = fieldRow(field);
    const stated = row.match(new RegExp(`\\((\\d+) of (\\d+)\\s*(?:entries)?\\)`));
    assert.ok(
      stated,
      `the \`${field}\` row must state its count as "(N of M entries)" or "(N of M)" so the gate can hold it (issue #1394)`,
    );
    const [numerator, denominator] = [Number(stated[1]), Number(stated[2])];
    assert.equal(
      denominator,
      total,
      `the \`${field}\` row says "of ${denominator}" but registry.json holds ${total} entries (recounted over items + presets): a registry PR that changes the entry count must update every "of M" cell in the Registry Format table in the same change (issue #1394, the #1364 counts' first drift)`,
    );
    assert.equal(
      numerator,
      actualCount(field),
      `the \`${field}\` row says "${numerator} of ${denominator}" but registry.json holds ${actualCount(field)} entries carrying \`${field}\` (recounted over items + presets): update the numerator in the same PR that adds or removes the field (issue #1394)`,
    );
  }
});

// The screenshot row states its zero differently ("No entry in this
// registry has ever carried it"), so it is pinned as prose, not a count.
test('the screenshot row keeps stating the never-carried reality while no entry carries it', () => {
  const row = fieldRow('screenshot');
  const carried = actualCount('screenshot');
  if (carried === 0) {
    assert.match(
      row,
      /No entry in this registry has ever carried it/,
      `no registry entry carries \`screenshot\` (${carried}), so the row must keep the never-carried sentence (issue #1394's verification note)`,
    );
  } else {
    assert.doesNotMatch(
      row,
      /No entry in this registry has ever carried it/,
      `${carried} registry entries carry \`screenshot\` but the row still says none ever has: flip the sentence to a count in the same PR (issue #1394)`,
    );
  }
});
