import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards SLO 7/8's verdict wording, the README runbooks-table rows, and the
// two RESOLVED runbooks' Current Status blocks against the two arms' wiring
// state (issue #1511, the #1475 doc-truth class). Every other wired summary
// arm in this repository has a per-arm suite holding its documented wiring -
// 16 drift/wiring suites at the time of the finding - but fuzz (SLO 7) and
// validate-json (SLO 8) had none: their unit tests (test_fuzz_summary.py,
// test_validate_json_summary.py and split parts) exercise the scripts against
// fixtures without reading the workflows, the SLO table, the README or the
// runbooks; tests/ci-pip-hash-pinning.test.mjs reads fuzz.yml only for pip
// pins; tests/record-family-enumeration-drift.test.mjs pins the auto-qa
// runbook's enumeration sentence (that the record NAMES exist in prose), not
// that any workflow still emits them. A workflow edit dropping either summary
// step or its if: always() would leave the **met** verdicts, both RESOLVED
// runbooks and README rows 76-77 asserting a wiring state no run produces,
// with every gate green.
//
// The two arms' wiring state is DERIVED from the tree (the
// slo9-verdict-drift / record-family-enumeration derivation shape), never
// hand-listed, so unwiring an arm fails this suite in the same change:
//
//   - fuzz: .github/workflows/fuzz.yml carries a "Fuzzing observability
//     summary" step that runs if: always() and invokes
//     scripts/fuzz_summary.py with the run-fuzzing step's status output;
//   - validate-json: .github/workflows/validate-json.yml carries a
//     "Validate JSON observability summary" step that runs if: always() and
//     invokes scripts/validate_json_summary.py.
//
// While an arm is wired, its SLO row's verdict must say **met** and its
// mechanism cell must name the step and the if: always() contract; while an
// arm is unwired, the verdict must NOT say met (the mirror direction: a
// verdict that outlives its wiring is the same lie in the other direction -
// a reader would trust a record no run emits). The README rows and the
// runbook Current Status blocks are held to the same derived state.
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const fuzzRunbook = readFileSync(
  new URL('../runbooks/fuzz-yml-ci-summary-gap.md', import.meta.url),
  'utf8',
);
const validateJsonRunbook = readFileSync(
  new URL('../runbooks/validate-json-ci-summary-gap.md', import.meta.url),
  'utf8',
);
const fuzzWorkflow = readFileSync(
  new URL('../.github/workflows/fuzz.yml', import.meta.url),
  'utf8',
);
const validateJsonWorkflow = readFileSync(
  new URL('../.github/workflows/validate-json.yml', import.meta.url),
  'utf8',
);

// ── The two arms' wiring state, derived from the tree ──

// The step's own text block, scoped between its `- name:` line and the next
// step's, so a same-named step elsewhere in the file cannot satisfy the
// wiring derivation (the step's contract is the name PLUS the run body).
function stepBlock(workflowText, stepName) {
  const lines = workflowText.split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  if (start < 0) return null;
  const body = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    // The next top-level `- name:` line (two-space indent, list dash) ends
    // the step; a deeper indent belongs to this step's own keys.
    if (/^  - name: /.test(lines[i])) break;
    body.push(lines[i]);
  }
  return body.join('\n');
}

const wiredIn = (text, needle) =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes(needle));

const fuzzStep = stepBlock(fuzzWorkflow, 'Fuzzing observability summary');
const validateJsonStep = stepBlock(
  validateJsonWorkflow,
  'Validate JSON observability summary',
);

const arms = {
  fuzz: fuzzStep !== null
    && /if: always\(\)/.test(fuzzStep)
    && wiredIn(fuzzStep, 'scripts/fuzz_summary.py')
    && wiredIn(fuzzStep, 'steps.run-fuzzing.outputs.status'),
  'validate-json': validateJsonStep !== null
    && /if: always\(\)/.test(validateJsonStep)
    && wiredIn(validateJsonStep, 'scripts/validate_json_summary.py'),
};

const STEP_NAMES = {
  fuzz: 'Fuzzing observability summary',
  'validate-json': 'Validate JSON observability summary',
};
const SCRIPTS = {
  fuzz: 'scripts/fuzz_summary.py',
  'validate-json': 'scripts/validate_json_summary.py',
};
const SLO_ROWS = { fuzz: 7, 'validate-json': 8 };

const rowFor = (arm) =>
  slo.split('\n').find((line) => line.startsWith(`| ${SLO_ROWS[arm]} |`));

// ── The SLO verdict + mechanism-cell arms (both directions) ──

for (const arm of Object.keys(arms)) {
  test(`SLO ${SLO_ROWS[arm]} still carries its row`, () => {
    assert.ok(
      rowFor(arm),
      `runbooks/SLO.md lost its row ${SLO_ROWS[arm]} for the ${arm} record`,
    );
  });

  test(`SLO ${SLO_ROWS[arm]}: the verdict matches the ${arm} arm's derived wiring`, () => {
    const row = rowFor(arm);
    assert.ok(row, `runbooks/SLO.md lost its row ${SLO_ROWS[arm]}`);
    if (arms[arm]) {
      assert.match(
        row,
        /— \*\*met\*\*:/,
        `the ${arm} arm is wired (derived from the tree) but SLO ${SLO_ROWS[arm]}'s verdict cell is not '**met**': a reworded verdict must move with the wiring in the same PR (the #1475 class)`,
      );
      // The mechanism cell names the step and the if: always() contract -
      // the two halves the runbook exists to guarantee.
      assert.ok(
        row.includes(STEP_NAMES[arm]),
        `SLO ${SLO_ROWS[arm]}'s mechanism cell must name the '${STEP_NAMES[arm]}' step while it is wired`,
      );
      assert.ok(
        row.includes('`if: always()`'),
        `SLO ${SLO_ROWS[arm]}'s mechanism cell must name the if: always() contract while the arm is wired (red runs must emit the record too)`,
      );
    } else {
      assert.doesNotMatch(
        row,
        /— \*\*met\*\*:/,
        `the ${arm} arm is unwired (derived: the '${STEP_NAMES[arm]}' step or its contract is gone) but SLO ${SLO_ROWS[arm]}'s verdict still says '**met**': flip the verdict in the same change that unwires the arm (the mirror direction - a reader would trust a record no run emits)`,
      );
    }
  });
}

// ── The README rows (both directions) ──

const readmeRowFor = (arm) =>
  readme
    .split('\n')
    .find(
      (line) =>
        line.startsWith('|')
        && line.includes(`${arm.startsWith('fuzz') ? 'fuzz-yml' : 'validate-json'}-ci-summary-gap.md`),
    );

for (const arm of Object.keys(arms)) {
  test(`the README Operational Runbooks row matches the ${arm} arm's derived wiring`, () => {
    const row = readmeRowFor(arm);
    assert.ok(
      row,
      `README.md lost its Operational Runbooks row linking ${arm.startsWith('fuzz') ? 'fuzz-yml' : 'validate-json'}-ci-summary-gap.md`,
    );
    if (arms[arm]) {
      assert.match(
        row,
        /summary step live since commit `378cfdf`/,
        `the ${arm} arm is wired but its README row no longer states 'summary step live since commit \`378cfdf\`'; a reworded row must keep stating the wiring state it asserts (the #1475 class)`,
      );
    } else {
      assert.doesNotMatch(
        row,
        /summary step live since commit `378cfdf`/,
        `the ${arm} arm is unwired (derived from the tree) but its README row still says 'summary step live since commit \`378cfdf\`'; flip the row in the same change that unwires the arm`,
      );
    }
  });
}

// ── The runbook Current Status blocks (both directions) ──

const runbookFor = (arm) =>
  arm === 'fuzz' ? fuzzRunbook : validateJsonRunbook;

for (const arm of Object.keys(arms)) {
  test(`the ${arm} runbook's Current Status matches its derived wiring`, () => {
    const runbook = runbookFor(arm);
    const statusBlock = runbook.split('## Current Status', 2)[1]?.split('\n## ', 1)[0] ?? '';
    assert.ok(
      statusBlock.includes('RESOLVED'),
      `the ${arm} runbook lost its RESOLVED Current Status marker; update this suite's key in the same PR that rewords the section`,
    );
    if (arms[arm]) {
      // The claims the block makes about the workflow: it names its arm's
      // script invocation and the step's contract. The fuzz runbook spells
      // `if: always()` out; the validate-json runbook's block states the
      // final-step shape without the literal guard (its Option A record
      // below carries it), so each arm keys on what its own block asserts:
      // the script invocation for both, plus the literal if: always() only
      // where the block carries it today.
      assert.ok(
        statusBlock.includes(STEP_NAMES[arm]) || statusBlock.includes(SCRIPTS[arm]),
        `the ${arm} arm is wired but its runbook's Current Status no longer names the '${STEP_NAMES[arm]}' step or ${SCRIPTS[arm]}; the block's claims must keep naming what it documents as wired`,
      );
      if (statusBlock.includes('if: always()')) {
        // The claim exists today; it must not silently disappear while the
        // arm stays wired (a rewording that drops it loses the red-run
        // guarantee the runbook teaches).
        assert.match(
          statusBlock,
          /if: always\(\)/,
          `the ${arm} arm's runbook previously stated the if: always() contract; keep stating it while the arm is wired`,
        );
      }
    } else {
      assert.doesNotMatch(
        statusBlock,
        /\*\*RESOLVED\.\*\*[^#]*if: always\(\)/,
        `the ${arm} arm is unwired (derived from the tree) but its runbook's Current Status still says RESOLVED with the if: always() contract; flip the block in the same change that unwires the arm`,
      );
    }
  });
}

// ── The derivation guard (a vacuous derivation is a green lie) ──

test('the wiring derivation found both arms it keys on', () => {
  // If a workflow refactor renamed both summary steps this derivation keys
  // on, both arms would read unwired and the unwired assertions above would
  // pass vacuously while the docs claim wired. The pre-fix tree carries
  // both steps; the count may grow but not silently empty.
  const stepNamesFound = [
    fuzzWorkflow.includes('Fuzzing observability summary'),
    validateJsonWorkflow.includes('Validate JSON observability summary'),
  ].filter(Boolean).length;
  assert.ok(
    stepNamesFound === 2,
    `the step-name derivation found only ${stepNamesFound} of 2 summary steps; if a step name changed, update stepBlock's keys in this suite in the same change`,
  );
  assert.ok(
    Object.values(arms).filter(Boolean).length >= 1,
    `the wiring derivation found 0 wired arms (fuzz: ${arms.fuzz}, validate-json: ${arms['validate-json']}); if a summary-script invocation shape changed, update wiredIn in this suite in the same change`,
  );
});
