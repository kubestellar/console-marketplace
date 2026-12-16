# Session: ops/scan-count-pin-cross-pr-1410 (PR #1411)

- The red on main (run 49880571429, issue #1410) is the #1406 count pin
  working, not a pin defect: PR #1408 branched from cc0fd6a (before #1406
  landed at 717fc50), added two tests to tests/test_scan_summary.py on a
  tree where the runbook count had no pin, and merged 61 seconds after
  #1406 armed it. First tree carrying both halves is the merge cb54686.
- Same audit found two stale unpinned siblings: lint runbook said 24
  where tests/test_lint_summary.py carries 26 (same PR #1408), render-smoke
  said 36 where tests/test_render_smoke_summary.py carries 37 (sec-check
  390a91b, #1210's render-boundary test, Dec 8).
- Fix: three count corrections plus the #1406 source-derived pin shape
  extended to both siblings. The render-smoke derivation counts flat plus
  class-indented defs (the file keeps tests in classes; derived 37 matches
  pytest --collect-only).
- Red-first by simulation both directions (each reverted count reddens
  exactly its pin); the scan pin's live red on main is the real first
  direction.
- Issue #1410 close condition per its own body: the workflow passes on
  main. PR #1411's merge run is that verification (the PR's own head run
  already passed: PYTHON_UNIT_TESTS_SUMMARY passed 1038).
- The #1396 funnel fix (REPO_ROOT_DIR, #1397) verified locally: the mode
  resolves the repo-root registry and exits 0 on this tree; the next
  scheduled patrol (08:13 UTC Dec 17) is the live confirmation.
