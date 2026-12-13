// The Auto-QA category-map drift gate (issue #1352): the nightly scan's
// issue-creation step routes each finding category through three
// hand-maintained maps in marketplace-auto-qa.yml (categoryLabels,
// categoryNames, categoryFixes), and the maps were copied from the
// console auto-qa at mirror time and never extended as this repository's
// own validator grew eight more gates after them (registry-sha256,
// preset-metadata, duplication, unified-controls,
// workflow-concurrency, pinned-content, pinned-ref-reachability,
// installability - landed through #1031/#1070/#1124/#1140/#1134/#1336
// and the V2 requirement-3 gate). The workflow's fallback still files an
// unmapped category, but degraded: the generic `auto-qa` label, the raw
// slug in the title, and the one-line "Review the findings" guidance -
// the exact shape the maps exist to prevent. The live instance is
// #1343 (filed 2026-12-13 06:19, "[Auto-QA] pinned-ref-reachability:
// 0 error(s), 1 warning(s)", raw slug, generic guidance, no category
// label); #1344 fixed that finding's trigger, but the map gap that
// shaped the issue stayed.
//
// This suite derives the emitted-category set from the validator's own
// source (every results.<level>("category", ...) call site across
// scripts/validate_marketplace_lib/), the same read-the-source
// convention tests/auto-qa-dedup-pattern.test.mjs set, so its category
// list can never go stale on its own: a check added to the validator
// turns this suite red (warning, during the grace period) until the map
// rows land in the same PR. Both directions are checked, the same shape
// the three-list drift gate (tests/scheduled-workflow-failure-signal-
// drift.test.mjs, issue #1200) uses:
//
//   1. every emitted category appears in all three maps (a missing row
//      is instance eight of the class);
//   2. every map key is still emitted by the validator (a deleted or
//      renamed check leaves a dead row the workflow can never reach);
//   3. the doc surfaces that carry the gap state (the runbook section,
//      SLO 23, the README index row) stay present, so a responder
//      seeing a raw-slug [Auto-QA] issue has somewhere to go.
//
// Owner ruling shape (the #1200 convention): warning-only for one
// window, then enforce. The WARNING_ONLY constant below is that grace
// period; flipping it to false is the enforcement step (one line, after
// the workflow half of #1352 lands and one green nightly window
// follows). The derivation cases are written as hard assertions gated
// on the constant, so the flip changes no test bodies.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Grace-period switch per the #1200 convention. While true, a derived
// mismatch logs a ::warning:: annotation instead of failing the suite;
// the enforcement flip is one line (this constant to false) and belongs
// in the same change that lands the workflow half of #1352 (the eight
// map-row additions), after which a green nightly window closes the
// grace period. The flip arms below keep the constant pinned so it
// cannot be silently removed or weakened.
const WARNING_ONLY = true;

const LIB_DIR = new URL('../scripts/validate_marketplace_lib/', import.meta.url);
const workflow = readFileSync(
  new URL('../.github/workflows/marketplace-auto-qa.yml', import.meta.url),
  'utf8',
);
const runbook = readFileSync(
  new URL('../runbooks/auto-qa-pipeline-failure.md', import.meta.url),
  'utf8',
);
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

// ── Derivation: the emitted categories from the validator's source ──

// Every results.error|warn|note|ok("category", ...) call site across
// the validator lib. The call shape is uniform (a bare string literal
// first argument; no call passes a variable), and the four call levels
// are the only way a category reaches results.to_json(), which is what
// auto_qa_report.py groups by - so this derivation is the complete
// emitted set by construction.
function emittedCategories() {
  const categories = new Set();
  const files = readdirSync(LIB_DIR).filter((name) => name.endsWith('.py'));
  for (const file of files) {
    const text = readFileSync(new URL(file, LIB_DIR), 'utf8');
    // results.<level>("category" - the call site may wrap the string
    // onto the next line (checks_schema.py does), so \s* spans the
    // newline.
    for (const match of text.matchAll(/results\.(?:error|warn|note|ok)\(\s*\n?\s*"([a-z0-9-]+)"/g)) {
      categories.add(match[1]);
    }
  }
  return categories;
}

// One map's keys, read from the workflow source: the const <name> = {
// 'key': ... object literal. Keys are single-quoted slugs.
function mapKeys(name) {
  const match = workflow.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\};`));
  assert.ok(
    match,
    `marketplace-auto-qa.yml no longer defines ${name}: the issue-creation step lost one of its three category maps`,
  );
  const keys = [...match[1].matchAll(/'([a-z0-9-]+)':/g)].map((m) => m[1]);
  assert.ok(
    keys.length > 0,
    `${name} parsed to zero keys: either the map was emptied or the key-quoting convention changed; update this parser in the same change`,
  );
  return keys;
}

// A gated assertion (the #1200 shape): during the grace period a
// mismatch logs a workflow annotation instead of failing, so the gate
// is visible on the causing PR without reddening it. The message may be
// a zero-argument function returning one (lazy: diagnostics stay
// unread on the green path).
function enforce(message, check) {
  if (check()) return;
  const text = typeof message === 'function' ? message() : message;
  if (WARNING_ONLY) {
    console.log(`::warning file=tests/auto-qa-category-map-drift.test.mjs::auto-qa category-map drift gate (warning-only per #1352): ${text}`);
  } else {
    assert.fail(text);
  }
}

// ── Direction 1: every emitted category is in all three maps ──

test('every validator category appears in the categoryLabels map', () => {
  const labels = mapKeys('categoryLabels');
  const missing = [...emittedCategories()].filter((cat) => !labels.includes(cat));
  enforce(
    () => `validator emits categories with no categoryLabels row: ${missing.join(', ')} - each files with the generic \`auto-qa\` label instead of a category label (instance of the #1352 class; the live shape is #1343)`,
    () => missing.length === 0,
  );
});

test('every validator category appears in the categoryNames map', () => {
  const names = mapKeys('categoryNames');
  const missing = [...emittedCategories()].filter((cat) => !names.includes(cat));
  enforce(
    () => `validator emits categories with no categoryNames row: ${missing.join(', ')} - each files with the raw slug in its [Auto-QA] title instead of a human name (instance of the #1352 class; the live shape is #1343)`,
    () => missing.length === 0,
  );
});

test('every validator category appears in the categoryFixes map', () => {
  const fixes = mapKeys('categoryFixes');
  const missing = [...emittedCategories()].filter((cat) => !fixes.includes(cat));
  enforce(
    () => `validator emits categories with no categoryFixes row: ${missing.join(', ')} - each files with the generic "Review the findings" guidance instead of category-specific fix steps (instance of the #1352 class; the live shape is #1343)`,
    () => missing.length === 0,
  );
});

// ── Direction 2: every map key is still emitted (no dead rows) ──

test('no categoryLabels row names a category the validator stopped emitting', () => {
  const emitted = emittedCategories();
  const dead = mapKeys('categoryLabels').filter((cat) => !emitted.has(cat));
  enforce(
    () => `categoryLabels carries rows for categories the validator never emits: ${dead.join(', ')} - a deleted or renamed check leaves dead routing the workflow can never reach; delete the row in the same change`,
    () => dead.length === 0,
  );
});

test('no categoryNames row names a category the validator stopped emitting', () => {
  const emitted = emittedCategories();
  const dead = mapKeys('categoryNames').filter((cat) => !emitted.has(cat));
  enforce(
    () => `categoryNames carries rows for categories the validator never emits: ${dead.join(', ')} - dead title rows outlive their checks silently; delete the row in the same change`,
    () => dead.length === 0,
  );
});

test('no categoryFixes row names a category the validator stopped emitting', () => {
  const emitted = emittedCategories();
  const dead = mapKeys('categoryFixes').filter((cat) => !emitted.has(cat));
  enforce(
    () => `categoryFixes carries rows for categories the validator never emits: ${dead.join(', ')} - dead guidance rows outlive their checks silently; delete the row in the same change`,
    () => dead.length === 0,
  );
});

// ── The gate itself stays honest ──

test('the grace-period switch is a pinned boolean, ready to flip', () => {
  // The #1200 convention: warning-only for one window, then enforce.
  // This pin keeps the switch present and boolean so the enforcement
  // step is a one-line change with no test-body edits, and keeps the
  // grace period honest: WARNING_ONLY cannot become a truthy
  // non-boolean or vanish without this test failing.
  assert.ok(
    /const WARNING_ONLY = (true|false);/.test(
      readFileSync(new URL('./auto-qa-category-map-drift.test.mjs', import.meta.url), 'utf8'),
    ),
    'the WARNING_ONLY grace-period switch must stay a pinned boolean literal (the #1200 convention: warning-only first, then enforce once the workflow half of #1352 lands)',
  );
});

test('the emission derivation actually finds the known-good set', () => {
  // The derivation is load-bearing: if the regex above stops matching
  // the validator's call sites (a formatter change, a new call shape),
  // emittedCategories() returns a too-small set and Direction 1 goes
  // vacuously green while Direction 2 reddens - or worse, both go
  // vacuous. Anchor it to categories that must be there on any current
  // tree: the original mirror set plus two of the eight gates.
  const emitted = emittedCategories();
  for (const cat of ['json-syntax', 'registry', 'staleness', 'pinned-content', 'pinned-ref-reachability', 'installability']) {
    assert.ok(
      emitted.has(cat),
      `the emission derivation no longer finds '${cat}' in scripts/validate_marketplace_lib/: the results.<level>("category") call-site regex has gone stale, and every Direction 1 assertion is vacuously green`,
    );
  }
  assert.ok(emitted.size >= 20, `the derivation found only ${emitted.size} categories; the current validator emits 22 - the regex is missing call sites`);
});

// ── The record: the gap state stays documented (issue #1352) ──

test('the runbook documents the map gap and its workflow half', () => {
  const section = runbook.split('## The category maps and the raw-slug fallback', 2)[1]?.split('\n## ', 1)[0];
  assert.ok(
    section,
    'the auto-qa runbook must keep a category-maps section (heading "The category maps and the raw-slug fallback"): a responder seeing a raw-slug [Auto-QA] issue has no other documented path to the map gap',
  );
  assert.match(
    section,
    /categoryLabels/,
    'the section must name categoryLabels, one of the three maps the gap lives in',
  );
  assert.match(
    section,
    /auto-qa-category-map-drift\.test\.mjs/,
    'the section must name the drift suite, so a warning annotation is greppable to its source',
  );
  assert.match(
    section,
    /not a note to ignore/,
    'the section must tell a responder to treat every warning as a real finding fixed in the same PR - the grace period degrades the signal to a warning, it does not make it ignorable',
  );
  // The both-directions honesty arm: while the maps are missing rows,
  // the section must say so. The key is anchored to this gap's own
  // vocabulary (the eight-category list) so a sibling section's
  // pending clause cannot satisfy it.
  const mapsComplete = [...emittedCategories()].every(
    (cat) => mapKeys('categoryLabels').includes(cat) && mapKeys('categoryNames').includes(cat) && mapKeys('categoryFixes').includes(cat),
  );
  // The caveat sentence wraps across lines in the runbook, so match
  // against the whitespace-joined section text (the same shape the
  // stuck-queued wiring pins use for wrapped sentences: a plain-file
  // match on a wrapped phrase never fires).
  const sectionJoined = section.replace(/\s+/g, ' ');
  if (mapsComplete) {
    assert.doesNotMatch(
      sectionJoined,
      /The maps are missing entries/,
      'all three maps now cover every emitted category, so the runbook section must drop the missing-entries caveat and describe the covered state in the same change (the #1281 flip shape; issue #1352)',
    );
  } else {
    assert.match(
      sectionJoined,
      /The maps are missing entries/,
      'while any emitted category has no map row, the runbook section must say so: a reader who assumes full coverage stops looking for the raw-slug shape',
    );
  }
});

test('SLO 23 tracks the map gap with its grace-period state', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 23 |'));
  assert.ok(
    row,
    'the SLO table must have a row 23 for the category-map gap (the class #1352 filed: a validator category landing without its three Auto-QA map rows)',
  );
  assert.match(
    row,
    /auto-qa-category-map-drift\.test\.mjs/,
    'SLO 23 must name the drift suite as its detection mechanism',
  );
  assert.match(
    row,
    /#1352/,
    'SLO 23 must cite issue #1352, where the gap and its grace period are tracked',
  );
  // The both-directions arm: the row must state the true state of the
  // maps, so it cannot claim coverage that does not exist.
  const mapsComplete = [...emittedCategories()].every(
    (cat) => mapKeys('categoryLabels').includes(cat) && mapKeys('categoryNames').includes(cat) && mapKeys('categoryFixes').includes(cat),
  );
  if (mapsComplete) {
    assert.match(
      row,
      /met since/,
      'the maps now cover every emitted category; SLO 23 must state the met state with its date in the same change',
    );
  } else {
    assert.match(
      row,
      /not yet met|warning-only/,
      'SLO 23 must state the not-yet-met (or warning-only) state while any emitted category has no map row: the row would otherwise document coverage that does not exist',
    );
  }
});

test('the README runbooks table indexes the category-map row', () => {
  const row = readme
    .split('\n')
    .find((line) => line.includes('category maps and the raw-slug fallback'));
  assert.ok(
    row,
    'the README runbooks table must have a row for the category-map gap (the triage front door for anyone holding a raw-slug [Auto-QA] issue)',
  );
  assert.match(
    row,
    /auto-qa-pipeline-failure\.md#the-category-maps-and-the-raw-slug-fallback/,
    'the README row must deep-link the runbook section anchor',
  );
});
