// Guards SLO 9's verdict wording against the four arms' wiring state (the
// #1475 doc-truth class, found on 2026-12-24: the shell arm's landing
// (#1487, merged 2026-12-22) and the node arm's wiring (#1495, merged
// 2026-12-23) each flipped the remedy halves the drift suites force - the
// mechanism cell, the README row, the runbook's per-arm Current Status
// sections - while SLO 9's bolded verdict kept reading "met for the
// pytest, TS and node arms" and the SLO Status Notes bullet kept reading
// "met on both halves", both predating the shell arm entirely. The row
// contradicted itself cell to cell: the SLI names "all four arms", the
// mechanism cell documents four wired records, and the verdict names
// three. No suite held either phrase: the per-arm suites (ts-, node-,
// shell-unit-summary-drift) pin only their own arm's record name on the
// row, and slo-table-drift pins the table's structure, not its verdicts.
//
// The four arms' wiring state is DERIVED from the tree (the
// record-family-enumeration derivation shape), never hand-listed, so a
// fourth-arm unwiring (a runner losing its tail, the node step dropping
// its summary step) fails the corresponding arm's own suite AND flips
// this suite's expected verdict in the same change:
//
//   - pytest: conftest.py's SUMMARY_PREFIX constant exists and the
//     python-unit-tests.yml workflow runs pytest (which auto-loads it);
//   - TS: ts-unit-tests.yml invokes scripts/ts_unit_summary.py on an
//     executed line;
//   - node: python-unit-tests.yml invokes scripts/node_unit_summary.py
//     on an executed line;
//   - shell: each of the three suite runners invokes
//     scripts/shell_unit_summary.py on an executed line.
//
// While all four are wired, the verdict must say all four arms and the
// Status Notes bullet must not say "both halves"; while any is unwired,
// the verdict must NOT claim the unwired arm (the mirror direction: a
// verdict that outlives its wiring is the same lie in the other
// direction - a reader would trust a record no run emits).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const pythonUnitWorkflow = readFileSync(
  new URL('../.github/workflows/python-unit-tests.yml', import.meta.url),
  'utf8',
);
const tsUnitWorkflow = readFileSync(
  new URL('../.github/workflows/ts-unit-tests.yml', import.meta.url),
  'utf8',
);
const conftest = readFileSync(new URL('../conftest.py', import.meta.url), 'utf8');
const branchProtectionRunner = readFileSync(
  new URL('../scripts/test_apply-branch-protection.sh', import.meta.url),
  'utf8',
);
const patrolRunner = readFileSync(
  new URL('../scripts/test_startup_failure_patrol.sh', import.meta.url),
  'utf8',
);
const cardCoverageRunner = readFileSync(
  new URL('../scripts/test_check-card-test-coverage.sh', import.meta.url),
  'utf8',
);

// A non-comment executed line invoking a script (the family's standard
// keying: a comment mentioning a script does not wire it).
const wiredIn = (text, needle) =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes(needle));

// ── The four arms' wiring state, derived from the tree ──

const arms = {
  pytest: conftest.includes('SUMMARY_PREFIX = "PYTHON_UNIT_TESTS_SUMMARY:"')
    && wiredIn(pythonUnitWorkflow, 'pytest tests/'),
  ts: wiredIn(tsUnitWorkflow, 'ts_unit_summary.py'),
  node: wiredIn(pythonUnitWorkflow, 'node_unit_summary.py'),
  shell: [
    ['test_apply-branch-protection.sh', branchProtectionRunner],
    ['test_startup_failure_patrol.sh', patrolRunner],
    ['test_check-card-test-coverage.sh', cardCoverageRunner],
  ].every(([, body]) => wiredIn(body, 'shell_unit_summary.py')),
};

const wiredArms = Object.entries(arms).filter(([, wired]) => wired).map(([arm]) => arm);
const allFour = wiredArms.length === 4;

// The arm names in verdict-phrase order (the row's own SLI names them
// "pytest, TypeScript, node, shell").
const ARM_NAMES = {
  pytest: 'pytest',
  ts: 'TS',
  node: 'node',
  shell: 'shell',
};

// ── The verdict cell arm ──

const row = slo.split('\n').find((line) => line.startsWith('| 9 |'));

test('SLO 9 still carries its row', () => {
  assert.ok(row, 'runbooks/SLO.md lost its row 9 for the unit-test record');
});

test("the verdict names exactly the arms whose records are wired", () => {
  assert.ok(row, 'runbooks/SLO.md lost its row 9');
  const verdict = row.match(/\*\*met for ([^*]+)\*\*/);
  assert.ok(
    verdict,
    "SLO 9's Runbook cell must carry its bolded 'met for ...' verdict; update this suite's regex in the same PR that rewords it",
  );
  const phrase = verdict[1];
  if (allFour) {
    assert.match(
      phrase,
      /all four arms/,
      `all four arms are wired (derived: ${wiredArms.join(', ')}) but the verdict reads "met for ${phrase.trim()}": the verdict must name all four arms (the #1475 class - the row's SLI names four arms and its mechanism cell documents four wired records)`,
    );
    // The stale enumerations the finding filed: each names a subset.
    assert.doesNotMatch(
      phrase,
      /met for the pytest, TS and node arms/,
      'the verdict still carries the pre-shell-arm enumeration "the pytest, TS and node arms" while the shell arm is wired',
    );
  } else {
    // The mirror direction: the verdict must not name an unwired arm.
    for (const [arm, wired] of Object.entries(arms)) {
      if (!wired) {
        assert.doesNotMatch(
          phrase,
          new RegExp(`all four arms`),
          `the ${arm} arm is unwired (derived from the tree) but the verdict claims all four arms; drop the unwired arm from the verdict in the same change that unwires it`,
        );
        assert.doesNotMatch(
          phrase,
          new RegExp(`\\b${ARM_NAMES[arm]}\\b`),
          `the ${arm} arm is unwired (derived from the tree) but the verdict names it; a verdict naming an unwired arm teaches a reader to trust a record no run emits`,
        );
      }
    }
  }
});

// ── The Status Notes bullet arm ──

test('the SLO 9 Status Notes bullet states the arm count it is in', () => {
  const bullet = slo
    .split('\n')
    .find((line) => line.startsWith('- **SLO 9** is met'));
  assert.ok(
    bullet,
    "runbooks/SLO.md must carry its '- **SLO 9** is met ...' Status Notes bullet; update this suite's key in the same PR that rewords it",
  );
  if (allFour) {
    assert.match(
      bullet,
      /met on all four arms/,
      "the SLO 9 Status Notes bullet must say 'met on all four arms' while all four are wired (derived: "
        + `${wiredArms.join(', ')}); "met on both halves" predates the node and shell arms`,
    );
    assert.doesNotMatch(
      bullet,
      /met on both halves/,
      "the SLO 9 Status Notes bullet still says 'met on both halves' while four arms are wired (the bullet predates the node arm's landing and the shell arm's landing)",
    );
  } else {
    assert.doesNotMatch(
      bullet,
      /all four arms/,
      `the Status Notes bullet claims all four arms while only ${wiredArms.join(', ')} are wired (derived from the tree); drop the unwired arms from the bullet in the same change that unwires them`,
    );
  }
});

// ── The verdict cannot outlive its wiring: per-arm record-name pins ──
// (the mechanism cell must name every wired arm's record, so a reader
// routed by the verdict finds the record the verdict promises)

test('the row names every wired arm\u2019s record', () => {
  assert.ok(row, 'runbooks/SLO.md lost its row 9');
  const RECORDS = {
    pytest: 'PYTHON_UNIT_TESTS_SUMMARY',
    ts: 'TS_UNIT_TESTS_SUMMARY',
    node: 'NODE_UNIT_TESTS_SUMMARY',
    shell: 'SHELL_UNIT_TESTS_SUMMARY',
  };
  for (const [arm, wired] of Object.entries(arms)) {
    if (!wired) continue;
    assert.ok(
      row.includes(RECORDS[arm]),
      `the ${arm} arm is wired but SLO 9's row does not name its ${RECORDS[arm]} record; the verdict and the mechanism cell must move together`,
    );
  }
});

// ── The derivation guard (a vacuous derivation is a green lie) ──

test('the wiring derivation found the four arms it keys on', () => {
  // If a workflow refactor renamed every summary script invocation this
  // derivation keys on, every arm would read unwired and the arms above
  // would pass vacuously while the docs claim four. The pre-fix tree
  // carries all four; the count may grow but not silently empty.
  assert.ok(
    wiredArms.length >= 3,
    `the wiring derivation found only ${wiredArms.length} wired arms (${wiredArms.join(', ')}) for SLO 9's four-arm verdict; if a summary-script invocation shape changed, update wiredIn in this suite in the same change`,
  );
});
