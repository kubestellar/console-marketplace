import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the render-smoke summary contract (runbooks/render-smoke-ci-summary-gap.md):
// the script half of SLO 15 exists and emits the record the runbook documents, the
// runbook/SLO/README references stay intact, and the workflow wiring stays pending
// exactly as the runbook's Current Status says (the workflow edit needs the
// `workflows` permission this repo's automated-PR token does not carry, so these
// tests fail if someone claims the wiring landed without the workflow file changing).

const script = readFileSync(new URL('../scripts/render_smoke_summary.py', import.meta.url), 'utf8');
const tests_py = readFileSync(new URL('../tests/test_render_smoke_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/render-smoke-ci-summary-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/console-render-smoke.yml', import.meta.url), 'utf8');

test('the script emits the documented single-line record prefix', () => {
  assert.match(script, /RENDER_SMOKE_SUMMARY: \{json\.dumps\(record\)\}/);
});

test('the script reuses the shared step-summary writer, not a private copy', () => {
  assert.match(script, /from step_summary_io import write_step_summary/);
});

test('the script reads the committed sample and registry, not CLI-supplied ids', () => {
  assert.match(script, /smoke-sample\.json/);
  assert.match(script, /registry\.json/);
});

test('the script takes the Playwright report path from --results-json', () => {
  assert.match(script, /--results-json/);
  assert.match(script, /test-results.*results\.json/);
});

test('the unit-test suite exists for the script', () => {
  assert.ok(existsSync(new URL('../tests/test_render_smoke_summary.py', import.meta.url)));
  assert.match(tests_py, /read_results_json/);
  assert.match(tests_py, /read_sample/);
});

test('the runbook exists, documents the pending workflow wiring, and names the record keys', () => {
  assert.match(runbook, /## Current Status/);
  assert.match(runbook, /not yet called by `console-render-smoke\.yml`/);
  assert.match(runbook, /RENDER_SMOKE_SUMMARY: \{\.\.\.\}/);
  for (const key of ['sample_total', 'registry_coverage_pct', 'tests_flaky', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
});

test('SLO 15 tracks the render-smoke summary record and states its not-met status', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 15 |'));
  assert.ok(row, 'SLO.md lost its SLO 15 row for the render-smoke summary record');
  assert.match(row, /render-smoke-ci-summary-gap\.md/, 'SLO 15 must link the runbook');
  assert.match(row, /\*\*not met\*\*/, 'SLO 15 row must state the wiring is still pending');
});

test('README links the render-smoke summary runbook', () => {
  assert.ok(readme.includes('runbooks/render-smoke-ci-summary-gap.md'));
});

test('the workflow wiring is still pending, matching the runbook Current Status', () => {
  // If this fails, the workflow step landed: update the runbook's Current
  // Status, SLO 15's mechanism column, and this test together in that PR.
  assert.doesNotMatch(
    workflow,
    /render_smoke_summary\.py/,
    'console-render-smoke.yml now calls render_smoke_summary.py; flip the runbook Current Status, SLO 15, and this test',
  );
});
