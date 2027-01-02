# Session: ci/port-push-dispatch-detector-1604 (2027-01-01, ci-maintainer)

## What was done

Issue #1604 (filed this session): the push/dispatch startup_failure detector
class - 8 OpenSSF Scorecard push runs on record (June 25 + July 9/10 windows),
all zero-job, only the last 2 ever caught by chance (#414). Ported the landed
homebrew-tap PR #1295 reference implementation.

Delivered on the branch (head 1728ace, pushed):

- scripts/patrol-modes/push-dispatch-failure-count.sh - the mode
- patrol_lib.sh - PUSH_DISPATCH_DEFAULT_WINDOW_HOURS / PUSH_DISPATCH_MAX_PAGES_DEFAULT
  (DEFAULTs so env overrides survive the lib prelude - first cut assigned
  PUSH_DISPATCH_MAX_PAGES=10 directly and silently ate the override; caught by
  the pd7d suite case), push_dispatch_jq(), the copilot-automation watch row
- startup_failure_patrol.sh - dispatch arm, error-string name (placed BEFORE
  the event-caller pair so the clean-window drift pin's pinned substring
  `event-caller-failure-count|event-caller-clean-window-body)` still matches),
  two contract-block env entries (the #1489 env-var derivation gate)
- patrol-suite/push-dispatch-failure-count.test.sh - pd1-pd11
- tests/event-caller-watch-table-drift.test.mjs - seven->eight members,
  prt-only boundary correction (workflow_dispatch breaks prt-only)
- runbook detector-classes section, SLO 34 row + note, README row

## Gotchas hit

1. The marketplace harness assert_contains signature is (name, needle, hay);
   the tap suite uses (name, hay, needle). Ported asserts needed a systematic
   argument-order fix - 37 asserts.
2. Stub heredocs that write `\$*` inside an unquoted heredoc expand at
   write-time; wrapped them in `bash -c` with exported dir vars (the ec10
   inline-stub shape).
3. Multi-page stubs must record argv on the FIRST call only, or the shape
   asserts read page 2's argv.
4. The patrol-env-var-contract-drift gate (tests/) derives every env read from
   the scripts - new env vars MUST get contract-block entries.
5. The event-caller-clean-window-drift gate pins the error string's ENDING -
   new mode names go BEFORE `event-caller-failure-count|event-caller-clean-window-body)`.
6. The issue-relay claim gate: an issue filed from the plain create path
   carries the filed-for-help marker and refuses the filing lane's own PR
   claim (three refusals confirmed). Workaround per the docs #8258 / mcp
   #1624 / marketplace #1303 precedent: ready branch pushed, PR recipe +
   verification record commented (09:15Z), hive:ready-branch marker comment
   posted (09:17Z). NEXT TIME: pass --ready-branch at issue-create time when
   the fix will be written in the same session.

## Verification

Patrol suite 930/930 (916 before), node drift 622/622, branch-protection
suite green, jscpd ratchet 10=baseline. Live: July window run_count=5,
June window 3, today clean.

## Remaining

The workflow half (patrol `Check for push/dispatch startup failures` step +
PUSH_DISPATCH_* record legs) is in .github/workflows/ - needs the scanner
lane. Named in the issue, runbook and SLO 34.
