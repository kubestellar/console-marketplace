// Guards the wiring-state half of the run-that-never-starts count mode
// (issue #1308, the port of homebrew-tap #973 and kubestellar-mcp #1552):
// scripts/startup_failure_patrol.sh gained the tested
// stuck-queued-count mode, but no workflow invokes it - the wiring half
// (a "Check for stuck queued runs" step in the patrol job of
// startup-failure-patrol.yml, deduping onto a stable
// "Workflow failure: run stuck in queued and never started" title and
// exiting 1 on a non-zero count) lives under .github/workflows/, which
// the landing lane's token cannot push. Until that step lands, the
// runbook's manual command is the only detector for the class, and that
// state must stay DOCUMENTED: a reader who finds the stuck-queued
// section must see the caveat, not assume a nightly guard exists.
// These pins hold both halves of that state together, the same
// both-directions shape tests/funnel-guard-wiring-drift.test.mjs used
// for the funnel job and tests/scheduled-workflow-liveness-doc-drift.test.mjs
// for the liveness record: while the step is absent, the caveat must
// stay; when the step lands, these same pins fail until the caveat, the
// SLO 20 row and the status note flip in the same change, so the
// remainder can never silently disappear again.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/detector-classes.md', import.meta.url),
  'utf8',
);
const slo = readFileSync(
  new URL('../runbooks/SLO.md', import.meta.url),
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
const readme = readFileSync(
  new URL('../README.md', import.meta.url),
  'utf8',
);

// The stuck-queued section of the detector-classes runbook: everything
// below is pinned within one section so a heading rename fails loudly
// here first.
const stuckSection = () =>
  runbook.split(
    '## Workflow runs stuck in queued (the run-that-never-starts class)',
    2,
  )[1]?.split('\n## ', 1)[0];

// The wiring act: a step in startup-failure-patrol.yml must invoke the
// tested mode on an executed (non-comment) line. A comment mentioning
// the mode does not wire it, and any wiring shape that calls the tested
// mode flips the state.
const wired = /stuck-queued-count/.test(
  workflow
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n'),
);

// ── The tested half stays shipped and documented ──

test('the runbook documents the stuck-queued class with its count mode', () => {
  const section = stuckSection();
  assert.ok(
    section,
    'the runbook must keep a stuck-queued section (heading "Workflow runs stuck in queued (the run-that-never-starts class)"): without it the class every detector here is blind to (a zombie queued run updates the newest-run age, so the liveness leg reads it as alive) has no documented detection path',
  );
  assert.match(
    section,
    /stuck-queued-count/,
    'the stuck-queued section must name the stuck-queued-count mode as the tested half (issue #1308)',
  );
  assert.match(
    section,
    /updates that timestamp/,
    'the section must keep the liveness-leg blind-spot proof (a zombie queued run updates the newest-run age): it is what makes this class distinct from the never-started liveness class above it, and dropping it is how the two get conflated',
  );
});

test('the patrol script ships the stuck-queued-count mode the runbook names', () => {
  assert.match(
    script,
    /stuck-queued-count\)/,
    'the patrol script must keep the stuck-queued-count mode; the runbook section and the #1308 spec both name it',
  );
  // The mode's dead-query-fatal contract (a dead query must never read
  // as a clean queue) is the load-bearing exit-status arm; pin the
  // script's own error lines so a removal of either arm fails here.
  assert.match(
    script,
    /stuck-queued-count: gh api failed/,
    'the mode must keep its fatal failed-query arm: a dead query reporting a clean queue is the failure shape the exit-1 contract exists to prevent',
  );
  assert.match(
    script,
    /stuck-queued-count: unparsable total_count/,
    'the mode must keep its fatal unparsable-total arm: a corrupt response must not print as a count',
  );
});

test('the stuck-queued section carries the manual fallback command', () => {
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.match(
    section,
    /startup_failure_patrol\.sh stuck-queued-count/,
    'the manual-detection block must invoke the patrol script\'s stuck-queued-count mode',
  );
});

// ── The wiring state stays honest in both directions ──

test('the wiring state cannot lie in the unwired direction: the caveat stays while no workflow invokes the mode', () => {
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  if (!wired) {
    // Whitespace-flattened: the caveat sentence wraps across lines in
    // the runbook, and an unflattened match is vacuously false (the
    // #1263 wrapped-sentence lesson).
    assert.match(
      section.replace(/\s+/g, ' '),
      /The mode is not yet invoked by any workflow/,
      'no executed line of startup-failure-patrol.yml invokes stuck-queued-count, so the stuck-queued Status paragraph must keep the not-yet-wired caveat: without it a reader assumes a nightly guard exists while the manual command is the only detector (issue #1308)',
    );
  }
});

test('the wiring state cannot lie in the wired direction either: no unwired runbook claim once the step lands', () => {
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  if (wired) {
    assert.doesNotMatch(
      section.replace(/\s+/g, ' '),
      /The mode is not yet invoked by any workflow/,
      'startup-failure-patrol.yml now invokes stuck-queued-count, so the stuck-queued Status paragraph must drop the not-yet-wired caveat and describe the landed step in the same change (flip this suite\'s wired state, the SLO 20 row, the SLO 20 status note and the README row together; issue #1308)',
    );
  }
});

test('SLO 20 tracks the class with the unwired state spelled out', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 20 |'));
  assert.ok(
    row,
    'the SLO table must have a row 20 for the run-that-never-starts count class',
  );
  assert.match(
    row,
    /stuck-queued-count/,
    'SLO 20 must name the stuck-queued-count mode as the tested half',
  );
  if (wired) {
    assert.doesNotMatch(
      row,
      /not yet wired/,
      'startup-failure-patrol.yml invokes stuck-queued-count but SLO 20 still says the workflow half is not yet wired; flip the row to the wired state in the wiring PR (issue #1308)',
    );
  } else {
    assert.match(
      row,
      /not yet wired/,
      'SLO 20 must state that the workflow half is not yet wired while no executed line of startup-failure-patrol.yml invokes stuck-queued-count; the row is documenting live coverage that does not exist',
    );
  }
});

test('the SLO 20 status note matches the wiring state', () => {
  const note = slo
    .split('## Reviewing These SLOs', 2)[0]
    .split('- **SLO 20**', 2)[1];
  assert.ok(
    note,
    'the SLO Status Notes must carry a SLO 20 bullet',
  );
  const noteBody = note.split('- **SLO')[0];
  assert.match(
    noteBody,
    /stuck-queued-count/,
    'the SLO 20 note must name the stuck-queued-count mode',
  );
  if (wired) {
    assert.doesNotMatch(
      noteBody.replace(/\s+/g, ' '),
      /token cannot push/,
      'startup-failure-patrol.yml invokes stuck-queued-count but the SLO 20 note still explains the wiring as unpublishable; rewrite the note for the wired state in the wiring PR (issue #1308)',
    );
  } else {
    assert.match(
      noteBody.replace(/\s+/g, ' '),
      /cannot push/,
      'the SLO 20 note must keep explaining why the workflow half is unwired (the landing lane\'s token cannot push workflow files) while the step is absent, so a reader knows where the remainder lives',
    );
  }
});

test('the README runbooks table indexes the stuck-queued row with its unwired state', () => {
  const row = readme
    .split('\n')
    .find((line) => line.includes('stuck in `queued` and never starts'));
  assert.ok(
    row,
    'the README runbooks table must have a row for the run-that-never-starts count class, pointing at the stuck-queued section',
  );
  assert.match(
    row,
    /scheduled-scan-alert-gap\/detector-classes\.md#workflow-runs-stuck-in-queued-the-run-that-never-started-class/,
    'the README row must deep-link the stuck-queued section anchor',
  );
  assert.match(
    row,
    /stuck-queued-count/,
    'the README row must name the stuck-queued-count manual fallback',
  );
  if (wired) {
    assert.doesNotMatch(
      row,
      /not yet wired/,
      'startup-failure-patrol.yml invokes stuck-queued-count but the README row still says the workflow step is not yet wired; flip the row in the wiring PR (issue #1308)',
    );
  } else {
    assert.match(
      row,
      /not yet wired/,
      'the README row must keep stating the workflow step is not yet wired while no executed line of startup-failure-patrol.yml invokes stuck-queued-count',
    );
  }
});

test('the runbook keeps naming the regression suite that pins the mode', () => {
  const section = stuckSection();
  assert.ok(section, 'the stuck-queued section must exist');
  assert.match(
    section,
    /test_startup_failure_patrol\.sh/,
    'the stuck-queued section must keep naming scripts/test_startup_failure_patrol.sh, so an operator triaging a stuck-queued alarm can find the mode\'s guarantees in one hop',
  );
  assert.match(
    section,
    /#1308/,
    'the section must keep citing issue #1308, the class\'s tracker, so the wiring half keeps its home',
  );
});
