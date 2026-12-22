// Guards both halves of the retired-workflow badge ratchet (issue
// #1334, the owner ruling "approve as a ratchet: record the baseline
// now, fail only on increases, warning-only for one release then
// enforce"): the badge-ratchet mode (the stale-badge class - the
// retired `Unit Tests` workflow's only recorded run is the 2026-05-30
// failure, so GitHub pins its badge to `failing` until a maintainer
// records a passing run, #766's closing step that never ran) has
// landed in scripts/startup_failure_patrol.sh with its twelve-case
// regression section, and the patrol workflow must keep invoking it.
// The same both-directions shape the stuck-queued wiring pins (issue
// #1308) use: while the step is absent, the runbook's manual command
// is the class's only detector and that state must stay documented;
// when the step lands, these same pins hold the wired state, so the
// wiring can never silently disappear again.
//
// The pin set covers every surface that states the class's coverage:
// the runbook's detector-classes section, the patrol script's mode
// and its committed baseline, and the workflow's executed invocation.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPatrolScript } from './patrol_script_text.mjs';
import test from 'node:test';

const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/detector-classes.md', import.meta.url),
  'utf8',
);
const script = readPatrolScript();
const workflow = readFileSync(
  new URL('../.github/workflows/startup-failure-patrol.yml', import.meta.url),
  'utf8',
);

// The stale-badge section of the scheduled-scan runbook: everything
// below is pinned within one section so a heading rename fails loudly
// here first.
const badgeSection = () =>
  runbook.split(
    '## The retired workflow whose badge never cleared (stale-badge ratchet class)',
    2,
  )[1]?.split('\n## ', 1)[0];

// A non-comment executed invocation of the mode in the workflow: a
// comment mentioning the mode does not wire it (the family's standard
// keying, from the stuck-queued and funnel pins).
const wiredInWorkflow = () =>
  workflow
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes('badge-ratchet'));

// ── The tested half stays shipped and documented ──

test('the runbook documents the stale-badge class with its guard mode', () => {
  const section = badgeSection();
  assert.ok(
    section,
    'the runbook must keep a stale-badge section (heading "The retired workflow whose badge never cleared (stale-badge ratchet class)"): without it the retired workflow\'s stuck badge (#766\'s unrun closing step) has no documented detection path',
  );
  assert.match(
    section,
    /badge-ratchet/,
    'the stale-badge section must name the badge-ratchet mode as the guard holding the class\'s count (issue #1334\'s script half)',
  );
  // The badge-is-the-newest-run mechanics is the load-bearing "why" of
  // this section (a passing run, not a code change, is what clears
  // it); pin it so the section cannot degrade into a generic stub.
  assert.match(
    section.replace(/\s+/g, ' '),
    /newest run's conclusion/,
    'the section must keep the badge-pinning mechanics: GitHub pins a workflow\'s badge to its newest run\'s conclusion, which is why the 2026-05-30 failure keeps the badge red',
  );
});

test('the patrol script ships the badge-ratchet mode the runbook names', () => {
  assert.match(
    script,
    /badge-ratchet\)/,
    'the patrol script must keep the badge-ratchet mode; the runbook\'s stale-badge section and the #1334 ruling both name it',
  );
  // The dead-query-reds-the-detector polarity is the mode's
  // load-bearing exit arm (a dead query must never read as an
  // at-baseline pass); pin the unparsable arm the regression suite
  // exercises so it cannot be dropped while the mode survives.
  assert.match(
    script,
    /badge-ratchet: unparsable total_count/,
    'the mode must keep its fatal unparsable-total arm: a corrupt response reading as an at-baseline pass is the failure shape the mode\'s exit-status note documents',
  );
});

test('the committed baseline is recorded and names its evidence', () => {
  // The ruling's "record the baseline now": the constant must exist
  // and carry the recorded census (1: the 2026-05-30 failure), with
  // the ratchet-down move documented at the constant.
  assert.match(
    script,
    /BADGE_RATCHET_BASELINE_DEFAULT=1\b/,
    'the committed BADGE_RATCHET_BASELINE_DEFAULT must stay 1 (the retired workflow\'s run census at the ratchet\'s landing: exactly one failure, the 2026-05-30 run); after a maintainer records a passing run, lower it to 0 in the same change',
  );
});

test('the warning-only grace period closed and the enforced state is pinned', () => {
  // The ruling's "warning-only for one release then enforce": the
  // grace period closed 2026-12-22 and the constant now holds the
  // enforced state (the #1200 WARNING_ONLY flip shape, landed for
  // #1200 as PR #1299). Both directions: this pin holds the constant
  // at false so the grace period cannot be silently re-opened, and
  // the increase diagnostic below keeps the enforced arm reachable.
  assert.match(
    script,
    /BADGE_RATCHET_WARNING_ONLY_DEFAULT=false\b/,
    'the BADGE_RATCHET_WARNING_ONLY_DEFAULT constant must stay false: the ruling on #1334\'s one-release grace period closed 2026-12-22 (the enforcement flip landed with its evidence recorded in the detector-classes triage section); re-opening the grace period needs that record updated in the same change',
  );
  // The runbook section must state the enforced state with its flip
  // date, not present the grace period as still open - the same
  // closed-state pin the #1200 flip left behind.
  const section = badgeSection();
  assert.ok(section, 'the stale-badge section must exist');
  assert.match(
    section,
    /landed 2026-12-22/,
    'the stale-badge section\'s triage must record the enforcement flip with its landing date (2026-12-22), so the closed grace period is dated, not open-ended',
  );
  assert.doesNotMatch(
    section,
    /after one green release window, flip/,
    'the triage section must not keep the pre-flip instruction "after one green release window, flip ..." - the flip landed 2026-12-22 and a reader following the stale instruction would think the ratchet is still warning-only',
  );
  // The enforced arm must exist and be reachable: while the grace
  // period holds, an increase warns; the flip must make the same
  // increase exit 1. Pin the exit so the flip cannot become a no-op.
  assert.match(
    script,
    /the retired Unit Tests workflow's red-run count increased/,
    'the mode must keep its increase diagnostic (the only line that names what the ruling\'s gate exists to catch); the enforced arm exits 1 on it',
  );
});

// ── The wiring state stays honest ──

test('the wired state stays wired: the patrol workflow invokes the mode', () => {
  // Both directions: while the step is absent, the runbook's manual
  // fallback must stay the documented detector; once the step lands,
  // this pin holds it there, so the wiring can never silently
  // disappear (the shape that lost the mcp sibling its first two
  // trackers).
  if (!wiredInWorkflow()) {
    const section = badgeSection();
    assert.ok(section, 'the stale-badge section must exist');
    assert.match(
      section.replace(/\s+/g, ' '),
      /The mode is not yet invoked by any workflow/,
      'while startup-failure-patrol.yml invokes no badge-ratchet, the section must say so: a reader who assumes a daily ratchet exists skips the manual check',
    );
    return;
  }
  assert.ok(
    wiredInWorkflow(),
    'the patrol workflow must keep its executed badge-ratchet invocation: the runbook documents the daily 08:13 UTC cron as the class\'s detector (issue #1334\'s workflow half)',
  );
});

test('the workflow step carries the console guard shape', () => {
  if (!wiredInWorkflow()) return;
  // The guard shape (issue #1330): a burst-step failure above the
  // ratchet step must not skip the ratchet, and a dead list query
  // (the shared API path) must still skip it honestly.
  const idx = workflow.split('\n').findIndex((line) =>
    line.includes('startup_failure_patrol.sh badge-ratchet'),
  );
  assert.ok(idx >= 0, 'the executed badge-ratchet run line must exist');
  const before = workflow.slice(0, workflow.split('\n').slice(0, idx + 1).join('\n').length);
  assert.match(
    before,
    /if: always\(\) && steps\.list\.outcome == 'success'/,
    'the badge-ratchet step must keep the console guard shape (if: always() && steps.list.outcome == \'success\'): a burst-step failure must not skip the ratchet, and a dead list query must (issue #1330\'s guard, the same shape the stuck step carries)',
  );
});
