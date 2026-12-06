import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the doc half of the REGISTRY_DRIFT_SUMMARY contract (issue #1110's
// folded telemetry variant, the doc-honesty half of #1112): while the wiring
// drift test (tests/registry-drift-summary-wiring-drift.test.mjs) pins that
// the workflow does NOT call scripts/registry_drift_summary.py yet, four doc
// sites still enumerated `REGISTRY_DRIFT_SUMMARY:` as one of the records
// "every workflow in this repo already has" — presenting an unemitted record
// as a live peer of the six that do fire. An operator grepping a run's log
// for the documented record set got 6 of 7 with no signal the seventh was
// absent-by-design. This is the same docs-describing-an-absent-mechanism
// class as #1073/#1074 and #1090.
//
// These tests pin that each doc site now names the record's true state (not
// yet wired, landing tracker cited), that SLO 17 and a README row track it,
// and that the two contracts agree: while the workflow does not call the
// script, the docs must not present the record as live; when the workflow
// edit lands, flip these assertions in the SAME change as the wiring test's
// (its header comment spells out the flips), so the docs and the wiring can
// never again disagree silently in either direction.

const runbookAutoQa = readFileSync(
  new URL('../runbooks/auto-qa-pipeline-failure.md', import.meta.url),
  'utf8',
);
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const autoQaScript = readFileSync(
  new URL('../scripts/auto_qa_report.py', import.meta.url),
  'utf8',
);
const renderSmokeScript = readFileSync(
  new URL('../scripts/render_smoke_summary.py', import.meta.url),
  'utf8',
);
const workflow = readFileSync(
  new URL('../.github/workflows/console-registry-drift.yml', import.meta.url),
  'utf8',
);

// The current wiring state, derived the same way the wiring drift test
// derives it: the workflow calls the script only if it names it at all.
const wired = /registry_drift_summary\.py/.test(workflow);

test('the auto-qa runbook names the registry-drift record as not yet wired', () => {
  // The enumeration lives inside the "What the record contains" section
  // (after its heading, before "## Triage"), not before it.
  const section = runbookAutoQa.split('## What the record contains', 2)[1]
    ?.split('\n## ', 1)[0] ?? '';
  assert.ok(section, 'runbook must still have its record-contract section');
  if (!wired) {
    assert.match(
      section,
      /not yet wired/i,
      'the contract enumeration must qualify REGISTRY_DRIFT_SUMMARY as not yet wired while no run emits it',
    );
    assert.match(
      section,
      /REGISTRY_DRIFT_SUMMARY:/,
      'the enumeration must still name the record (with its qualifier)',
    );
  }
});

test('the auto-qa script docstring names the registry-drift record as not yet wired', () => {
  const docstring = autoQaScript.split('"""')[1] ?? '';
  assert.ok(docstring, 'auto_qa_report.py must keep its module docstring');
  if (!wired) {
    assert.match(
      docstring,
      /not yet wired/i,
      'the docstring enumeration must qualify REGISTRY_DRIFT_SUMMARY as not yet wired',
    );
    assert.match(docstring, /REGISTRY_DRIFT_SUMMARY:/);
  }
});

test('the render-smoke script docstring names the registry-drift record as not yet wired', () => {
  const docstring = renderSmokeScript.split('"""')[1] ?? '';
  assert.ok(docstring, 'render_smoke_summary.py must keep its module docstring');
  if (!wired) {
    assert.match(
      docstring,
      /not\s+yet\s+wired/i,
      'the docstring enumeration must qualify REGISTRY_DRIFT_SUMMARY as not yet wired (allow line wrapping)',
    );
    assert.match(docstring, /REGISTRY_DRIFT_SUMMARY:/);
  }
});

test('SLO 16 no longer counts REGISTRY_DRIFT_SUMMARY among the records that predate the auto-qa one', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 16 |'));
  assert.ok(row, 'SLO.md lost its SLO 16 row');
  if (!wired) {
    // The row previously listed REGISTRY_DRIFT_SUMMARY inside the
    // "all predate it" parenthetical; it must now exclude it by name.
    assert.doesNotMatch(
      row,
      /REGISTRY_DRIFT_SUMMARY`, `RENDER_SMOKE_SUMMARY` all predate it/,
      'SLO 16 must not present REGISTRY_DRIFT_SUMMARY as a landed record while no run emits it',
    );
    assert.match(row, /SLO 17/, 'SLO 16 must point at SLO 17 for the unwired record');
  }
});

test('SLO 17 tracks the registry-drift summary record and states its not-met status', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 17 |'));
  assert.ok(row, 'SLO.md must have a row 17 for the registry-drift summary record');
  assert.match(row, /REGISTRY_DRIFT_SUMMARY/, 'SLO 17 must name the record');
  assert.match(
    row,
    /registry_drift_summary\.py/,
    'SLO 17 must name the script that emits the record',
  );
  assert.match(
    row,
    /scheduled-scan-alert-gap\.md/,
    'SLO 17 must link a runbook (the daily-cross-repo-checks section)',
  );
  if (!wired) {
    assert.match(
      row,
      /\*\*not met\*\*/,
      'SLO 17 must state the record is not emitted while the wiring is absent',
    );
  } else {
    assert.match(
      row,
      /\*\*met since/,
      'the wiring landed: SLO 17 must state the record is met (flip this with the wiring test)',
    );
  }
});

test('the SLO review rules cover the registry-drift wiring flip', () => {
  const review = slo.split('## Reviewing These SLOs', 2)[1] ?? '';
  assert.ok(review, 'SLO.md lost its Reviewing These SLOs section');
  assert.match(
    review,
    /console-registry-drift\.yml.*comparison step changes/,
    'the review rules must say what a change to the comparison step flips',
  );
});

test('README tracks the registry-drift summary record and names its open state', () => {
  const row = readme
    .split('\n')
    .find((line) => line.includes('REGISTRY_DRIFT_SUMMARY: {') && line.startsWith('|'));
  assert.ok(
    row,
    'README must have an Operational Runbooks row naming the REGISTRY_DRIFT_SUMMARY record',
  );
  if (!wired) {
    assert.match(
      row,
      /gap open/i,
      'the README row must state the gap is open while no run emits the record',
    );
  }
});
