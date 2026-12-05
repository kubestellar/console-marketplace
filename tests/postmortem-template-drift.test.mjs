import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the postmortem cross-reference between runbooks/registry-incident-response.md
// and runbooks/postmortem-template.md (the [operations] finding folded into issue #1110).
// The runbook told responders to fill the template's "Follow-up actions" section, but
// the template's section has always been named "Action Items" (both files landed together
// in 42ae5df with the mismatch already present), so the two mandated prevention rows
// (required_status_checks for Validate JSON / Marketplace Quality Gate, and additional
// validate_marketplace.py validation) had nowhere obvious to land: the one completed
// postmortem (postmortems/2026-09-17-scorecard-gcr-billing-gate-outage.md) followed the
// template and contains neither mandated row.
//
// These tests fail when:
//   - the section name the runbook quotes does not exist as a heading in the template
//     (the original defect; a future rename of the template's section must update the
//     runbook in the same PR);
//   - either mandated minimum bullet disappears from the runbook's postmortem section;
//   - the template's Action Items section loses its mandated-rows hint, so a responder
//     who never opens the runbook cannot find the two rows.

const runbook = readFileSync(new URL('../runbooks/registry-incident-response.md', import.meta.url), 'utf8');
const template = readFileSync(new URL('../runbooks/postmortem-template.md', import.meta.url), 'utf8');

// Extract the runbook's "## Postmortem Template" section (the only place that
// instructs a responder which template section to fill).
const section = runbook.split('## Postmortem Template', 2)[1].split('\n## ', 1)[0];

test('the runbook quotes a template section that exists as a heading', () => {
  // The runbook names the template section in bold: **Action Items**.
  const match = section.match(/\*\*([A-Za-z ]+)\*\* section should reference/);
  assert.ok(match, 'runbook must phrase the instruction as "**<Section>** section should reference"');
  const quoted = match[1].trim();
  const headings = [...template.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
  assert.ok(
    headings.includes(quoted),
    `runbook quotes template section "${quoted}" but the template's headings are: ${headings.join(', ')}`,
  );
});

test('the runbook does not reference the never-existent "Follow-up actions" section', () => {
  assert.doesNotMatch(
    section,
    /Follow-up actions/,
    'the original defect: the template section is "Action Items", never "Follow-up actions"',
  );
});

test('the runbook mandates the required_status_checks prevention row', () => {
  assert.match(
    section,
    /required_status_checks/,
    'the mandated minimum: postmortems for content incidents must consider branch protection',
  );
  assert.match(
    section,
    /Marketplace Quality Gate/,
    'the mandated minimum must name the gates it covers',
  );
});

test('the runbook mandates the validate_marketplace.py prevention row', () => {
  assert.match(
    section,
    /validate_marketplace\.py/,
    'the mandated minimum: postmortems must consider earlier validator coverage',
  );
});

test('the template keeps its Action Items section', () => {
  assert.match(
    template,
    /^## Action Items$/m,
    'the template section was renamed; update registry-incident-response.md in the same PR',
  );
});

test("the template's Action Items hint keeps the mandated rows visible", () => {
  const actionItems = template.split('## Action Items', 2)[1].split('\n## ', 1)[0];
  assert.match(
    actionItems,
    /required_status_checks/,
    'the Action Items hint must keep naming required_status_checks (the registry-incident-response.md minimum)',
  );
  assert.match(
    actionItems,
    /validate_marketplace\.py/,
    'the Action Items hint must keep naming validate_marketplace.py (the registry-incident-response.md minimum)',
  );
});
