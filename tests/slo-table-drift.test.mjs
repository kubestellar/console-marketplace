import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards runbooks/SLO.md's SLO table structure (issue #1359): PR #1349
// inserted row 22 after a blank line, and a blank line ends a markdown
// table, so the whole row rendered as bare paragraph text below the
// table while every content pin stayed green (they find the `| 22 |`
// line in raw text, which exists either way). The same damage class
// as #1348's README Operational Runbooks table; this suite extends
// that guard family to the SLO table: every `| N |` row between the
// table header and the `## SLO Status Notes` heading must carry the
// header's pipe count, start with a leading pipe, and no blank line
// may separate two consecutive rows.
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const lines = slo.split('\n');

const headerIndex = lines.findIndex((line) =>
  line.trim() === '| # | SLI (what we measure) | SLO (target) | Detection mechanism | Runbook |',
);
assert.ok(
  headerIndex >= 0,
  'the SLO table header must exist in runbooks/SLO.md',
);
const separator = lines[headerIndex + 1] ?? '';
assert.match(
  separator,
  /^\|[-| ]+\|$/,
  'the SLO table header must be followed by a markdown separator row',
);
const headerPipeCount = (separator.match(/\|/g) ?? []).length;

const endIndex = lines.findIndex((line) => line === '## SLO Status Notes');
assert.ok(
  endIndex > headerIndex,
  'the SLO Status Notes heading must follow the SLO table',
);

// Collect the numbered rows in the table region.
const rows = [];
for (let i = headerIndex + 2; i < endIndex; i += 1) {
  const line = lines[i];
  if (/^\| \d+ \|/.test(line)) {
    rows.push({ index: i + 1, line });
  } else if (line.trim() !== '') {
    break; // the table region ended (e.g. a prose line after the table)
  }
}
assert.ok(
  rows.length >= 20,
  `the SLO table must carry its numbered rows (found ${rows.length})`,
);

// A markdown-escaped pipe (\|) renders as literal text, not a cell
// delimiter, so it must not count toward the row's pipe count (the
// #1348 lesson carried over).
function countCellPipes(line) {
  return (line.match(/(?<!\\)\|/g) ?? []).length;
}

test('every SLO row carries the header pipe count', () => {
  for (const { index, line } of rows) {
    const pipes = countCellPipes(line);
    assert.equal(
      pipes,
      headerPipeCount,
      `runbooks/SLO.md line ${index} has ${pipes} cell pipes but the SLO table header has ${headerPipeCount}: ` +
        'a row with a different pipe count breaks out of the table or shifts its columns ' +
        '(the #1348/#1359 structural-break class)',
    );
  }
});

test('every SLO row starts with a leading pipe', () => {
  for (const { index, line } of rows) {
    assert.match(
      line,
      /^\|/,
      `runbooks/SLO.md line ${index} does not start with a pipe: a row missing its leading pipe ` +
        'renders as paragraph text outside the table (the #1348 render-smoke row class)',
    );
  }
});

test('no blank line separates two SLO rows', () => {
  // A blank line between two numbered rows ends the table; the row
  // after it renders as bare paragraph text (the #1359 finding: PR
  // #1349's row 22 landed after a blank line and every content pin
  // stayed green because they match raw text, not table membership).
  for (let i = 0; i < rows.length - 1; i += 1) {
    const between = lines.slice(rows[i].index, rows[i + 1].index - 1);
    const blanks = between.filter((l) => l.trim() === '').length;
    assert.equal(
      blanks,
      0,
      `runbooks/SLO.md has a blank line between rows at lines ${rows[i].index}-${rows[i + 1].index}: ` +
        'a blank line ends a markdown table, so the following row renders as paragraph text ' +
        'outside the table (issue #1359)',
    );
  }
});

test('the row ids are consecutive from 1', () => {
  const ids = rows.map((r) => Number(/^\| (\d+) \|/.exec(r.line)[1]));
  for (let i = 0; i < ids.length; i += 1) {
    assert.equal(
      ids[i],
      i + 1,
      `SLO row ${i + 1} has id ${ids[i]}: the numbered rows must stay consecutive from 1 ` +
        'so the SLO Status Notes bullets (which cite rows by number) keep their referents',
    );
  }
});
