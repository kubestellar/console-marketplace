// Guards the lint-summary record contract (issue #1376, SLO 24):
// actionlint.yml ("Lint Workflows") and shellcheck.yml ("Shellcheck") were
// the last repo-local PR-gated checks with no single-line machine-readable
// record (verified on runs 49349401057/49366196190, 2026-12-14: zero
// structured lines in either log; shellcheck's continue-on-error advisory
// gate means a red scan reads green at the run level, so the record line is
// that failure's only grep-able observable).
//
// These pins hold the script half, the docs and the workflow wiring state
// together in BOTH directions (the funnel-guard-wiring-drift /
// merged-fork-unvalidated-wiring-drift shape). The workflow half landed
// 2026-12-15 (a workflows-capable lane applied the runbook's
// Applying-the-Fix step text verbatim and flipped every surface in the
// same change), so the pins now hold the WIRED state:
//   - both lint workflows must keep calling the script with the exact
//     landed step shape (the `id: lint` outcome feed included), so the
//     record can never disagree with the step conclusion;
//   - no surface (the runbook's Current Status, SLO 24's mechanism
//     column, the README row) may claim the wiring half is unlanded while
//     the step is present - the mirror of the pre-landing shape, where a
//     wiring claim with no step was the reader dead-end.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(new URL('../scripts/lint_summary.py', import.meta.url), 'utf8');
const testsPy = readFileSync(new URL('../tests/test_lint_summary.py', import.meta.url), 'utf8');
const runbook = readFileSync(new URL('../runbooks/lint-workflows-ci-summary-gap.md', import.meta.url), 'utf8');
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const actionlint = readFileSync(new URL('../.github/workflows/actionlint.yml', import.meta.url), 'utf8');
const shellcheck = readFileSync(new URL('../.github/workflows/shellcheck.yml', import.meta.url), 'utf8');

// ── The script half stays shipped and shaped ──

test('the script emits the documented single-line record prefix', () => {
  assert.match(script, /SUMMARY_PREFIX = "LINT_SUMMARY:"/);
  assert.match(script, /f"\{SUMMARY_PREFIX\} \{json\.dumps\(record, sort_keys=True\)\}"/);
});

test('the script reuses the shared step-summary writer and escaper, not private copies', () => {
  // The bounded import span keeps a private copy defined later in the file
  // from satisfying the match (the render-smoke drift suite's regression
  // case): write_step_summary is the shared writer, md_escape is the #1178
  // render-boundary rule, validate_status_choices is the env-default
  // re-validation guard.
  const fromImport = /from step_summary_io import(?:(?!^from |^import )[\s\S])*/m;
  assert.match(script, new RegExp(fromImport.source + 'write_step_summary', 'm'));
  assert.match(script, new RegExp(fromImport.source + 'md_escape', 'm'));
  assert.match(script, new RegExp(fromImport.source + 'validate_status_choices', 'm'));
});

test('the job leg carries the env-default re-validation guard too', () => {
  // Issue #1407: --job's default is env-sourced (JOB), so argparse's
  // choices check never sees a typo'd env value or the documented
  // "unknown" default; before the guard both reached count_job_files'
  // JOB_SPECS lookup and crashed with a raw KeyError instead of a clean
  // refusal. The call pin (not just the import) is what holds the guard
  // on this leg: the import alone is satisfied by the status leg's call.
  assert.match(script, /validate_choices_default\(\s*parser,\s*"--job",\s*args\.job,\s*"JOB",\s*sorted\(JOB_SPECS\)/);
});

test('the file_count leg is derived from the scanned directory, not pasted', () => {
  // The tap's #810 class: a JOB_NAME arm with no file-counter reported
  // file_count:0 on every run. The count must come from JOB_SPECS and the
  // tree, never a literal.
  assert.match(script, /JOB_SPECS/);
  assert.match(script, /count_job_files/);
  assert.doesNotMatch(script, /"file_count":\s*\d/);
});

test('the shellcheck count universe is the recursive tree the job walks', () => {
  // Issue #1389: the shellcheck job's scan is a recursive find over
  // ./scripts (ludeeus/action-shellcheck at the pinned SHA runs
  // `find "${INPUT_SCANDIR}" ... -name '*.sh'`, which descends into
  // subdirectories), so the count spec must be the recursive glob. A
  // flat *.sh glob reported file_count 6 while the job scanned 35 -
  // the record undercounted by the 29 files the #1382 patrol split
  // put under scripts/patrol-modes/ and scripts/patrol-suite/, and
  // the record is the shellcheck job's only grep-able observable
  // (its gate is continue-on-error advisory). This pin fails both
  // directions: a revert to the flat glob fails the spec match, and
  // the unit-test pin below fails with it.
  assert.match(
    script,
    /"shellcheck": \("scripts", "\*{2}\/\*\.sh"\)/,
    'the shellcheck JOB_SPECS pattern must be the recursive **/*.sh glob: the action\'s find walks nested directories (scripts/patrol-modes/, scripts/patrol-suite/), and a flat *.sh glob undercounted the live tree 6-vs-35 (issue #1389)',
  );
  // The mirror direction: no surface may keep describing the universe
  // as the flat set while the spec is recursive.
  assert.doesNotMatch(
    script,
    /"shellcheck": \("scripts", "\*\.sh"\)/,
    'the shellcheck JOB_SPECS pattern reverted to the flat *.sh glob: the job\'s find is recursive, so the count would undercount every nested file again (issue #1389)',
  );
});

test('the unit-test suite pins the recursive count arm', () => {
  // The nested-directory unit test is the executable arm of the #1389
  // pin: it fails on the flat glob. If it is renamed or dropped, the
  // recursion contract loses its red-first guard.
  assert.match(testsPy, /test_shellcheck_counts_nested_scripts_recursively/);
  assert.match(testsPy, /nested_scripts/);
});

test('the exit contract carries the verdict after the record is emitted', () => {
  // Emit-before-exit (the patrol-summary contract): an unmeasured or
  // failing leg must not read as a green step either.
  assert.match(script, /return 0 if args\.status == "pass" else 1/);
  assert.match(script, /print\(f"\{SUMMARY_PREFIX\}/);
});

test('the unit-test suite exists and covers the polarity arms', () => {
  assert.ok(existsSync(new URL('../tests/test_lint_summary.py', import.meta.url)));
  assert.match(testsPy, /an_unknown_status_emits_the_record_then_exits_nonzero/);
  assert.match(testsPy, /an_env_sourced_typo_status_is_refused/);
  assert.match(testsPy, /a_missing_directory_maps_to_zero_never_a_crash/);
  assert.match(testsPy, /the_count_ignores_non_matching_files/);
});

// ── The runbook documents the record and its keys ──

test('the runbook documents the record and names its keys', () => {
  assert.match(runbook, /LINT_SUMMARY: \{\.\.\.\}/);
  for (const key of ['job', 'status', 'file_count', 'overall_status']) {
    assert.ok(runbook.includes(`\`${key}\``), `runbook must document the ${key} key`);
  }
  assert.match(runbook, /## What the record contains/);
});

test('the runbook describes the shellcheck count universe as the recursive set', () => {
  // Issue #1389: the runbook's file_count row and Verification section
  // must name the recursive glob, not the flat set the record shipped
  // with (whose "file_count 6 (the scripts/*.sh set)" claim described a
  // universe 29 files smaller than the one the job scans). The
  // doesNotMatch arms keep the stale phrasing from coming back.
  assert.match(
    runbook,
    /`scripts\/\*\*\/\*\.sh` recursively for shellcheck/,
    'the runbook file_count row must describe the shellcheck universe as the recursive scripts/**/*.sh set (issue #1389)',
  );
  assert.doesNotMatch(
    runbook,
    /`scripts\/\*\.sh` set/,
    'the runbook Verification section still names the flat scripts/*.sh set as the shellcheck universe: flip it to the recursive set (issue #1389)',
  );
});

test('the runbook carries the exact workflow step text for the applying lane', () => {
  // The Applying-the-Fix section is the workflows lane's spec (this lane's
  // token cannot push .github/workflows/**): both jobs' step text must
  // stay there so the landing PR is mechanical.
  assert.match(runbook, /## Applying the Fix/);
  assert.match(runbook, /--job actionlint/);
  assert.match(runbook, /--job shellcheck/);
  assert.match(runbook, /steps\.lint\.outcome == 'success' && 'pass' || 'fail'/);
});

// ── SLO 24 and the README index row ──

test('SLO 24 tracks the lint-summary record and states the workflow half landed', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 24 |'));
  assert.ok(row, 'SLO.md lost its SLO 24 row for the lint-summary record');
  assert.match(row, /lint-workflows-ci-summary-gap\.md/, 'SLO 24 must link the runbook');
  assert.match(row, /met since 2026-12-15/, 'SLO 24 must state the landed shape (SLO 15/16/17\'s "met since" form)');
  assert.match(row, /LINT_SUMMARY/, 'SLO 24 must name the record');
});

test('README links the lint-summary runbook with the wired record', () => {
  assert.ok(readme.includes('runbooks/lint-workflows-ci-summary-gap.md'));
  // The lookup is scoped to table rows: the Repository Structure tree
  // also names the runbook (its membership is pinned by
  // readme-inventory-counts-drift), and a bare .find() on any line
  // containing the name would hit the tree line first (issue #1394).
  const row = readme
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('lint-workflows-ci-summary-gap.md'));
  assert.ok(row, 'the README Operational Runbooks row must stay findable');
  assert.match(row, /Lint observability summary/, 'the README row must name the wired step now that it has landed');
});

// ── The wiring state stays honest in both directions ──

test('the wired state stays true: both lint workflows call the script with the landed step shape', () => {
  // The workflow half landed 2026-12-15 with the runbook's
  // Applying-the-Fix step text applied verbatim: the `id: lint` outcome
  // feed is load-bearing (it is why the record can never disagree with
  // the step conclusion), and `if: always()` is what keeps a red scan
  // recorded. A workflow that drops the step, the id, or the outcome
  // feed fails here first, while the runbook/SLO 24/README all say the
  // record is wired.
  // Plain concatenation, not a template literal: the step text contains
  // a literal `${{`, which a template literal would read as the start of
  // an interpolation (and escaping it would trade that for a useless
  // regexp-character escape CodeQL flags).
  const summaryStep = (job) =>
    '      - name: Lint observability summary\n' +
    '        if: always()\n' +
    '        run: python3 scripts/lint_summary.py --job ' +
    job +
    ' --status "${{ steps.lint.outcome == \'success\' && \'pass\' || \'fail\' }}"';
  assert.match(
    actionlint,
    new RegExp(summaryStep('actionlint').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    'actionlint.yml lost the Lint observability summary step (or its shape drifted from the landed form): restore it or flip the runbook/SLO 24/README back to the unwired state in the same change',
  );
  assert.match(
    shellcheck,
    new RegExp(summaryStep('shellcheck').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    'shellcheck.yml lost the Lint observability summary step (or its shape drifted from the landed form): restore it or flip the runbook/SLO 24/README back to the unwired state in the same change',
  );
  assert.match(actionlint, /^        id: lint$/m, 'actionlint.yml lost the id: lint the outcome feed reads');
  assert.match(shellcheck, /^        id: lint$/m, 'shellcheck.yml lost the id: lint the outcome feed reads');
});

test('the wiring state cannot lie in the other direction either: no unwired claim while the step is landed', () => {
  // The mirror arm of the pre-landing shape: while the steps are present
  // (the test above enforces that), no surface may claim the wiring half
  // is unlanded - the caveat cannot silently come back after a docs
  // sweep any more than it could silently outlive the wiring.
  const flattened = runbook.replace(/\s+/g, ' ');
  assert.doesNotMatch(
    flattened,
    /The workflow half is not yet wired/,
    'the runbook Current Status claims the workflow half is unwired while both lint workflows call lint_summary.py: flip the surfaces together (the SLO 17 flip shape; issue #1376)',
  );
  const row24 = slo.split('\n').find((line) => line.startsWith('| 24 |'));
  assert.ok(row24, 'SLO 24 row must exist');
  assert.doesNotMatch(
    row24,
    /not met for the workflow half/,
    'SLO 24 claims the workflow half is unwired while both lint workflows call lint_summary.py: flip the surfaces together',
  );
  // Table-row scoped, like the README-links test above: the Repository
  // Structure tree names the runbook too (issue #1394) and a bare
  // .find() would return the tree line, silently unguarding this row.
  const readmeRow = readme
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('lint-workflows-ci-summary-gap.md'));
  assert.ok(readmeRow, 'the README row must exist');
  assert.doesNotMatch(
    readmeRow,
    /not yet wired/,
    'the README row claims the workflow half is unwired while both lint workflows call lint_summary.py: flip the surfaces together',
  );
});

// ── The runbook's unit-test count is derived from the file (the #1405
// shape, extended after the #1410 incident) ──
//
// The scan runbook's count pin (tests/scan-summary-wiring-drift.test.mjs,
// PR #1406) reddened main's Python Unit Tests run on 2026-12-16 exactly as
// designed: PR #1408 branched from cc0fd6a, before #1406 landed, added two
// tests to tests/test_scan_summary.py on a tree where the count claim had
// no pin, and merged 61 seconds after #1406 armed it. The same PR added
// two tests to THIS suite (24 -> 26) with the runbook still claiming 24,
// and the lint runbook's Verification section had no pin at all - the
// stale claim sat on main undetected until the #1410 audit. This pin gives
// the lint count the same both-directions guard the scan count carries:
// the number is derived from tests/test_lint_summary.py at test time, so
// a suite that grows or shrinks without the runbook reddens the next run,
// and a runbook count with no number at all fails it too.
const lintTestCount = (testsPy.match(/^def test/gm) ?? []).length;
const lintVerificationSection = runbook
  .split('## Verification', 2)[1]
  ?.split('\n## ', 1)[0] ?? '';

test('the runbook states the unit-test count the test file actually carries', () => {
  // The count claim exists as a fact about the tree ("what unit-tested
  // means"); pin its form so the section cannot drift into prose with no
  // number at all (the #1410 finding's sibling, caught only by audit).
  assert.match(
    lintVerificationSection,
    new RegExp(`\\b${lintTestCount} tests\\b`),
    `tests/test_lint_summary.py carries ${lintTestCount} tests but the runbook's Verification section does not state that count: recompute the number from the file (the source-driven count shape, PR #1406, the #1410 incident class) whenever the suite grows`,
  );
});
