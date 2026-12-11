// Guards the wiring-state half of the Contribute-funnel guard (issue #1287,
// the re-filed wiring half of #1202): the check-issue-urls mode (the
// closed-tracker funnel class's guard, twice hand-fixed #1121/#1194) has
// landed in scripts/startup_failure_patrol.sh with its regression section,
// but no workflow invokes it - issue #1202 closed on the script + test
// halves alone (PR #1209's closing keyword) and the wiring half had no
// tracker until #1287. Until the funnel job lands in
// startup-failure-patrol.yml, the runbook's manual command is the only
// detector for the class, and that state must stay DOCUMENTED: a reader who
// finds the funnel section must see the caveat, not assume a nightly guard
// exists. These pins hold both halves of that state together, the same
// both-directions shape the liveness record pins used for issue #1281:
// while the job is absent, the caveat must stay; when the job lands, these
// same pins fail until the caveat and the Status paragraph flip in the
// same change, so the remainder can never silently disappear again.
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

// The funnel section of the scheduled-scan runbook: everything below is
// pinned within one section so a heading rename fails loudly here first.
const funnelSection = () =>
  runbook.split(
    '## Marketplace Contribute funnel: stale tracker links',
    2,
  )[1]?.split('\n## ', 1)[0];

// ── The tested half stays shipped and documented ──

test('the runbook documents the Contribute-funnel class with its guard mode', () => {
  const section = funnelSection();
  assert.ok(
    section,
    'the runbook must keep a Contribute-funnel section (heading "Marketplace Contribute funnel: stale tracker links"): without it the twice-hand-fixed class (#1121, #1194) has no documented detection path',
  );
  assert.match(
    section,
    /check-issue-urls/,
    'the funnel section must name the check-issue-urls mode as the guard holding the hand-fixed state (#1202\'s script half)',
  );
  assert.match(
    section,
    /help-wanted/,
    'the section must keep the status: "help-wanted" scope note: only help-wanted entries promise live work, the ruling that keeps the 33 closed history links out of scope',
  );
});

test('the patrol script ships the check-issue-urls mode the runbook names', () => {
  assert.match(
    script,
    /check-issue-urls\)/,
    'the patrol script must keep the check-issue-urls mode; the runbook\'s funnel section and the #1202/#1287 specs both name it',
  );
  // The mode's fatal-on-parse-error contract (a dead check must never
  // report a false all-clear) is the load-bearing exit-status arm; the
  // section's manual-detection block documents it, so pin the docstring
  // claim to the mode's own error arms staying present.
  assert.match(
    script,
    /check-issue-urls: registry not found/,
    'the mode must keep its fatal registry-not-found arm: a dead check reporting all-clear is the failure shape the section\'s exit-status note documents',
  );
});

test('the funnel section carries the manual fallback command', () => {
  const section = funnelSection();
  assert.ok(section, 'the funnel section must exist');
  assert.match(
    section,
    /startup_failure_patrol\.sh check-issue-urls/,
    'the Detecting-it-manually block must invoke the patrol script\'s check-issue-urls mode: until the wiring lands (issue #1287) this command is the class\'s only detector',
  );
});

// ── The wiring state stays honest (the #1287 both-directions core) ──

test('the unwired state stays documented: the manual command is named as the only detector', () => {
  // While the funnel job is absent from startup-failure-patrol.yml, the
  // runbook's Status paragraph must keep saying so: "Until the wiring
  // lands, the manual check below is the detector." Dropping the caveat
  // while the job is still absent is how a reader assumes a nightly guard
  // exists (the exact reader dead-end the funnel guard exists to prevent).
  const section = funnelSection();
  assert.ok(section, 'the funnel section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /Until the wiring lands, the manual check below is the detector/,
    'the funnel Status paragraph must keep the wiring caveat: no workflow runs check-issue-urls today (issue #1287 tracks the job spec), so the manual command is the only detector and the runbook must not imply otherwise',
  );
  assert.match(
    section,
    /#1287/,
    'the Status paragraph must cite the wiring half\'s live tracker (#1287): the pre-#1287 text pointed only at #1202, which closed on the script half and left the wiring remainder with no home',
  );
});

test('the wiring state cannot lie in the other direction either: no unwired runbook claim once the job lands', () => {
  // The inverse arm of the both-directions pin: if startup-failure-patrol.yml
  // gains a job that runs check-issue-urls, the caveat sentence above must
  // go in the same change (flip the Status paragraph to the landed state,
  // the way the liveness record pins flipped for #1281). While the job is
  // absent this assertion is vacuous; it exists so the landing PR cannot
  // add the job and leave the "manual check is the detector" claim behind.
  const wired = /check-issue-urls/.test(workflow);
  if (wired) {
    const section = funnelSection();
    assert.ok(section, 'the funnel section must exist');
    // Whitespace-flattened, the same as the unwired arm above: the caveat
    // sentence wraps across lines in the runbook, and an unflattened
    // doesNotMatch is vacuously true (the #1263 wrapped-sentence lesson).
    assert.doesNotMatch(
      section.replace(/\s+/g, ' '),
      /Until the wiring lands, the manual check below is the detector/,
      'startup-failure-patrol.yml now runs check-issue-urls, so the funnel Status paragraph must drop the unwired caveat and describe the landed job in the same change (the #1281 flip shape; issue #1287)',
    );
  }
});

test('the funnel job spec stays named for the workflows lane that lands it', () => {
  // #1287 carries the exact YAML; the runbook points at it so an applying
  // lane or maintainer has one home. The patrol workflow itself must NOT
  // run the mode until that spec lands (that is the unwired state pinned
  // above); this pin just keeps the workflow honest about which jobs it
  // carries - a funnel job appearing here without the runbook flip fails
  // the previous test, and the runbook citing a spec that no longer
  // matches the workflow fails this one.
  assert.doesNotMatch(
    workflow,
    /check-issue-urls/,
    'startup-failure-patrol.yml runs check-issue-urls but the runbook still documents the unwired state: land the job and flip the funnel Status paragraph together (issue #1287)',
  );
});

test('the owner-ruling state note stays scoped to the ruled entries', () => {
  // The five stale lines are the 2026-12-08 owner ruling's accepted state,
  // not a regression; the note is what keeps a future reader of the
  // manual check (or the landed job's output) from re-filing #1121/#1194.
  // If the ruling's remainder is ever resolved (new open trackers, a stub
  // funnel shape, or an invariant change), this note and the mode's
  // output change in the same PR - until then both must stay.
  const section = funnelSection();
  assert.ok(section, 'the funnel section must exist');
  assert.match(
    section.replace(/\s+/g, ' '),
    /accepted state under the ruling/,
    'the Current state note must keep the owner-ruling scoping: the five stale lines are the ruled stub state, not a re-opening of the #1121/#1194 gap',
  );
  assert.match(
    section,
    /kubeflow-monitoring/,
    'the note must keep naming the ruled entries: the manual check prints exactly these five lines on every run, and the note is what tells a reader they are expected',
  );
});
