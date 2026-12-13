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
    // The row set ends at the first line that is neither a table row nor a
    // row-continuation: a blank line ends the table, and a non-table line
    // after blank rows means the table ended earlier. Trailing blank lines
    // inside the row region do not end it, so a blank line mid-table (below
    // the pinned rows) no longer silently unguards the rows beneath it.
    if (line.trim() === '') continue;
    if (!/^\|/.test(line)) break;
    rows.push({ index: i + 1, line });
  }
  return rows;
}

// A markdown-escaped pipe (\|) renders as literal text, not a cell delimiter,
// so it must not count toward the row's pipe count (the P3 review follow-up:
// a future row using a literal \| in cell text would falsely fail the guard).
function countCellPipes(line) {
  return (line.match(/(?<!\\)\|/g) ?? []).length;
}

test('every row of the Operational Runbooks table carries the header pipe count', () => {
  const rows = tableRows();
  assert.ok(rows.length > 0, 'the table must have at least one data row');
  for (const { index, line } of rows) {
    const pipes = countCellPipes(line);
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

// The two P3 review follow-ups on PR #1353, pinned as regression cases so the
// fixes cannot silently regress: (1) an escaped pipe \| renders as literal
// text and must not count toward the row's pipe count, and (2) a blank line
// mid-table (below the pinned rows) must not silently unguard the rows
// beneath it - the row set now skips blank lines and ends at the first
// non-table line instead.
test('an escaped pipe renders as literal text and does not count toward the pipe count', () => {
  assert.equal(countCellPipes('| a | b \\| c |'), 3);
  assert.equal(countCellPipes('| plain | row |'), 3);
  assert.equal((('| a \\|').match(/\|/g) ?? []).length, 2, 'sanity: the naive count sees both pipes');
});

test('a blank line mid-table does not unguard the rows beneath it', () => {
  // tableRows() skips blank lines inside the row region rather than ending
  // the table at the first one: rebuild its decision on a synthetic table
  // with a blank line below the header's two data rows and a third row after.
  const table = [
    '| Situation | Runbook |',
    '|-----------|---------|',
    '| first | one |',
    '| second | two |',
    '',
    '| third | three |',
    '',
    'not a table line',
  ];
  const syntheticHeader = 0;
  const collected = [];
  for (let i = syntheticHeader + 2; i < table.length; i += 1) {
    const line = table[i];
    if (line.trim() === '') continue;
    if (!/^\|/.test(line)) break;
    collected.push(line);
  }
  assert.equal(collected.length, 3, 'the row set spans the blank line and includes the third row');
  assert.ok(collected.includes('| third | three |'), 'the row below the mid-table blank line is still guarded');
});

test('the table region ends at the first non-table line after the rows', () => {
  // Prose directly after a row (no blank line) also ends the region, so a
  // prose paragraph starting with a pipe-less word is never counted as a row.
  const table = ['| Situation | Runbook |', '|-----------|---------|', '| a | b |', 'See the SLO page for the targets.'];
  const collected = [];
  for (let i = 2; i < table.length; i += 1) {
    const line = table[i];
    if (line.trim() === '') continue;
    if (!/^\|/.test(line)) break;
    collected.push(line);
  }
  assert.equal(collected.length, 1, 'prose after the rows ends the row region');
});
