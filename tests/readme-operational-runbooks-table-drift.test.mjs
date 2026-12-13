import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the README's Operational Runbooks table shape (issue #1348): commit
// eda2077 (PR #1337) inserted the squash-merge-orphan row with an extra empty
// leading cell and dropped the leading pipe of the render-smoke row, so one
// row rendered with a shifted Situation column and the other fell out of the
// table entirely. No suite pinned the table's structure - the wiring-drift
// suites pin named rows' content - so the malformed edit passed every gate.
// These tests pin the structure itself: every row between the table header
// and the first blank line carries exactly the header's pipe count, so a
// row-shifting edit fails its own PR instead of silently degrading the
// incident-triage index.
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const lines = readme.split('\n');

const headerIndex = lines.findIndex((line) => line.trim() === '| Situation | Runbook |');
assert.ok(headerIndex >= 0, 'the Operational Runbooks table header must exist in the README');

const separator = lines[headerIndex + 1] ?? '';
assert.match(
  separator,
  /^\|[-| ]+\|$/,
  'the table header must be followed by a markdown separator row',
);
const headerPipeCount = (separator.match(/\|/g) ?? []).length;

function tableRows() {
  const rows = [];
  for (let i = headerIndex + 2; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') break;
    rows.push({ index: i + 1, line });
  }
  return rows;
}

test('every row of the Operational Runbooks table carries the header pipe count', () => {
  const rows = tableRows();
  assert.ok(rows.length > 0, 'the table must have at least one data row');
  for (const { index, line } of rows) {
    const pipes = (line.match(/\|/g) ?? []).length;
    assert.equal(
      pipes,
      headerPipeCount,
      `README line ${index} has ${pipes} pipes but the table header has ${headerPipeCount}: ` +
        'a row with a different pipe count breaks out of the table or shifts its columns ' +
        '(the #1337 squash-merge-orphan edit class, issue #1348)',
    );
  }
});

test('every row of the table starts with a leading pipe', () => {
  const rows = tableRows();
  for (const { index, line } of rows) {
    assert.match(
      line,
      /^\|/,
      `README line ${index} does not start with a pipe: a row missing its leading pipe ` +
        'renders as paragraph text outside the table (the render-smoke row class, issue #1348)',
    );
  }
});

test('no row renders an empty Situation cell', () => {
  const rows = tableRows();
  for (const { index, line } of rows) {
    assert.doesNotMatch(
      line,
      /^\|\s*\|/,
      `README line ${index} starts with an empty cell: a row whose Situation cell is empty ` +
        'shifts its columns and leaves the triage entry unfindable by situation ' +
        '(the squash-merge-orphan row class, issue #1348)',
    );
  }
});

test('the squash-merge-orphan and render-smoke rows are both well-formed table rows', () => {
  const rows = tableRows();
  const squashRow = rows.find(({ line }) => line.includes('A registry re-pin lands through a squash merge'));
  assert.ok(squashRow, 'the squash-merge-orphan row must stay in the table (issue #1348 fixed its shape)');
  const renderRow = rows.find(({ line }) => line.includes('The daily `console-render-smoke.yml` or `console-registry-drift.yml` run fails'));
  assert.ok(renderRow, 'the render-smoke/registry-drift row must stay in the table (issue #1348 restored its leading pipe)');
});
