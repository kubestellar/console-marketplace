import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the 2026-12-04..09 startup_failure burst's closing analysis (issue
// #1272, the runbook's own recorded open remainder): the postmortem document
// must exist in runbooks/postmortems/, follow postmortem-template.md's
// section set, stay linked from the postmortems README's index table, and
// stay linked from the runbook's postmortem-remainder paragraph. Before this
// suite landed, the remainder paragraph ended at "is the recorded open
// remainder; this section is the timeline it would build from" with nothing
// behind it - the same shape the scorecard outage's postmortem gap had
// (issue #772's class: a threshold-cleared incident closed with no closing
// analysis). These tests pin the delivered state so it cannot slide back
// unnoticed, the same shape tests/postmortem-template-drift.test.mjs holds
// for the template cross-reference.
const POSTMORTEM_PATH = new URL(
  '../runbooks/postmortems/2026-12-04-pull-request-target-startup-failure-burst.md',
  import.meta.url,
);
const postmortem = existsSync(POSTMORTEM_PATH)
  ? readFileSync(POSTMORTEM_PATH, 'utf8')
  : '';
const readmeIndex = readFileSync(
  new URL('../runbooks/postmortems/README.md', import.meta.url),
  'utf8',
);
const runbook = readFileSync(
  new URL('../runbooks/scheduled-scan-alert-gap/incident-class.md', import.meta.url),
  'utf8',
);
const template = readFileSync(
  new URL('../runbooks/postmortem-template.md', import.meta.url),
  'utf8',
);

test('the burst postmortem document exists', () => {
  assert.ok(
    postmortem.length > 0,
    'runbooks/postmortems/2026-12-04-pull-request-target-startup-failure-burst.md is missing; the runbook\'s postmortem-remainder paragraph (issue #1272) names it as delivered - re-file it from the runbook\'s 2026-12-09 end section rather than leaving the remainder open',
  );
});

test('the burst postmortem follows the template section set', () => {
  // The template's own title heading is the copy-me placeholder
  // "Postmortem: \<Title\>" (escaped in the source); every completed
  // postmortem replaces it with its real title line, so it is excluded.
  const templateHeadings = [...template.matchAll(/^## (.+)$/gm)]
    .map((m) => m[1].trim())
    .filter((h) => !h.startsWith('Postmortem:'));
  for (const heading of templateHeadings) {
    assert.match(
      postmortem,
      new RegExp(`^## ${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'),
      `the postmortem is missing the template's "## ${heading}" section; postmortem-template.md is the single source of truth for the shape (registry-incident-response.md#postmortem-template)`,
    );
  }
});

test('the burst postmortem carries the template front matter', () => {
  assert.match(
    postmortem,
    /^\*\*Date of incident:\*\*/m,
    'the postmortem must open with the template\'s front-matter fields (Date of incident)',
  );
  assert.match(
    postmortem,
    /^\*\*Severity:\*\* P\d/m,
    'the postmortem must state a severity on the template\'s P1-P4 scale',
  );
});

test('the burst postmortem keeps its boundary facts reproducible', () => {
  // The four Actions-API run ids the whole window boundary hangs on: the
  // pre-window last success, the last in-class failure, the owner's
  // policy-fix verification run, and the first post-fix success. Dropping
  // any of them makes the duration claim unverifiable from the document.
  for (const runId of ['46590673793', '48291853975', '48338932490', '48349358914']) {
    assert.ok(
      postmortem.includes(runId),
      `the postmortem no longer cites boundary run ${runId}; re-verify against the Actions API before rewording (the runbook\'s 2026-12-09 end section is the recorded source)`,
    );
  }
  assert.match(
    postmortem.replace(/\s+/g, ' '),
    /Dec 4: 49, Dec 5: 54, Dec 6: 63, Dec 7: 60, Dec 8: 97, Dec 9: 39 — 362 runs/,
    'the postmortem no longer carries the per-day closed totals (49/54/63/60/97/39 = 362 by unique run id); re-derive them before rewording (the runbook\'s end section and the SLO 12 row both pin the same figures)',
  );
});

test('the postmortems README indexes the burst postmortem', () => {
  assert.match(
    readmeIndex,
    /\| 2026-12-04 \| \[`pull_request_target` `startup_failure` burst — org-wide Actions event-policy gate\]\(\.\/2026-12-04-pull-request-target-startup-failure-burst\.md\) \| P3 \|/,
    'the postmortems README index table no longer rows the 2026-12-04 burst postmortem; the index is the only place a responder who never opens the runbook can find the closing analysis',
  );
});

test('every file in runbooks/postmortems/ has an index row', () => {
  const rows = [...readmeIndex.matchAll(/\]\(\.\/([^)]+\.md)\)/g)].map((m) => m[1]);
  assert.ok(
    rows.length >= 2,
    'the postmortems README index table has fewer than two document rows; the index is drifting from the directory',
  );
  for (const row of rows) {
    assert.ok(
      existsSync(new URL(`../runbooks/postmortems/${row}`, import.meta.url)),
      `the README index rows ${row} but runbooks/postmortems/ does not contain it; keep the index and the directory in lockstep`,
    );
  }
});

test('the runbook remainder paragraph links the delivered postmortem', () => {
  assert.match(
    runbook,
    /postmortem remainder/,
    'the runbook no longer records the postmortem remainder paragraph at all (tests/workflow-failure-issue.runbook.test.mjs pins its presence too)',
  );
  assert.ok(
    /\*\*That remainder is now delivered:\*\*\s+\[`postmortems\/2026-12-04-pull-request-target-startup-failure-burst\.md`\]/.test(
      runbook.replace(/\s+/g, ' '),
    ),
    'the runbook\'s postmortem-remainder paragraph no longer marks the remainder delivered; keep the link so the paragraph does not read as an open item the postmortem already closed (issue #1272)',
  );
});
