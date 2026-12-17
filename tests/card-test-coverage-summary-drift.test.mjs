import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the card-test-coverage summary record contract (issue #1419, the
// SLO 27 row): `scripts/check-card-test-coverage.sh` has emitted the
// bounded `CARD_TEST_COVERAGE_SUMMARY: {...}` line on every run of
// `card-test-coverage-check.yml` since PR #600 (2026-09-06, the repo's
// second summary record after MARKETPLACE_QUALITY_SUMMARY), and the gate
// is informational-only (the script always exits 0, gaps never block), so
// the record's gap_count leg is that failure's only grep-able observable
// - the same green-run blindness shape SLO 24 was filed over for
// shellcheck's advisory gate. Until this suite and its rows landed, NO
// documentation surface named the record: no runbook, no SLO row, no
// README Operational Runbooks row, no drift pin (verified at filing:
// grep -rn over runbooks/ README.md tests/*.mjs returns nothing), while
// every sibling record (SLOs 7, 8, 9, 15, 16, 17, 24, 25) was indexed on
// at least the SLO table and the README table with a drift suite
// holding it there. The #1376 filing's own peer table listed this record
// as "pre-#1110" without noticing it had no docs.
//
// These pins hold the script half, the docs and the workflow wiring state
// together in BOTH directions (the lint-summary-drift /
// scan-summary-wiring-drift shape). The workflow half needs no step
// change and never did: the existing `Detect untested card components`
// step runs the script and echoes its stdout, so the record lands in the
// step log by construction. What the both-directions pins guard instead:
// the workflow must keep invoking the script (a step that stops calling
// it kills the record while every doc surface still claims it fires),
// and no doc surface may claim the record is unwired or unindexed while
// the step is present - the mirror of the pre-landing shape.
const script = readFileSync(new URL('../scripts/check-card-test-coverage.sh', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/card-test-coverage-ci-summary-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/card-test-coverage-check.yml', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/scripts/test_check_card_test_coverage.py', import.meta.url), 'utf8');
const testsPyBranches = readFileSync(new URL('../tests/scripts/test_check_card_test_coverage_branches.py', import.meta.url), 'utf8');

// A non-comment executed invocation of the script in the workflow: a
// comment mentioning the script does not wire it (the family's standard
// keying, from the scan-summary and lint-summary suites).
const wiredInWorkflow = workflow
  .split('\n')
  .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
  .some((line) => line.includes('check-card-test-coverage.sh'));

// ── The script half stays shipped and shaped ──

test('the script emits the documented single-line record with its fixed keys', () => {
  // The record line is a shell echo with escaped quotes; plain
  // concatenation (not a regex literal) keeps every byte pinned exactly -
  // the key order, the key set and the fixed exit_code:0 leg - so a
  // reshaped record cannot satisfy a loosened match.
  const recordLine =
    'echo "CARD_TEST_COVERAGE_SUMMARY: {\\"changed_card_count\\":${CHANGED_CARD_COUNT},' +
    '\\"gap_count\\":${GAP_COUNT},\\"exit_code\\":0}"';
  assert.ok(
    script.includes(recordLine),
    'the script lost (or reshaped) the CARD_TEST_COVERAGE_SUMMARY record line; restore it or flip the runbook/SLO 27/README rows back in the same change',
  );
});

test('the record documents itself in the script header comment', () => {
  // The header comment is where a script-reader learns the record exists
  // before grepping the docs; the drift-suite shape pins it so a comment
  // sweep cannot silently delete the only in-file mention.
  assert.match(script, /CARD_TEST_COVERAGE_SUMMARY: \{\.\.\.\}/);
  assert.match(script, /changed_card_count/);
  assert.match(script, /gap_count/);
});

test('the informational-only polarity stays stated in the script', () => {
  // The load-bearing "why" of this record: the gate never blocks (exit 0
  // always), so the record's gap_count leg is a gap's only grep-able
  // observable. The exit-0 contract must stay pinned to the record line.
  assert.match(script, /Exit code: 0 always — informational only, never blocks CI/);
});

// ── The unit-test suites exist and cover the record's polarity arms ──

test('the unit-test suites exist and assert the record shape', () => {
  assert.ok(existsSync(new URL('../tests/scripts/test_check_card_test_coverage.py', import.meta.url)));
  assert.ok(existsSync(new URL('../tests/scripts/test_check_card_test_coverage_branches.py', import.meta.url)));
  assert.match(testsPy, /test_summary_line_present_with_no_changes/);
  assert.match(testsPy, /test_summary_line_counts_changed_cards_including_passing_ones/);
  // The polarity arm: the record advertises exit_code:0 even when gaps
  // are reported (the informational-only contract).
  assert.match(testsPyBranches, /test_summary_exit_code_is_zero_even_when_gaps_reported/);
});

// ── The runbook documents the record and its keys ──

test('the runbook documents the record and names its keys', () => {
  assert.match(runbook, /CARD_TEST_COVERAGE_SUMMARY: \{\.\.\.\}/);
  for (const key of ['changed_card_count', 'gap_count', 'exit_code']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
  assert.match(runbook, /## What the record contains/);
});

test('the runbook documents the informational-only polarity', () => {
  // The green-run blindness the record exists to close: a gap finding
  // reads green at both the step and the run level, so the record's
  // gap_count leg is the only observable. Pin the phrasing so the
  // runbook cannot degrade into a generic stub.
  const flattened = runbook.replace(/\s+/g, ' ');
  assert.match(flattened, /informational/);
  assert.match(flattened, /never blocks/);
});

test('the runbook carries the grep command and the by-hand re-run', () => {
  // The two commands a triager needs: read a past run's verdict by grep,
  // and re-derive it from any checkout between runs.
  assert.match(runbook, /grep 'CARD_TEST_COVERAGE_SUMMARY:'/);
  assert.match(runbook, /check-card-test-coverage\.sh/);
});

// ── SLO 27 and the README index row ──

test('SLO 27 tracks the card-test-coverage record and states its met status', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 27 |'));
  assert.ok(
    row,
    'runbooks/SLO.md has no row 27 for the CARD_TEST_COVERAGE_SUMMARY record: every sibling record carries its row (fuzz 7, validate-json 8, unit tests 9, render-smoke 15, auto-qa 16, registry-drift 17, lint 24, scan 25); add the row in the same change that indexes this record (issue #1419)',
  );
  assert.match(row, /card-test-coverage-ci-summary-gap\.md/, 'SLO 27 must link the runbook');
  assert.match(row, /CARD_TEST_COVERAGE_SUMMARY/, 'SLO 27 must name the record in its detection-mechanism column');
  assert.match(row, /met since 2026-09-06/, 'SLO 27 must state its landed date (PR #600): the row is a wiring-state claim and the date is the falsifiable half of it');
});

test('README links the card-test-coverage runbook with the record', () => {
  // The lookup is scoped to table rows: the Repository Structure tree
  // also names the runbook (its membership is pinned by
  // readme-inventory-counts-drift), and a bare .find() on any line
  // containing the name would hit the tree line first (issue #1394).
  const row = readme
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('card-test-coverage-ci-summary-gap.md'));
  assert.ok(row, 'the README Operational Runbooks row for the card-test-coverage record must stay findable');
  assert.match(row, /CARD_TEST_COVERAGE_SUMMARY/, 'the README row must name the record');
});

// ── The wiring state stays honest in both directions ──

test('the workflow keeps invoking the script, so the record keeps landing in the log', () => {
  // The workflow half landed with the script's first PR (the existing
  // `Detect untested card components` step runs the script and echoes
  // its stdout, so the record lands in the step log by construction -
  // no separate summary step exists or is needed). If this fails, the
  // workflow stopped calling the script: the record is dead while every
  // doc surface claims it fires. Restore the invocation or flip the
  // runbook/SLO 27/README rows back to the unrecorded state in the same
  // change.
  assert.ok(
    wiredInWorkflow,
    'card-test-coverage-check.yml no longer invokes check-card-test-coverage.sh in an executed line, so the CARD_TEST_COVERAGE_SUMMARY record cannot land in the run log; restore the invocation or flip the runbook/SLO 27/README rows back in the same change',
  );
});

test('no doc surface claims the record is unrecorded while the workflow invokes the script', () => {
  // The mirror arm: while the step is present (the test above enforces
  // that), no surface may claim the record is absent - the caveat cannot
  // silently come back after a docs sweep any more than it could
  // silently outlive the wiring.
  if (!wiredInWorkflow) return;
  const flattened = runbook.replace(/\s+/g, ' ');
  assert.doesNotMatch(
    flattened,
    /does not (yet )?emit/,
    'the runbook claims the record is not emitted while the workflow invokes the script: flip the surfaces together (issue #1419)',
  );
  const row27 = slo.split('\n').find((line) => line.startsWith('| 27 |'));
  // The row-existence arm is the SLO-27 test above; here only the
  // unwired-claim absence is checked, so a missing row fails there with
  // its own message rather than here as a duplicate.
  if (row27) {
    assert.doesNotMatch(
      row27,
      /not met/,
      'SLO 27 claims the record is unmet while the workflow invokes the script: flip the surfaces together',
    );
  }
});

// ── The auto-qa runbook's record enumeration names this record ──

test('the auto-qa runbook\'s record enumeration names this record', () => {
  // The "same CI-observability contract every other workflow in this
  // repo already has" enumeration in runbooks/auto-qa-pipeline-failure.md
  // listed nine records and omitted this one (issue #1419's prose-gap
  // half): a completeness claim that skips a member teaches a reader the
  // wrong record set. The line must name it now.
  const autoQaRunbook = readFileSync(new URL('../runbooks/auto-qa-pipeline-failure.md', import.meta.url), 'utf8');
  assert.match(
    autoQaRunbook,
    /CARD_TEST_COVERAGE_SUMMARY/,
    'runbooks/auto-qa-pipeline-failure.md\'s "every other workflow" record enumeration omits CARD_TEST_COVERAGE_SUMMARY while claiming completeness; add the record\'s name to the same enumeration (issue #1419)',
  );
});

// ── The runbook's unit-test count is derived from the files (the #1405
// shape, extended after the #1410 incident) ──
//
// The scan runbook's count pin (tests/scan-summary-wiring-drift.test.mjs,
// PR #1406) reddened main's Python Unit Tests run on 2026-12-16 exactly as
// designed: PR #1408 branched from cc0fd6a, before #1406 landed, added two
// tests to tests/test_scan_summary.py on a tree where the count claim had
// no pin, and merged 61 seconds after #1406 armed it. This record's tests
// live in TWO files (tests/scripts/test_check_card_test_coverage.py and
// its _branches sibling, both carrying tests in unittest classes), so the
// count is the class-indented defs of both - the same count pytest
// collects (19 today).
const cardTestCount =
  (testsPy.match(/^ {4}def test/gm) ?? []).length +
  (testsPyBranches.match(/^ {4}def test/gm) ?? []).length;
const verificationSection = runbook
  .split('## Verification', 2)[1]
  ?.split('\n## ', 1)[0] ?? '';

test('the runbook states the unit-test count the test files actually carry', () => {
  // A count claim exists in the Verification section; pin its form so
  // the section cannot drift into prose with no number at all. The
  // number is derived from both files at test time, so adding a test
  // without touching the runbook reddens the next run, and so does
  // deleting one (the #1410 incident class).
  assert.match(
    verificationSection,
    new RegExp(`\\b${cardTestCount} tests\\b`),
    `tests/scripts/test_check_card_test_coverage{,_branches}.py carry ${cardTestCount} tests but the runbook's Verification section does not state that count: recompute the number from the files (the source-driven count shape, PR #1395) whenever the suites grow (issue #1419)`,
  );
});
