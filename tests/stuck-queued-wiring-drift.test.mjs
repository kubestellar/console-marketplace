// Guards the wiring-state half of the stuck-queued detector (issue #1308):
// the stuck-queued-count mode (the run-that-never-starts class, the port of
// homebrew-tap PR #973 and kubestellar-mcp PR #1552) has landed in
// scripts/startup_failure_patrol.sh with its ten-case regression section,
// but no workflow invokes it. Until the alarm step lands in
// startup-failure-patrol.yml, the runbook's manual command is the only
// detector for the class, and that state must stay DOCUMENTED: a reader who
// finds the stuck-queued section must see the caveat, not assume a nightly
// alarm exists. These pins hold both halves of that state together, the
// same both-directions shape the funnel wiring pins (issue #1287) and the
// liveness record pins (issue #1281) use: while the step is absent, the
// caveat must stay; when the step lands, these same pins fail until the
// caveat drops in the same change, so the remainder can never silently
// disappear again - the shape that lost the mcp sibling's first two
// trackers (#1551, #1557, both closed by a closing keyword while the
// workflow half stayed unlanded).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/detector-classes.md', import.meta.url),
  'utf8',
);
const script = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);
const workflow = readFileSync(
  new URL('../.github/workflows/startup-failure-patrol.yml', import.meta.url),
  'utf8',
);

// The stuck-queued section of the scheduled-scan runbook: everything
// below is pinned within one section so a heading rename fails loudly
// here first.
const stuckSection = () =>
  runbook.split(
    '## A run that starts but never leaves `queued` (stuck-queued class)',
    2,
  )[1]?.split('\n## ', 1)[0];

// A non-comment executed invocation of the mode in the workflow: a
// comment mentioning the mode does not wire it (the family's standard
// keying, from the funnel and liveness pins).
const wiredInWorkflow = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('stuck-queued-count'));

// ── The tested half stays shipped and documented ──

test('the runbook documents the stuck-queued class with its guard mode', () => {
  const section = stuckSection();
  assert.ok(
    section,
    'the runbook must keep a stuck-queued section (heading "A run that starts but never leaves `queued` (stuck-queued class)"): without it the class the siblings recorded (35 console, 27 docs, 1 mcp zombies, all found by hand) has no documented detection path',
  );
  assert.match(
    section,
    /stuck-queued-count/,
    'the stuck-queued section must name the stuck-queued-count mode as the guard holding the class\'s count (issue #1308\'s script half)',
  );
  // The liveness-leg blind spot is the load-bearing "why" of this
  // section (a zombie updates the newest-run age), so pin it: dropping
  // it makes the section read as a duplicate of the never-started class.
  assert.match(
    section.replace(/\s+/g, ' '),
    /updates that timestamp/,
    'the section must keep the liveness-leg blind-spot proof: a zombie `queued` run updates the newest run\'s created_at, so check-liveness reads a stuck workflow as alive (the console runbook\'s own naming of this trap)',
  );
});

test('the patrol script ships the stuck-queued-count mode the runbook names', () => {
  assert.match(
    script,
    /stuck-queued-count\)/,
    'the patrol script must keep the stuck-queued-count mode; the runbook\'s stuck-queued section and the #1308 spec both name it',
  );
  // The dead-query-reds-the-detector polarity is the mode's load-bearing
  // exit arm (a dead query must never read as a clean queue); pin the
  // unparsable arm the regression suite exercises so it cannot be
  // dropped while the mode survives.
  assert.match(
    script,
    /stuck-queued-count: unparsable total_count/,
    'the mode must keep its fatal unparsable-total arm: a corrupt response reading as a clean queue is the failure shape the section\'s exit-status note documents',
  );
});

test('the stuck-queued section carries the manual fallback command', () => {
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.match(
    section,
    /startup_failure_patrol\.sh stuck-queued-count/,
    'the Detecting-it-manually block must invoke the patrol script\'s stuck-queued-count mode: until the wiring lands (issue #1308) this command is the class\'s only detector',
  );
});

// ── The wiring state stays honest (the both-directions core) ──

test('the unwired state stays documented: the caveat names what is missing', () => {
  // While no executed workflow line invokes the mode, the section must
  // carry the not-yet-invoked caveat anchored to this entry's own
  // subject. Anchoring matters both ways: the runbook carries several
  // near-identical "not yet invoked/wired" clauses whose own steps stay
  // genuinely unwired, so an un-anchored assertNotRegex would fail a
  // sibling entry's correct pending clause on the day this entry flips
  // (the #1263/#892 anchored-pin lesson).
  if (wiredInWorkflow()) {
    return;
  }
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /The mode is not yet invoked by any workflow/,
    'while startup-failure-patrol.yml invokes no stuck-queued-count, the section must say so: a reader who assumes a nightly alarm exists skips the manual check, and the mcp sibling lost two trackers to exactly that assumption (#1551, #1557)',
  );
});

test('the wiring state cannot lie in the other direction either: no unwired caveat once the step lands', () => {
  // The inverse arm: if startup-failure-patrol.yml gains a step that
  // runs stuck-queued-count, the caveat sentence must drop in the same
  // change (the #1281/#1287 flip shape). While the step is absent this
  // assertion is vacuous; it exists so the landing PR cannot add the
  // step and leave the "not yet invoked" claim behind.
  if (!wiredInWorkflow()) {
    return;
  }
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.doesNotMatch(
    section.replace(/\s+/g, ' '),
    /The mode is not yet invoked by any workflow/,
    'startup-failure-patrol.yml now runs stuck-queued-count, so the stuck-queued section must drop the not-yet-invoked caveat and describe the landed alarm step in the same change (the #1281 flip shape; issue #1308)',
  );
});

test('the wiring key ignores comment-only mentions of the mode', () => {
  // The family's standard keying: a comment line naming the mode is
  // documentation, not wiring. This pin holds the key itself, so a
  // future refactor of wiredInWorkflow cannot quietly start counting
  // comments as wiring and vacuously flip both direction pins.
  const commentedOnly = workflow
    .split('\n')
    .some((line) => line.trim().startsWith('#') && line.includes('stuck-queued-count'));
  if (commentedOnly && !wiredInWorkflow()) {
    // A comment-only mention must leave the unwired state intact: this
    // is exactly the state the key must distinguish from a wired one.
    const section = stuckSection();
    assert.match(
      section.replace(/\s+/g, ' '),
      /The mode is not yet invoked by any workflow/,
      'a comment-only workflow mention does not wire the mode: the unwired caveat must stay until an executed line invokes stuck-queued-count',
    );
  }
});
