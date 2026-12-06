import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

// Guards the CI pip hash-pinning contract: every workflow that installs
// Python packages in CI must install them via `pip install --require-hashes`
// against a committed requirements file, so pip verifies every artifact
// (direct and transitive) against a committed sha256 list before any setup
// code runs. This closes the supply-chain gap where a re-uploaded or
// compromised artifact at a pinned version executes silently in CI
// (OpenSSF Scorecard Pinned-Dependencies findings on fuzz.yml and
// python-unit-tests.yml, both scoring 8/10 "pipCommand not pinned by hash").
//
// The pinned workflows and their requirements files:
//   - .github/workflows/fuzz.yml
//       -> .github/requirements-ci-fuzz.txt
//   - .github/workflows/python-unit-tests.yml
//       -> .github/requirements-ci-unit.txt
//
// These tests pin that state so it cannot persist or regress silently.
// They follow the convention tests/registry-drift-summary-wiring-drift.test.mjs
// set for a change whose workflow-file half cannot be pushed by this lane:
// the NOT-YET-WIRED state is pinned too, so the half of the change that
// lives under .github/workflows/ (which needs the workflows permission to
// land) cannot be forgotten once this suite is on main.
//
// PHASED LANDING:
//   - phase 1 (this PR): the hash-pinned requirements files and this test
//     suite land on main. The workflow edits are NOT live yet, so the
//     three PHASE-2 assertions below pin the not-yet-wired state.
//   - phase 2 (the issue this PR files): a workflows-permission lane
//     applies the two exact workflow edits the issue specifies (replace
//     each bare `pip install pkg==ver` line with
//     `pip install --require-hashes --only-binary :all: -r ...`, and add
//     the requirements file to python-unit-tests.yml's path filters).
//     WHEN PHASE 2 LANDS, flip the three PHASE-2 assertions in this file
//     in the SAME change (each names what to flip).

const workflowsDir = new URL('../.github/workflows/', import.meta.url);
const WORKFLOW_PINNING = [
  ['fuzz.yml', 'requirements-ci-fuzz.txt'],
  ['python-unit-tests.yml', 'requirements-ci-unit.txt'],
];

function readWorkflow(name) {
  return readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
}

function readRequirements(name) {
  return readFileSync(new URL(`../.github/${name}`, import.meta.url), 'utf8');
}

test('the two workflows still install pip packages WITHOUT --require-hashes (phase 2 pending)', () => {
  // PHASE-2 ASSERTION: while the workflow half has not landed, fuzz.yml and
  // python-unit-tests.yml still carry their bare `pip install pkg==ver`
  // lines (the files live under .github/workflows/, which needs the
  // workflows permission to change). This pins the not-yet-wired state so
  // the gap stays visible in CI instead of silently persisting.
  // WHEN PHASE 2 LANDS: replace this test's body with the offenders scan
  // (fail on any workflow line matching /^ *pip install (?!--upgrade pip)(?!--require-hashes)/)
  // in the SAME change that applies the workflow edits.
  for (const [workflow] of WORKFLOW_PINNING) {
    const text = readWorkflow(workflow);
    assert.match(
      text,
      /^ *pip install (?!--upgrade pip)(?!--require-hashes)[a-z]+==.*$/m,
      `${workflow} no longer carries a bare version-pinned pip install; if the --require-hashes edit landed, flip this PHASE-2 assertion to the offenders scan in the same change`,
    );
  }
});

test('the two workflows do NOT yet reference their requirements files (phase 2 pending)', () => {
  // PHASE-2 ASSERTION: pins the unwired half. WHEN PHASE 2 LANDS: change
  // this to assert.match on /pip install --require-hashes.*-r \.github\/<requirements>/
  // for both workflows, in the same change that applies the workflow edits.
  for (const [workflow, requirements] of WORKFLOW_PINNING) {
    const text = readWorkflow(workflow);
    assert.doesNotMatch(
      text,
      /--require-hashes/,
      `${workflow} already carries a --require-hashes install: phase 2 landed. Flip this test and the other PHASE-2 assertions in the same change (the requirements file it should reference is .github/${requirements})`,
    );
  }
});

test('both requirements files exist', () => {
  const files = readdirSync(new URL('../.github/', import.meta.url));
  for (const [, requirements] of WORKFLOW_PINNING) {
    assert.ok(files.includes(requirements), `.github/${requirements} is missing; the workflow that references it will fail`);
  }
});

test('every requirement line carries an == pin and exactly one sha256 hash', () => {
  for (const [, requirements] of WORKFLOW_PINNING) {
    const text = readRequirements(requirements);
    // Join continuation lines (a requirement may span lines with a
    // trailing backslash), then keep only real requirement lines.
    const joined = text
      .split('\n')
      .map((line) => line.replace(/\\[ \t]*$/, ''))
      .join(' ');
    const lines = (joined.match(/[A-Za-z0-9][A-Za-z0-9._-]*==[^#]*?--hash=sha256:[0-9a-f]{64}/g) || []);
    assert.ok(lines.length > 0, `.github/${requirements} has no complete requirement lines (pkg==ver --hash=sha256:...)`);
    for (const line of lines) {
      assert.match(
        line,
        /^[A-Za-z0-9][A-Za-z0-9._-]*==[0-9][^ ]*( +--hash=sha256:[0-9a-f]{64})$/,
        `.github/${requirements}: line "${line}" must be an exact == pin with exactly one --hash=sha256: annotation (--require-hashes mode requires both)`,
      );
    }
  }
});

test('requirements files pin all four historically unpinned CI packages', () => {
  // The packages the workflows installed bare before this contract landed.
  // If a workflow needs a new package, add it to the relevant requirements
  // file with a hash; this test then fails until the pin is present.
  const fuzzText = readRequirements('requirements-ci-fuzz.txt');
  const unitText = readRequirements('requirements-ci-unit.txt');
  for (const pkg of ['atheris==', 'jsonschema==', 'pytest==']) {
    assert.ok(fuzzText.includes(pkg), `requirements-ci-fuzz.txt lost the ${pkg} pin`);
  }
  for (const pkg of ['pytest==', 'coverage==', 'requests==']) {
    assert.ok(unitText.includes(pkg), `requirements-ci-unit.txt lost the ${pkg} pin`);
  }
});

test('python-unit-tests.yml path filters do NOT yet include the requirements file (phase 2 pending)', () => {
  // PHASE-2 ASSERTION: the path-filter edit is part of the workflow half.
  // Without it, an edit to the requirements file alone never runs the
  // suite that consumes it (the same gap class the patrol tests caught
  // for the shell suites, issue #1116). WHEN PHASE 2 LANDS: change this to
  // assert.ok(count >= 2) on the same match in the same change.
  const text = readWorkflow('python-unit-tests.yml');
  const count = (text.match(/- '\.github\/requirements-ci-unit\.txt'/g) || []).length;
  assert.strictEqual(
    count,
    0,
    'python-unit-tests.yml already lists .github/requirements-ci-unit.txt in its path filters: phase 2 landed. Flip this PHASE-2 assertion to require count >= 2 in the same change',
  );
});
