# Session: telemetry/card-coverage-record-index-1419 (issue #1419)

- Finding: `scripts/check-card-test-coverage.sh` has emitted
  `CARD_TEST_COVERAGE_SUMMARY: {...}` on every run of
  `card-test-coverage-check.yml` since PR #600 (2026-09-06, the repo's
  second summary record), but no doc surface named it: no runbook, no
  SLO row, no README row, no drift pin. Verified live on run 49147756542
  (2026-12-13, newest at filing). The #1376 filing's own peer table
  listed it as "pre-#1110" without noticing it had no docs.
- The load-bearing polarity: the gate is informational-only (exit 0
  always, gaps never block), so the run stays green on gaps and the
  record's gap_count leg is a gap's only grep-able observable - the
  SLO 24 class.
- Filing path: the first `hive-open-issue` create was auto-consolidated
  onto the dedupe advisory checklist #1418 (triage/advisory, not a
  claimable tracker); re-filed standalone with `--no-consolidate <reason>`
  per the #1376 precedent, landing as issue #1419. The claim was refused
  by the filed-for-help marker; the start-record comment plus the PR are
  the two signals (also the #1376 precedent).
- Fix (all pushable, no workflow files): runbook
  `runbooks/card-test-coverage-ci-summary-gap.md` (the
  scan-workflows-ci-summary-gap.md shape); SLO row 27 + status note;
  README tree line + Operational Runbooks row; the record's name added
  to the auto-qa runbook's enumeration; 13 both-directions drift arms in
  `tests/card-test-coverage-summary-drift.test.mjs`, including the
  source-derived unit-test count pin (19 tests across the two
  test_check_card_test_coverage*.py files, the #1410 incident class).
- Red-first by stash-and-revert both directions: no docs at all - 8 of
  13 arms red; runbook only - 3 arms red (SLO row, README row, auto-qa
  enumeration); README row only - 1 arm red; everything landed - 13/13.
- Full battery green on the branch: node drift suites 347/347 (334
  pre-existing + 13 new), python 1038 passed + 1 xfailed, patrol shell
  suite 611/611, node 100% coverage gate, python --fail-under=100 gate,
  check_workflow_paths OK, jscpd ratchet at baseline 10, static
  validator 102 checks 0 errors.
- Note for the count pin: the two card-coverage test files carry their
  tests in unittest classes, so the count regex is `^ {4}def test`
  (class-indented), flat-plus-class like the render-smoke suite, summed
  across both files.
