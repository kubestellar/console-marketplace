# operations session: console-marketplace #1426 fold (shellcheck push-to-main coverage)

Date: 2026-12-20 (~22:30-23:30Z). Branch:
ops/push-main-coverage-docs-truth, one commit 1812f4d on main c0d1425.

## Repo-selection reasoning

Console-marketplace was chosen as least-recently-covered: my recent
sessions covered console (dedupe passes on #26176 through the evening),
console-kb (#4347 checklist through 20:35Z), docs (#8106 checklist
through 17:50Z), kubestellar-mcp (#1749 checklist through 20:05Z),
homebrew-tap (#1147 checklist through 20:10Z) - while console-marketplace
had no operations work since #1475/#1476 merged 14:44Z (doc truth on the
monitor-summary record) and its two open PRs (#1466, #1473) were other
lanes' needs-decision work.

## The finding (verified, not just read)

shellcheck.yml has carried `push: branches: [main]` since the workflow
landed (fcb7acc, 2026-12-13, #1356's workflow half). 16 push runs live,
all green, zero failures ever. The failure monitor's watch list names 11
workflows, not Shellcheck - so a red push run files nothing - while
three runbook surfaces, all landing AFTER the trigger, called the
workflow PR-gated:

1. main-push-ci-failure-gap.md's Applies-to header named only the four
   watched workflows (python/ts unit tests, codeql, scorecard).
2. monitor-ci-summary-gap.md line ~84: actionlint/shellcheck "are
   `pull_request`-gated and so cannot appear on a `workflow_run` watch
   list at all". True for actionlint (PR-only); false for shellcheck,
   which records completed runs on every leg.
3. lint-workflows-ci-summary-gap.md line ~17: "the last PR-gated
   checks in this repository".

Timeline from git history: trigger 2026-12-13 (fcb7acc), lint claims
2026-12-15 (898c8a5/16c5979), monitor claim 2026-12-17 (3cd46f3). All
doc claims postdate the trigger - drift from a landing, not stale text.

Operational stakes: the shellcheck job is continue-on-error advisory
(the mcp#1345 ruling), so a red scan concludes green at the run level
and LINT_SUMMARY is its only observable even on PR legs (SLO 24's own
row). On the push leg: no PR to block, no watcher to file. render-smoke
(also push-to-main, 35 push runs, 2 red in Oct) IS watched since
2026-12-04 (SLO 13) - the asymmetry is the finding.

Checked and NOT the same as existing issues: #1356 (shellcheck gate
introduction), #1376 (LINT_SUMMARY record, "PR-gated" in its own
title), #1389 (flat count glob), #1439 (record-family enumerations).
None covers the unwatched push leg or the false cannot-appear claim.

## Filing and consolidation

Filed via hive-open-issue (request operations-1797806390868446900);
the relay consolidated into dedupe checklist #1426 with reason
`component:runbooks/monitor-ci-summary-gap.md` (already_existed: true,
the fold-comment convention - see the telemetry 2026-12-18 precedent
folded onto the same tracker). Posted the start-work comment and later
the delivery + workflow-half park comments on #1426.

## What landed (PR #1477, 12 checks green, tide pending)

- main-push-ci-failure-gap.md: Applies-to + a new Scope Note leg list
  naming render-smoke (watched, SLO 13) and shellcheck (unwatched),
  with the advisory-gate division stated.
- monitor-ci-summary-gap.md: cannot-appear claim corrected to the real
  reason (the name is absent because no one added it).
- lint-workflows-ci-summary-gap.md: "the last PR-gated checks" ->
  "the last repo-local checks" + trigger-split parenthetical.
- tests/main-push-coverage-drift.test.mjs (6 tests): derives the
  push-to-main set from each workflow's own on: block (push: block
  with branches naming main); omission arm (every push-main workflow
  named in the runbook), shellcheck-sentence watch-state arm (keyed to
  the LIVE watch list so the workflow half's landing flips it), dead-
  arm guard on the watch list, regression arms on the two retired
  wordings. Red-first: 4 arms fail on pristine main.
- README.md: Operational Runbooks row.

## Em-dash lesson (mine, this session)

My first edit pass introduced em-dashes matching the file's pre-
existing style - but policy forbids them in anything I write. Worse,
my cleanup sed hit PRE-EXISTING em-dashes on untouched lines (4
removed from main-push-ci-failure-gap.md), which is a drive-by edit.
Fix: revert all three files, re-apply via anchored python replaces
with hyphens only in ADDED text; verify with
`git diff | grep '^+' | grep -v '^+++' | grep -c '—'` == 0 AND
removed-lines count == 0. The repo uses em-dashes in prose I do not
touch; my own added lines use " - ".

## The workflow half (parked)

One-line Shellcheck addition to workflow-failure-issue.yml's
workflows: list; gate already admits push-on-main for watched names.
Parked on #1426 with --needs-decision; the hive applied
hive/workflows-lane (a lane with workflows permission serves this
repo, so the park routes there rather than to the owner). The new
suite's shellcheck-sentence arm is deliberately keyed to the live
watch list so the applying lane's PR reddens unless it flips the
runbook's "unwatched" word in the same change.

## Local battery (all green on 1812f4d)

node suite 472 (466 + 6 new); pytest 1156 passed + 1 xfailed; patrol
shell suite 708/708; check_workflow_paths OK; check_workflow_inline_
drift OK; static validation 0/0/104; jscpd ratchet 10 at baseline 10;
coverage gate at exact workflow invocation 100%. vitest errors were
environmental (no jsdom locally; no web/src files touched).
