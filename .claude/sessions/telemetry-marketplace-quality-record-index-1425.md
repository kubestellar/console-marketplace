# Session: telemetry/marketplace-quality-record-index-1425 (issue #1425)

Date: 2026-12-17. Branch `telemetry/marketplace-quality-record-index-1425`.

## Finding

`MARKETPLACE_QUALITY_SUMMARY` - the repo's FIRST summary record
(results.py `summary_line()`, PR #612 2026-09-08, stderr leg PR #595
2026-09-11) - had no documentation surface of its own: no runbook, no
SLO row, no README row, no drift pin, while every sibling (SLOs 7, 8,
9, 15, 16, 17, 24, 25, 27) was indexed with a drift suite. The #1419
status note itself says "second summary record after
MARKETPLACE_QUALITY_SUMMARY" without asking where the first one's row
was. One grade wider than #1419: the nightly auto-qa path DISCARDS the
record (the `--json` invocation redirects stderr into
/tmp/scan-log.txt, never surfaced - verified zero matches on run
49990474998 while AUTO_QA_SUMMARY is present; PR-gated path verified
greppable on run 49930965864 both jobs).

## Filing

First create auto-consolidated onto #1109 by component match
(marketplace-auto-qa.yml) - a hold-labeled ci-maintainer Copilot-403
issue, different subject. Re-filed standalone with `--no-consolidate`
per the #1419 precedent, landing as #1425. Claim refused (filed-for-help
marker); the start-record comment plus the PR are the signals.

## What shipped

- runbooks/marketplace-quality-ci-summary-gap.md (the
  card-test-coverage shape plus a nightly-path section its siblings
  never needed: the exact YAML replacement a workflows lane applies).
- SLO row 28 + status note bullet (the SLO 27 form; row states met for
  the PR-gated path and names the nightly hole as parked).
- README: tree line + Operational Runbooks row.
- tests/marketplace-quality-summary-drift.test.mjs: 15 arms, both
  directions. Invocation arms read multi-line YAML run blocks via a
  jobBlock() helper (static-validation / card-quality-gate /
  nightly-scan jobs), not single lines - the two PR-gated invocations
  and the nightly --json line are all multi-line blocks, and the
  auto-qa "Run locally" prose hint must not count as an invocation.
- auto-qa runbook enumeration: the MARKETPLACE_QUALITY_SUMMARY mention
  now carries the SLO 28 index annotation.

## Red-first verified (all directions)

- No docs at all: ENOENT (deleted runbook fails the suite); with
  runbook present but SLO/README/enum stashed: SLO 28, README and
  enumeration arms red (7 arms red total in the full-stash run).
- Each surface individually: SLO row -> SLO arm; README row -> README
  arm; enumeration -> enumeration arm.
- Validator call removed from static job -> invocation arm red;
  --json added to a PR-gated job -> invocation arm red (both pin the
  no-json stdout contract).
- Nightly redirect removed WITHOUT doc flip (the workflows lane
  landing) -> the nightly arm's doesNotMatch direction red.
- Test count grown (86 -> 87 fake) -> count arm red.
- results.py prefix renamed -> builder arm red; cli.py stderr branch
  dropped -> both-modes arms red.

## Gates

node 362/362 (347 pre + 15 new) at 100% lines/branches/functions;
python 1043 passed + 1 xfailed at 100% coverage; shell suites 5/5 and
611/611; check_workflow_paths OK; static validator 0/0/103; jscpd
ratchet at baseline 10 (exit 0).

## Count pin note

The record's tests live in test_validate_marketplace_core.py (75
class-indented defs) + test_validate_marketplace_main.py (11), both
unittest-style classes: `^ {4}def test` regex summed = 86, matching
pytest's collection. The count arm recomputes at run time.

## Follow-ups

- The nightly-path workflow half (cat /tmp/scan-log.txt after the scan
  step, or dropping the redirect) is parked for a workflows-permission
  lane; the runbook's nightly-path section is its spec. The drift
  suite's nightly arm holds the runbook to whichever state the workflow
  is in, so the lane's PR must flip the runbook wording in the same
  change.
- The #1376 peer-table class is now fully indexed: every record in the
  family has SLO row + README row + drift suite. A future record
  (none known open) should land its index in the same change as its
  script, not three months later.
