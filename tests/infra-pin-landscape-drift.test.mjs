// The infra-pin landscape derivation gate (issue #1457, the architect's
// gate proposal the maintainer queue handed to this lane). Every
// `uses: kubestellar/infra/...` reference in this repository is
// SHA-pinned (the 2026-07/08 sec-check hardening landed that), but the
// LANDSCAPE those pins form was hand-maintained and underived: ten call
// sites share the family pin `220beeeb` and `scorecard.yml` alone sits
// on `cfe3dcac`, a deliberate divergence whose reason lived only in
// commit 838f6b36's message. No gate, drift test, or runbook derived
// the pin set, so a stale pin, a family-wide bump, or a new caller
// arriving with a third pin was invisible until it broke at startup -
// the exact root cause of three recorded incidents (this repository's
// #355: Greetings sat in startup_failure 28.6 hours on the stale
// `1a04a3fd` pin; console #17765: Label Helper, stale `af322d48`;
// kubestellar-mcp #291: PR Verifier + Copilot PR Automation, stale
// `af322d48`).
//
// This suite derives the pin set from the workflow tree and pins it in
// BOTH directions, the shape the #1200-ruled
// scheduled-workflow-failure-signal-drift and event-caller-watch-table
// suites established:
//
//   - the pin set itself: which SHAs exist across callers. A ninth
//     workflow appearing with a third pin - or a family-wide bump that
//     leaves a caller behind - fails here unless the ledger below moves
//     in the same PR;
//   - the per-pin exemption ledger: every divergence from the family
//     pin must carry a one-line reason in the DIVERGENT_PINS table, so
//     an unexplained divergence is a red test, not archaeology in a
//     months-old commit message. scorecard.yml's row cites 838f6b36 /
//     #712 (the GCR-billing outage fix `cfe3dcac` carries and
//     `220beeeb` does not).
//
// Tree-local by construction: it reads only this repository's workflow
// files and the constant tables in this file - no network, no
// kubestellar/infra API calls in CI. It runs in the existing
// `node --test 'tests/**/*.test.mjs'` step of Python Unit Tests, so a
// PR that bumps one pin without the ledger or the family fails its own
// checks.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const workflowsDir = new URL('../.github/workflows/', import.meta.url);

// The FAMILY pin: the SHA the majority of infra callers share. Derived
// from the tree every run (not hand-copied), so a family-wide bump that
// moves every caller changes the family pin here without a test edit -
// only the per-caller divergence ledger below must then be re-checked.
function familyPin(callers) {
  const counts = new Map();
  for (const caller of callers) {
    counts.set(caller.pin, (counts.get(caller.pin) || 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [pin, count] of counts) {
    if (count > bestCount) {
      best = pin;
      bestCount = count;
    }
  }
  return { pin: best, count: bestCount };
}

// Every `uses: kubestellar/infra/.github/workflows/<reusable>.yml@<sha>`
// reference under .github/workflows/, with the calling file. Comment
// lines (the startup-failure patrol's prose mentions pinned SHAs in
// `#` comments) are excluded by requiring the line to start with
// optional indentation then `uses:`, the YAML key GitHub resolves.
function infraCallers() {
  const callers = [];
  const files = readdirSync(workflowsDir).filter((name) => name.endsWith('.yml'));
  for (const file of files) {
    const text = readFileSync(new URL(file, workflowsDir), 'utf8');
    const re = /^[ \t]*uses:[ \t]+kubestellar\/infra\/\.github\/workflows\/([a-z0-9-]+\.yml)@([0-9a-f]{40})/gm;
    let m;
    while ((m = re.exec(text)) !== null) {
      callers.push({ file, reusable: m[1], pin: m[2] });
    }
  }
  return callers.sort((a, b) => a.file.localeCompare(b.file));
}

// The divergence ledger: every caller whose pin is NOT the family pin,
// with the one-line reason the both-directions shape requires. A new
// divergence without a row here is a red test naming the caller; a row
// whose caller no longer diverges is a stale entry and also red, so the
// table cannot outlive the divergence it explains.
const DIVERGENT_PINS = [
  {
    file: 'scorecard.yml',
    reusable: 'reusable-scorecard.yml',
    pin: 'cfe3dcacb317e67ccf3701c98bc0416a7712cfbf',
    reason: 'deliberate: 838f6b36 (2026-09-17) bumped scorecard to cfe3dcac for dd836e8, which pins ossf/scorecard-action v2.4.4 pulling from ghcr.io - the #712 GCR-billing outage fix the 220beeeb family pin does not carry',
  },
];

test('the workflow tree still delegates to kubestellar/infra reusables', () => {
  const callers = infraCallers();
  // The recorded landscape is ten call sites across ten files (issue
  // #1457's table). Zero callers means the extraction broke or the
  // repository stopped using infra reusables wholesale - either way the
  // remaining assertions would pass vacuously, so pin the floor.
  assert.ok(
    callers.length >= 10,
    `implausibly few infra callers found (${callers.length}) - the extraction is likely broken, or the repository removed its infra reusable delegation`,
  );
  assert.strictEqual(
    new Set(callers.map((c) => c.file)).size,
    callers.length,
    'a workflow file delegating to kubestellar/infra twice would double-count; the recorded shape is one call site per file',
  );
});

test('the pin set is exactly the family pin plus the explained divergences', () => {
  const callers = infraCallers();
  const family = familyPin(callers);
  assert.ok(
    family.count >= 2,
    `the family pin should be shared by at least two callers (found ${family.count} on ${family.pin}); a single-pin landscape means the family/divergence split lost its meaning`,
  );

  const divergent = callers.filter((c) => c.pin !== family.pin);
  const ledger = DIVERGENT_PINS.map(({ file, pin }) => `${file}@${pin}`);
  const actual = divergent.map((c) => `${c.file}@${c.pin}`);

  // Direction 1: every tree divergence is explained in the ledger.
  for (const entry of actual) {
    assert.ok(
      ledger.includes(entry),
      `${entry} diverges from the family pin ${family.pin} with no DIVERGENT_PINS row. Either explain the divergence in tests/infra-pin-landscape-drift.test.mjs's ledger (citing the commit/issue that made it deliberate) or align the caller back to the family pin`,
    );
  }
  // Direction 2: every ledger row names a live, still-divergent caller.
  for (const entry of ledger) {
    assert.ok(
      actual.includes(entry),
      `the DIVERGENT_PINS row for ${entry} is stale: that caller no longer exists or no longer diverges from the family pin ${family.pin}. Remove the row in the same PR that realigned the caller`,
    );
  }
  // A third pin appearing anywhere (family, explained, or not) is the
  // headline case the issue files: the tree must hold exactly the
  // family pin plus the ledger's explained pins, nothing else.
  assert.deepStrictEqual(
    [...new Set(callers.map((c) => c.pin))].sort(),
    [...new Set([family.pin, ...DIVERGENT_PINS.map((r) => r.pin)])].sort(),
    'the tree carries an infra pin that is neither the family pin nor a ledger-explained divergence - update the ledger (with a reason) or realign the caller',
  );
});

test('every divergent pin row names its caller and reusable correctly', () => {
  const callers = infraCallers();
  const family = familyPin(callers);
  for (const row of DIVERGENT_PINS) {
    const live = callers.find((c) => c.file === row.file);
    assert.ok(
      live,
      `the DIVERGENT_PINS row names ${row.file}, which no longer delegates to kubestellar/infra - remove the stale row`,
    );
    assert.strictEqual(
      live.reusable,
      row.reusable,
      `the DIVERGENT_PINS row for ${row.file} names reusable ${row.reusable} but the file delegates to ${live.reusable} - keep the ledger aligned with the tree`,
    );
    assert.notStrictEqual(
      live.pin,
      family.pin,
      `the DIVERGENT_PINS row for ${row.file} no longer diverges from the family pin - remove the stale row`,
    );
    assert.ok(
      row.reason.trim().length > 20,
      `the DIVERGENT_PINS row for ${row.file} must carry a real one-line reason, not a placeholder`,
    );
  }
});

test('the maintenance runbook documents the pin-landscape gate', () => {
  // The runbook subsection rides the same PR as the gate (the issue's
  // same-PR obligation): the operator reading maintenance.md must find
  // the gate and the responder contract for a red run.
  const maintenance = readFileSync(
    new URL('../runbooks/scheduled-scan-alert-gap/maintenance.md', import.meta.url),
    'utf8',
  );
  assert.ok(
    maintenance.includes('infra-pin-landscape-drift'),
    'runbooks/scheduled-scan-alert-gap/maintenance.md must document tests/infra-pin-landscape-drift.test.mjs (the pin-landscape subsection, issue #1457)',
  );
  assert.ok(
    /family pin/i.test(maintenance),
    'the maintenance runbook must teach the family-pin/divergence-ledger vocabulary the gate enforces',
  );
});
