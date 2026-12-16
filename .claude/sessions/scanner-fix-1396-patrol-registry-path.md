# Session: scanner/fix-1396-patrol-registry-path (PR #1397)

- Root cause: #1382 split moved REPO_ROOT_DIR's `dirname/..` derivation from
  scripts/startup_failure_patrol.sh into scripts/patrol-modes/patrol_lib.sh
  (one level deeper) without adding the second `..`; default registry path
  became scripts/registry.json (never existed). First scheduled patrol run
  after the split (2026-12-16 08:22 UTC) failed the funnel job.
- Why tests missed it: every check-issue-urls assertion pins REGISTRY_PATH;
  the production shape (REPOSITORY only) was never exercised.
- Fix: two-dir climb + regression assertion running the mode on an isolated
  tree from an unrelated cwd with no REGISTRY_PATH (verified both polarities
  on the isolated tree: pre-fix exits 1 "registry not found", post-fix
  queries the entry).
- Issue #1396 must stay open until the workflow passes on main (the issue
  body says so); the PR closes it via the merged patrol run.
