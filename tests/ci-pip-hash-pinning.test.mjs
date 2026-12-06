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
// set for a change whose workflow-file half lands in a later phase: the
// not-yet-wired state was pinned until the workflow half landed, so the
// half of the change living under .github/workflows/ (which needs the
// workflows permission to change) could not be forgotten.
//
// PHASED LANDING (both phases now landed, issue #1130):
//   - phase 1 (PR #1131): the hash-pinned requirements files and this test
//     suite landed on main, pinning the not-yet-wired workflow state.
//   - phase 2 (PR #1131's follow-up commit): the workflow edits landed -
//     each bare `pip install pkg==ver` line became
//     `pip install --require-hashes --only-binary :all: -r ...`, and the
//     requirements file joined python-unit-tests.yml's path filters. The
//     three PHASE-2 assertions flipped with them and now enforce the
//     wired state: the offenders scan below fails on any new bare pip
//     install in any workflow.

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

test('no workflow installs pip packages without --require-hashes (offenders scan)', () => {
  // Phase 2 landed (issue #1130): fuzz.yml and python-unit-tests.yml now
  // install from hash-pinned requirements files. This scan keeps the
  // contract: any new `pip install pkg==ver` line in ANY workflow fails
  // here, naming the fix (add the package to the relevant requirements
  // file with a sha256 hash, or a new requirements file plus a test row).
  for (const name of readdirSync(workflowsDir)) {
    if (!name.endsWith('.yml')) continue;
    const text = readFileSync(new URL(`${workflowsDir}${name}`, import.meta.url), 'utf8');
    const offenders = text.split('\n').filter((line) => /^ *pip install (?!--upgrade pip)(?!--require-hashes)/.test(line));
    assert.strictEqual(
      offenders.length,
      0,
      `${name} installs pip packages without --require-hashes: ${offenders.join('; ')}. Pin the package in a committed requirements file (pkg==ver --hash=sha256:...) and install with --require-hashes --only-binary :all: -r`,
    );
  }
});

test('the two workflows install from their hash-pinned requirements files', () => {
  // Phase 2 landed (issue #1130): both workflows now carry the
  // --require-hashes install lines. This pins them so a revert to bare
  // version pins fails here (the offenders scan above catches new lines;
  // this catches the two known workflows losing their wiring).
  for (const [workflow, requirements] of WORKFLOW_PINNING) {
    const text = readWorkflow(workflow);
    assert.match(
      text,
      new RegExp(`pip install --require-hashes --only-binary :all: -r \\.github/${requirements.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
      `${workflow} lost its --require-hashes install; restore it from issue #1130's spec (pip install --require-hashes --only-binary :all: -r .github/${requirements})`,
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

test('python-unit-tests.yml path filters include the requirements file', () => {
  // Phase 2 landed (issue #1130): the requirements file is in both the
  // pull_request and push path lists, so an edit to it alone still runs
  // the suite that consumes it (the same gap class the patrol tests
  // caught for the shell suites, issue #1116).
  const text = readWorkflow('python-unit-tests.yml');
  const count = (text.match(/- '\.github\/requirements-ci-unit\.txt'/g) || []).length;
  assert.ok(
    count >= 2,
    `python-unit-tests.yml must list .github/requirements-ci-unit.txt in both its pull_request and push path filters (found ${count}; an edit to the requirements file alone must still run the node suite that consumes it)`,
  );
});
