# Session: ops/funnel-class-slo-readme-row-1414 (issue #1414)

- Finding: the Contribute-funnel class (help-wanted entry whose issueUrl
  targets a closed issue) was the only one of the patrol's five detection
  classes with no runbooks/SLO.md row, no README Operational Runbooks
  row, and no drift pin on either surface - five days after the funnel
  job landed (25e2c3c, 2026-12-11) and the same day it went
  incident-live (issue #1396, the #1382 split regression).
- Sibling asymmetry: SLO 12/18/20/22 (burst, liveness, stuck-queued,
  merged-without-validation) each carry both rows plus both-direction
  drift pins in their own wiring-drift suites.
- Fix (all pushable, no workflow files): SLO row 26 in the SLO 20/22
  form + a SLO 26 status note (mode name, index-gap citation #1414,
  incident history #1121/#1194/#1332/#1396); a README runbooks-table
  row after the merged-without-validation row (line 84); four new drift
  arms in tests/funnel-guard-wiring-drift.test.mjs in the
  stuck-queued/merged-without-validation shape (SLO row exists and names
  the mode; note names the mode and cites #1414; README row deep-links
  the section anchor and names the mode; the inverse arm so an unwiring
  cannot leave live-coverage rows behind).
- Red-first verified: with only the test changes applied (docs stashed),
  the three doc arms fail (12 pass / 3 fail); with the docs, 15/15.
- The one red suite on the tree is pre-existing (scan-summary count
  drift, issue #1410, PR #1411 open before this branch) - verified by
  stashing my change and re-running.
- Issue #1414 was filed without --claim so it carries the filed-for-help
  marker; the claim was refused by the hive and left that way per the
  refusal. The starting-work comment names this branch and the PR
  carries the issue number.
