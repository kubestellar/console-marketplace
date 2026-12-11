# Scheduled Scan Alert Gap Runbook

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/fuzz.yml`, `.github/workflows/codeql.yml`,
`.github/workflows/scorecard.yml` (weekly), and `.github/workflows/stale.yml` (daily);
plus the unalerted `console-render-smoke.yml` and `console-registry-drift.yml`
(both daily — see
[Daily cross-repo checks](#daily-cross-repo-checks-console-render-smoke-and-console-registry-drift))
and the unalerted `pull_request_target` `startup_failure` burst class documented in
[its own section](#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows)

---

## Scope Note

This runbook covers **`schedule:`-triggered** workflows that have no failure alert of
any kind today: the three weekly scans (SLI/SLO 5) plus the daily `stale.yml` run
(SLI/SLO 6). It is distinct from
[`auto-qa-pipeline-failure.md`](./auto-qa-pipeline-failure.md), which covers the
*nightly* `marketplace-auto-qa.yml` scan, and from
[`registry-incident-response.md`](./registry-incident-response.md), which covers
content incidents. See [`SLO.md`](./SLO.md#slis-and-slos) for SLI/SLO 5 and 6.

Two further daily workflows with the same gap are covered in
[their own section](#daily-cross-repo-checks-console-render-smoke-and-console-registry-drift)
below: `console-render-smoke.yml` and `console-registry-drift.yml` (SLI/SLO 13 and
14). Their gap differs in one way from the others in this runbook: they were never
on the alert's watch list at all, rather than being added to it by a later PR.

## Current Status

> **Mechanism fix has landed.** [PR #758](https://github.com/kubestellar/console-marketplace/pull/758)
> (merged 2026-09-17, closing [#607](https://github.com/kubestellar/console-marketplace/issues/607))
> applied the ready-to-apply diff previously posted on
> [issue #573](https://github.com/kubestellar/console-marketplace/issues/573#issuecomment-5578394201)
> and resolved both gaps this runbook originally documented:
>
> 1. `fuzz.yml`'s "Run fuzzing tests" step no longer swallows Atheris's exit code with
>    `|| true`. It now captures the exit code explicitly and only treats `124`
>    (the expected `timeout` deadline) as non-failing; any other non-zero exit calls
>    `exit "$FUZZ_EXIT"` so the step — and the workflow run — actually fails on a real
>    crash.
> 2. `.github/workflows/workflow-failure-issue.yml` now exists: it subscribes to
>    `workflow_run` `completed` events for `JSON Fuzzing`, `CodeQL Analysis`,
>    `OpenSSF Scorecard`, **and** `Stale Issues` (plus the later additions named in
>    the SLO table), and on a `schedule`/`workflow_dispatch` failure either opens a
>    new issue (labeled `workflow-failure`, linking back to this runbook) or
>    comments on the existing open one for that workflow. `Startup Failure Patrol`
>    joined the watch list when the patrol landed: a `workflow_run` arm can observe
>    the patrol's own ordinary failures (unlike the `startup_failure` runs it
>    patrols), so a patrol that *runs and fails* is not silent. That arm is blind to
>    the never-started class - a patrol that *stops running entirely* produces no
>    `workflow_run` event at all - which is what the
>    [liveness leg](#scheduled-workflow-liveness-never-started-class) covers. This
>    covers `codeql.yml`/`scorecard.yml` (tracked by #573) and `stale.yml` (tracked
>    by #607) in the same change.
>
> [Issue #573](https://github.com/kubestellar/console-marketplace/issues/573) has been
> closed as fixed by this change. **The mechanism has now been observed firing** (the
> "until an automated alert has been observed firing at least once" condition this
> paragraph originally set is satisfied, issue
> [#1172](https://github.com/kubestellar/console-marketplace/issues/1172)):
>
> - the monitor auto-filed [issue #1148](https://github.com/kubestellar/console-marketplace/issues/1148)
>   (2026-12-06T19:00:47Z, monitor run
>   [47688728302](https://github.com/kubestellar/console-marketplace/actions/runs/47688728302))
>   on a red `push`-to-`main` Python Unit Tests run, then
>   [#1163](https://github.com/kubestellar/console-marketplace/issues/1163) (01:42Z) and
>   [#1165](https://github.com/kubestellar/console-marketplace/issues/1165) (03:06Z) on
>   the Dec-7 recurrence of the same push failure;
> - the patrol's first scheduled run
>   ([47780244436](https://github.com/kubestellar/console-marketplace/actions/runs/47780244436),
>   2026-12-07T08:25:40Z, `success`) auto-filed
>   [issue #1171](https://github.com/kubestellar/console-marketplace/issues/1171) with
>   75 in-window `startup_failure` runs — see the incident-class section below,
>   whose running count record continues on the re-filed tracker
>   [#1192](https://github.com/kubestellar/console-marketplace/issues/1192)
>   (the burst ran six consecutive 100% days, Dec-4 through Dec-9, **362
>   in-class `startup_failure` runs in total, and ended 2026-12-09T15:38Z by
>   owner action** - repository Actions policy 28093 re-allowing
>   `pull_request_target` - with the tracker closed legitimately by the
>   owner at 15:40:07Z, the first close in the chain that was not
>   collateral; see
>   [the 2026-12-09 end section](#the-2026-12-09-end-the-owners-policy-fix-the-bursts-recovery-and-the-trackers-first-legitimate-close);
>   the tracker had spent the Dec-8 afternoon and evening in
>   a close/reopen flap that reached 28 closes against 27 reopens - the
>   fifth collateral-close vector and the flap are recorded in the Dec-8
>   continuation section, and the rotation deliverable is
>   [issue #1233](https://github.com/kubestellar/console-marketplace/issues/1233)).
>
> **Update 2026-12-09: the burst is over.** The owner applied repository Actions
> policy 28093 (narrowly scoped to this repo's `pull_request_target` workflow
> files) at 15:38Z, the last in-class `startup_failure` run had landed at
> 11:29:16Z, every `pull_request_target` run since the fix is green or
> condition-skipped, and the burst tracker was closed by the owner - the first
> legitimate close in the chain. Six consecutive 100% days, 362 in-class runs,
> zero privileged-trigger conveniences for every PR opened in the window. The
> patrol's next slot (2026-12-10 08:13 UTC) files a fresh tracker because its
> lookback still holds the Dec-9 pre-fix runs; that fresh tracker receives the
> clean-window all-clear the following day. Full record:
> [the 2026-12-09 end section](#the-2026-12-09-end-the-owners-policy-fix-the-bursts-recovery-and-the-trackers-first-legitimate-close).
>
> The "Detecting a Failure Today" table below is retained anyway: it remains the
> fallback for exactly the window the alerting layer cannot cover — while the monitor
> or the patrol is itself down, delayed past a period, or its filing step fails (the
> self-monitoring and liveness gaps those rows document), the Actions tab is the
> ground truth.
>
> **`scorecard.yml`'s pre-existing outage is a separate, still-open problem.** As of
> 2026-09-15, `OpenSSF Scorecard` had failed on every run (both `push` and the weekly
> `schedule` trigger) since 2026-08-31T18:13:01Z (last success) — 79 consecutive red
> runs across ~14.3 days, most recently
> [run 34920414145](https://github.com/kubestellar/console-marketplace/actions/runs/34920414145)
> (2026-09-15T02:14:29Z). Root cause per the job log (e.g.
> [run 34089835030](https://github.com/kubestellar/console-marketplace/actions/runs/34089835030)):
> `docker pull gcr.io/openssf/scorecard-action:v2.4.0` is rejected with
> `denied: This API method requires billing to be enabled` — an upstream GCR billing
> gate on the public `ossf/scorecard-action` image used by
> `kubestellar/infra/.github/workflows/reusable-scorecard.yml`. This is **not** a bug in
> this repo's workflow YAML or something the new alert mechanism can fix by itself — it
> only ensures the *next* occurrence of this (or any other) scheduled failure gets a
> filed issue instead of going unnoticed. See
> [Detecting a Failure Today](#detecting-a-failure-today) and
> [Triage](#triage) below before assuming a local cause.
>
> **Update 2026-09-18:** `scorecard.yml`'s `push`-triggered runs have been green
> since 2026-09-17T07:15:27Z (9 consecutive successes as of this writing) — the
> upstream GCR billing gate appears to have cleared. The weekly `schedule`-triggered
> run (next due 2026-09-21, per the `cron: '0 6 * * 1'` trigger) has not yet
> reconfirmed this independently — the last `schedule` run (2026-09-14) was still a
> failure — so do not mark this fully resolved until that scheduled run is also
> green.
>
> **Update 2026-09-26: fully resolved.** The 2026-09-21T06:13:34Z weekly
> `schedule`-triggered run (run
> [35567533814](https://github.com/kubestellar/console-marketplace/actions/runs/35567533814))
> completed with `conclusion: success` — the GCR billing gate outage is confirmed
> cleared on both trigger types. No `workflow-failure`-labeled issue is open for
> `scorecard.yml`, `fuzz.yml`, `codeql.yml`, or `stale.yml` as of this writing, and
> `workflow-failure-issue.yml`'s own runs all show `conclusion: skipped` (its
> guard correctly finding nothing to report), consistent with every monitored
> scheduled workflow currently passing.

## When to Use This Runbook

- You want to confirm this week's `fuzz.yml`, `codeql.yml`, or `scorecard.yml` run
  actually completed and (for `fuzz.yml`) actually found no crash, rather than trusting
  a green check mark.
- You are investigating an unrelated incident and want to rule out a silent scan
  failure as a contributing factor.
- You found `startup_failure` runs in the Actions tab and need to tell the transient
  correlated-burst class (see
  [the incident-class section](#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows))
  from the repo-local, permanent classes (#703, #971).

## Detecting a Failure Today

| Workflow | Schedule (UTC) | Signal | Where to look |
|---|---|---|---|
| `fuzz.yml` | Mon 03:00 | A real Atheris crash now fails the step and the run (the `\|\| true` swallow is fixed); `workflow-failure-issue.yml` files/updates a `workflow-failure`-labeled issue on a `schedule`/`workflow_dispatch` failure | Issues search: `label:workflow-failure "JSON Fuzzing" in:title`, or Actions → `JSON Fuzzing` → latest run |
| `codeql.yml` | Mon 04:00 | `workflow-failure-issue.yml` files/updates a `workflow-failure`-labeled issue on a `schedule`/`workflow_dispatch` failure | Issues search: `label:workflow-failure "CodeQL Analysis" in:title`, or Actions → `CodeQL Analysis` → latest run |
| `scorecard.yml` | Mon 06:00 | `workflow-failure-issue.yml` files/updates a `workflow-failure`-labeled issue on a `schedule`/`workflow_dispatch` failure | Issues search: `label:workflow-failure "OpenSSF Scorecard" in:title`, or Actions → `OpenSSF Scorecard` → latest run |
| `startup-failure-patrol.yml` | Daily 08:13 UTC | The patrol queries the Actions API for `pull_request_target` runs concluded `startup_failure` over a 26-hour lookback and files/comments a deduplicated `workflow-failure`-labeled issue (the only viable detector: a `workflow_run` arm can never observe a `startup_failure` source run). Its own ordinary failures alert via `workflow-failure-issue.yml`, which watches `Startup Failure Patrol`; a patrol that stops running entirely is the never-started class, covered by the workflow's `liveness` job, which runs the patrol script's `check-liveness` mode on the same cron and files a `workflow-failure`-labeled liveness issue (see [the liveness section](#scheduled-workflow-liveness-never-started-class)); the workflow's `funnel` job (issue #1287's workflow half) runs the patrol script's `check-issue-urls` mode on the same cron for the Contribute-funnel stale-tracker class (see [the Contribute-funnel section](#marketplace-contribute-funnel-stale-tracker-links-help-wanted-class)). The title dedup in both this workflow and `workflow-failure-issue.yml` reduces a multi-match to the oldest open issue and logs a `::warning::` on the pair (the 2026-12-08 #1192/#1238 coexistence window: a re-filing during a tracker flap must never break the comment step's single-issue assumption); the dedup selection lives once, in the patrol script's regression-tested `select-tracker` mode (issue #1245: the four inline copies of the block drifted between the two commits of #1244; the rewiring replaced every copy with a mode invocation, and the `check_workflow_inline_drift.py` gate plus the `tests/issue-dedup-single-select.test.mjs` copy-identity suite now block their return). The patrol also carries its own resolution and observability legs (the port of console-kb's specs 8/9, from the #1238 folded finding): a clean window posts the `clean-window-body` all-clear on the open tracker (see [Closing the loop](#closing-the-loop-the-trackers-close-condition)), every run leaves a `STARTUP_FAILURE_PATROL_SUMMARY` record, and the `audit-tracker-closes` mode re-derives the tracker's close contract post-hoc (a closed burst tracker with no clean-window all-clear on its timeline is a reported violation) | Issues search: `label:workflow-failure "pull_request_target startup_failure burst" in:title`, or Actions → `Startup Failure Patrol` → latest run |

`workflow-failure-issue.yml` only fires on `schedule`/`workflow_dispatch` runs (not on
`push`/`pull_request` runs of `codeql.yml`/`scorecard.yml`), and only files/comments once
per still-open issue — it does not re-notify beyond that comment. The Actions tab
remains the ground-truth signal; use the table above as the primary alert path and the
Actions tab as a fallback if you suspect the alert workflow itself failed to run.

## Triage

1. Open the specific failed (or, for `fuzz.yml`, suspiciously terse) run in the
   Actions tab and read the full step log.
2. For `fuzz.yml`: search the "Run fuzzing tests" log for Atheris crash output (a
   Python traceback plus a reproducer input) printed *before* the unconditional
   "Fuzzing completed successfully" line — that combination means a real crash was
   masked.
3. For `codeql.yml`/`scorecard.yml`: a red run usually indicates an infra flake, an
   Actions runner image change, or a pinned-action version bump; re-run via
   `workflow_dispatch` (`scorecard.yml`) or push a trivial `main` commit
   (`codeql.yml`, which also triggers on `push`) to confirm whether it reproduces.
4. For `scorecard.yml` specifically: check the "Pull down action image" step log first.
   A `docker pull gcr.io/openssf/scorecard-action:...` failure with
   `denied: This API method requires billing to be enabled` (the confirmed cause of the
   ongoing failures since 2026-09-02, see [Current Status](#current-status)) is an
   upstream GCR/vendor billing issue, not something this repo or
   `kubestellar/infra`'s `reusable-scorecard.yml` can fix directly — do not spend time
   re-pinning the action version. Confirm by checking whether other
   `kubestellar/*` repos using the same reusable workflow show the identical pull
   error at the same time; if so, escalate upstream (ossf/scorecard-action) rather than
   treating it as repo-local.

## Recovery

- **`fuzz.yml` crash:** file (or update) an issue with the reproducer input from the
  log, then fix the underlying parsing code the fuzz target exercises
  (`test_json_parsing` in the generated `fuzz/fuzz_json_parser.py`).
- **`codeql.yml`/`scorecard.yml` failure:** apply the fix implied by the log (action
  version bump, permission change, etc.) and confirm the next scheduled or manually
  dispatched run is green.
- The `workflows`-permission-gated fix landed in
  [PR #758](https://github.com/kubestellar/console-marketplace/pull/758), closing
  [#607](https://github.com/kubestellar/console-marketplace/issues/607) and
  [#573](https://github.com/kubestellar/console-marketplace/issues/573) via the
  `workflow-failure-issue.yml` addition — see [Current Status](#current-status) above
  and SLO 5/SLO 6 in [`SLO.md`](./SLO.md#slis-and-slos), both now updated to reflect the
  mechanism is live.

## Verifying Recovery

- Confirm the next scheduled run of the affected workflow completes green and, for
  `fuzz.yml`, that the log shows no Atheris crash output above the completion message.
- The `workflow-failure`-labeled issue the monitor auto-filed closes itself once
  the workflow recovers: `workflow-failure-issue.yml`'s `close-on-recovery` job
  (landed per issue
  [#1222](https://github.com/kubestellar/console-marketplace/issues/1222), the
  workflow-file remainder of the #1210 lifecycle-gap finding) closes the matching
  open issue within one `workflow_run` event of the green run, with a comment
  naming that run. If the issue is still open one `workflow_run` event after the
  run above went green, close it by hand with a comment naming the green run —
  [`main-push-ci-failure-gap.md`](./main-push-ci-failure-gap.md)'s "Closing the
  Auto-Filed Issue After Recovery" section has the full procedure and the measured
  cost of leaving these open.

## Stale Issues Workflow

`.github/workflows/stale.yml` had the same gap as the three workflows above. It is now
covered by the same `workflow-failure-issue.yml` mechanism (merged in
[PR #758](https://github.com/kubestellar/console-marketplace/pull/758), closing
[#607](https://github.com/kubestellar/console-marketplace/issues/607)): a `schedule`/
`workflow_dispatch` failure of `Stale Issues` files or updates a `workflow-failure`-
labeled issue the same way as `fuzz.yml`/`codeql.yml`/`scorecard.yml` above.

| Workflow | Schedule (UTC) | Signal | Where to look |
|---|---|---|---|
| `stale.yml` | Daily 00:00 | `workflow-failure-issue.yml` files/updates a `workflow-failure`-labeled issue on a `schedule`/`workflow_dispatch` failure | Issues search: `label:workflow-failure "Stale Issues" in:title`, or Actions → `Stale Issues` → latest run |

A silent daily failure here means stale issues/PRs stop being triaged. Triage and
recovery follow the same pattern as `codeql.yml`/`scorecard.yml` above: open the failed
run's log, identify the cause (usually a reusable-workflow break or a permissions
change), fix it, and confirm the next scheduled or `workflow_dispatch`-triggered run is
green.

## Daily cross-repo checks: `console-render-smoke` and `console-registry-drift`

**Watched since 2026-12-04.** `workflow-failure-issue.yml`'s watch list now names
nine workflows (`JSON Fuzzing`, `CodeQL Analysis`, `OpenSSF Scorecard`,
`Stale Issues`, `Marketplace Auto-QA`, `Python Unit Tests`, `TypeScript Unit Tests`,
`Console Render Smoke Test`, `Console Registry Drift Check`). Until 2026-12-04
neither of these two was on it, and neither had a runbook section or SLO row; the
gap was tracked by [issue #1086](https://github.com/kubestellar/console-marketplace/issues/1086),
which was collateral-closed by a closing-reference created for the docs-half PR
[#1088](https://github.com/kubestellar/console-marketplace/pull/1088) while this
workflow half was still pending (the same mechanism recorded for the docs
repository's freshness trackers). The watch-list addition landed from the
workflows-permission lane; the historical record below is preserved unchanged.

| Workflow | Schedule (UTC) | Also runs on | What a red run means |
|---|---|---|---|
| `Console Render Smoke Test` (`console-render-smoke.yml`, added by [#1000](https://github.com/kubestellar/console-marketplace/pull/1000), 2026-10-19) | Daily 08:00 | `push`/`pull_request` on `main` touching `registry.json`, `dashboards/**`, `card-presets/**`, `themes/**`, `e2e/console-render-smoke/**`, the pinned-console action, or the workflow itself | The only automated check that a `registry.json` entry actually renders in Console is failing: either the sample entry is broken (content incident — see [`registry-incident-response.md`](./registry-incident-response.md)), or the pinned console build/behavior changed under the marketplace (cross-repo incident) |
| `Console Registry Drift Check` (`console-registry-drift.yml`, added by [#974](https://github.com/kubestellar/console-marketplace/pull/974), 2026-10-15) | Daily 07:00 | `workflow_dispatch` only | `scripts/validate_marketplace_lib/ts_parsing.py`'s regex parse of console's `cardRegistry.ts`/`cardDescriptors.registry.ts` no longer matches console `main`: the static cross-repo validation (including `card_type`-existence checks) is computing against a stale or empty parse — the #953/#1077 regex-drift class |

### Confirmed missed-detection window (2026-10-19/20)

`console-render-smoke.yml` was red on `main` for **24 hours** with no alert, no
runbook, and no `workflow-failure` issue:

- Run [39235675266](https://github.com/kubestellar/console-marketplace/actions/runs/39235675266)
  (`push`, `main`, head `055d885` — the workflow's own introduction commit) failed
  2026-10-19T10:11:39Z. Root cause: the custom-title precedence defect documented in
  [#1001](https://github.com/kubestellar/console-marketplace/issues/1001). Detected
  55 minutes later only because an agent happened to be auditing the Actions tab;
  no alert fired because the workflow was not on the watch list (it still is not).
- Run [39402141800](https://github.com/kubestellar/console-marketplace/actions/runs/39402141800)
  (`push`, `main`, head `89f214a` = the [#1007](https://github.com/kubestellar/console-marketplace/pull/1007)
  merge) failed again 2026-10-20T09:38:19Z, three seconds after the merge landed.
- `main` stayed red until run [39406227817](https://github.com/kubestellar/console-marketplace/actions/runs/39406227817)
  passed at 2026-10-20T10:12:01Z (head `e0091dd` = the [#1008](https://github.com/kubestellar/console-marketplace/pull/1008)
  revert). The daily scheduled leg at 08:10 that day had run green on pre-#1007
  `main`, so the schedule neither detected nor reported the regression.
- No `workflow-failure`-labeled issue exists for either run to this day.

This is the same incident shape that motivated SLO 10 (commit `27b7773` broke
`main` for ~2h40m on 2026-10-03, caught only manually), with a longer window.

### Detecting a failure manually (historical fallback; the alert now covers both)

```bash
gh run list --repo kubestellar/console-marketplace --workflow=console-render-smoke.yml \
  --json conclusion,createdAt,event,headBranch \
  --jq '.[] | select(.conclusion=="failure")'
gh run list --repo kubestellar/console-marketplace --workflow=console-registry-drift.yml \
  --json conclusion,createdAt,event \
  --jq '.[] | select(.conclusion=="failure")'
```

For `console-render-smoke.yml`, red `push`-to-`main` runs are the signal that
matters most (a PR that broke its own checks was usually caught before merge; a
red `main` push means a merge landed broken). Scheduled runs failing in isolation
usually mean the pinned console commit drifted or a runner image changed, not a
content regression.

### Triage

1. Open the failed run and read the Playwright report artifact
   (`console-render-smoke-report-<run_id>`) and the preview-server log step.
2. If the failing assertion names a specific registry entry (dashboard, card-preset,
   theme), treat it as a content incident and follow
   [`registry-incident-response.md`](./registry-incident-response.md); roll the entry
   back with a revert PR rather than editing it in place if users are affected.
3. If the failing step is `Build console frontend`, `Install console dependencies`,
   or `Install Playwright Chromium`, the pinned console commit or the runner image
   changed under the marketplace: re-dispatch the workflow first (transient), then
   re-pin the console commit in `.github/actions/checkout-console-pin` if it
   reproduces.
4. For `console-registry-drift.yml`, the run's own output names which parse count
   shrank or went empty. That means `ts_parsing.py` needs realigning with console's
   current `cardRegistry.ts`/`cardDescriptors.registry.ts` (see
   [#1077](https://github.com/kubestellar/console-marketplace/issues/1077) for the
   durable fix — consuming console's published `card-registry-manifest.json` instead
   of regexes). Until then, treat every cross-repo validation result computed while
   the check is red as untrustworthy.

### Recovery

Apply the fix implied by the triage, then confirm the next run on the same trigger
is green. File an Incident Report (see
[Recording the Incident](#recording-the-incident)) if the red run persisted past the
workflow's next scheduled run without recovering, exactly as for the watched
workflows above.

## Incident class: correlated `startup_failure` bursts across all `pull_request_target` workflows

**Not covered by any alert in this repository.** `workflow-failure-issue.yml`'s job
gate is `conclusion == 'failure'` only, and its watch list contains none of the
`pull_request_target`-triggered workflows (`greetings.yml`, `ai-fix.yml`,
`copilot-automation.yml`). A run that GitHub rejects before creating any job concludes
`startup_failure`, not `failure`, so even adding the names to the watch list alone
would not fire the alert.

### Observed instance (2026-12-04)

On 2026-12-04 at 04:12:39-04:12:40 UTC, all three `pull_request_target` workflows in
this repository failed `startup_failure` on the same PR event (PR [#1071](https://github.com/kubestellar/console-marketplace/pull/1071),
branch `scanner/fix-1070`, head `2d097a0`), triggered by `hivecommons-hive[bot]`:

| Run | Workflow | Created | Conclusion |
|-----|----------|---------|------------|
| [47264862433](https://github.com/kubestellar/console-marketplace/actions/runs/47264862433) | Greetings | 04:12:39Z | `startup_failure` |
| [47264864053](https://github.com/kubestellar/console-marketplace/actions/runs/47264864053) | AI Fix with Copilot | 04:12:40Z | `startup_failure` |
| [47264865998](https://github.com/kubestellar/console-marketplace/actions/runs/47264865998) | Copilot PR Automation | 04:12:40Z | `startup_failure` |

The class **recurred throughout the day in this repository**: a second
`Copilot PR Automation` `startup_failure` at 04:36:17Z on the same PR (#1071, a
synchronize event), all three workflows again at 04:39:59-04:40:01Z on
PR [#1072](https://github.com/kubestellar/console-marketplace/pull/1072), the PR that
documents this class (while that PR's `pull_request`-triggered checks
(static-validation, validate, card-quality-gate, Validator Unit Tests, JSON Fuzzing,
CodeQL) all passed on the same head SHA), and then on every later `pull_request_target`
event: 04:50:29Z, 05:45:14-15Z, 06:29:54-06:33:11Z, 07:14:34-07:15:37Z,
08:14:16-17Z, 08:35:55-57Z, and 09:56:23Z — and then on every later `pull_request_target`
event into the night. **Every single `pull_request_target` run in this repository on
2026-12-04 failed `startup_failure`: 49 of 49 runs, zero
successes, across 21 PR events on 14 branches** (`scanner/fix-1070`,
`ops/pr-target-startup-failure-runbook`, `architect/read-card-manifest`,
`scanner/fix-1075-shellcheck`, `scanner/fix-1076-typecheck`, `sec/fix-jscpd-pin`,
`outreach/card-type-list-authority`, `docs/correct-self-monitoring-runbook-status`,
then `scanner/fix-1077-retire-dead-trio`, `scanner/fix-1086-watch-list`,
`telemetry/registry-drift-observability-summary`, `scanner/fix-1093` twice at
19:47Z and 20:37Z, and `ops/slo11-mutual-watch-docs`), spanning 04:12:39Z through
**23:58:38Z**, the last `pull_request_target` event in this repository that day
(the final triple: runs [47450902393](https://github.com/kubestellar/console-marketplace/actions/runs/47450902393),
[47450903788](https://github.com/kubestellar/console-marketplace/actions/runs/47450903788),
[47450904973](https://github.com/kubestellar/console-marketplace/actions/runs/47450904973)
at 23:58:37-38Z, all three workflows, zero jobs, 404 logs — the same burst
signature; earlier-day examples: runs [47298934911](https://github.com/kubestellar/console-marketplace/actions/runs/47298934911),
[47298936594](https://github.com/kubestellar/console-marketplace/actions/runs/47298936594),
[47311194859](https://github.com/kubestellar/console-marketplace/actions/runs/47311194859),
all with zero jobs). The 28-runs-through-09:56Z figure this section originally
recorded (and issue [#1087](https://github.com/kubestellar/console-marketplace/issues/1087)
recalibrated to) was a same-morning snapshot: the burst did not stop at 09:56Z, it
ran the full day and the first hours of 2026-12-05 — the last Dec-4 event
(23:58:38Z) and the first Dec-5 event (00:03:28Z) are under five minutes apart, so
the two days are one sustained condition with a calendar boundary in the middle.
The corrected two-day record is in
[issue #1125](https://github.com/kubestellar/console-marketplace/issues/1125).
The multi-repo window was **not** two hours: sibling
`startup_failure` runs were still being created after 11:51Z (console-kb,
homebrew-tap, kubestellar-mcp, console, and docs all show runs in the 10:20-11:51Z
range), i.e. **20+ hours sustained from 02:54:36Z** (first `docs` run) through the
end of 2026-12-04 - and the condition then ran for two further full days (see the
Dec-5 and Dec-6 sections below: roughly 54 hours org-wide through the 2026-12-06
~09:15Z verification, still 100% in every checked sibling) - and every
`pull_request_target` run in every checked `kubestellar/*` repository on 2026-12-04
failed the same way (docs 5/5, homebrew-tap 12/12, kubestellar-mcp 15/15, console and
console-kb likewise 100% on every page checked). The last org-wide
`pull_request_target` success before that day was 2026-12-01 (Greetings run
[46590673793](https://github.com/kubestellar/console-marketplace/actions/runs/46590673793)
in this repository). Treat this as a sustained, org-wide, all-day condition, not a
momentary blip: for the whole day, the greeting comment and the Copilot
automation conveniences did not run on any PR event in this repository.

### The 2026-12-05 recurrence (the second consecutive 100% day)

The condition did not clear overnight: **every `pull_request_target` run on
2026-12-05 also failed `startup_failure` - 54 of 54 runs through the 23:50:27Z
event** (the day's full, closed total; the earlier "48 of 48 through 22:34:07Z"
figure in [issue #1125](https://github.com/kubestellar/console-marketplace/issues/1125)
was that issue's 23:25Z same-day snapshot, and the day kept producing events for
another 25 minutes), 24 PR-event clusters on 15 branches, spanning 00:03:28Z (four
minutes 51 seconds after the last Dec-4 event) through 23:50:27Z. Newest triples:
runs [47577624315](https://github.com/kubestellar/console-marketplace/actions/runs/47577624315),
[47577625371](https://github.com/kubestellar/console-marketplace/actions/runs/47577625371),
[47577626435](https://github.com/kubestellar/console-marketplace/actions/runs/47577626435)
(22:34:05-07Z, branch `strategy/unified-controls-gate`), then the two post-snapshot
clusters [47584271125](https://github.com/kubestellar/console-marketplace/actions/runs/47584271125),
[47584272192](https://github.com/kubestellar/console-marketplace/actions/runs/47584272192),
[47584273232](https://github.com/kubestellar/console-marketplace/actions/runs/47584273232)
(23:47:14-16Z, branch `ops/burst-day-counts-1125` - the count-record fix's own
branch) and [47584547536](https://github.com/kubestellar/console-marketplace/actions/runs/47584547536),
[47584549480](https://github.com/kubestellar/console-marketplace/actions/runs/47584549480),
[47584550810](https://github.com/kubestellar/console-marketplace/actions/runs/47584550810)
(23:50:25-27Z, branch `architect/preset-metadata-consistency-1124`), all zero
jobs, 404 logs - the same signature. Per workflow: Copilot PR Automation 22,
Greetings 17, AI Fix with Copilot 15. Zero `pull_request_target` successes either
day; the last success in this repository remains the 2026-12-01 Greetings run
cited above. Sibling same-day rates at the 23:25Z verification: console 513/513,
console-kb 94/94, docs 97/97, kubestellar-mcp 66/66, homebrew-tap 115/115 — the
org-wide, cross-repo classification is unchanged, and with it the response
guidance: no workflow churn here. This second consecutive 100% day is what
crossed the escalation threshold below and produced
[issue #1110](https://github.com/kubestellar/console-marketplace/issues/1110)'s
detector proposal; the corrected count record is
[issue #1125](https://github.com/kubestellar/console-marketplace/issues/1125),
and the three-day continuation (including this day's closed total) is
[issue #1140](https://github.com/kubestellar/console-marketplace/issues/1140).
The fourth day (2026-12-07) is recorded in the Dec-7 continuation section below
and carries the patrol's first auto-filed issue,
[#1171](https://github.com/kubestellar/console-marketplace/issues/1171).

### The 2026-12-06 continuation (the third consecutive 100% day)

The condition ran into a **third consecutive 100% day**: as of the
~09:15Z verification, **every `pull_request_target` run on 2026-12-06 had
failed `startup_failure` - 22 of 22 runs through the 09:11:29Z event** (the day
was still producing events at filing), 10 PR-event clusters on 8 branches
(`architect/preset-metadata-consistency-1124`, `outreach/new-dashboard-card-types`,
`telemetry/fuzz-corpus-themes-1110`, `sec/fix-pip-hash-1130`, `sec/patrol-1110`,
`telemetry/single-quality-summary-1132`, `scanner/unflag-implemented-presets`,
`quality/port-workflow-paths-gate`), spanning 00:36:40Z through at least
09:11:29Z (newest triple at that snapshot: runs [47631779853](https://github.com/kubestellar/console-marketplace/actions/runs/47631779853),
[47631780871](https://github.com/kubestellar/console-marketplace/actions/runs/47631780871),
[47631781782](https://github.com/kubestellar/console-marketplace/actions/runs/47631781782),
all three workflows, zero jobs - verified: `GET .../runs/47631781782/jobs`
returns `total_count: 0`). **The day closed at 63 of 63 runs** (100%, spanning
00:36:40Z-23:56:17Z; the day's last triple is runs [47719151695](https://github.com/kubestellar/console-marketplace/actions/runs/47719151695)
and siblings on branch `ops/slo12-patrol-dates-1155`) - the same
snapshot-to-closed-total drift the Dec-4 and Dec-5 sections record (issues
[#1125](https://github.com/kubestellar/console-marketplace/issues/1125)/[#1140](https://github.com/kubestellar/console-marketplace/issues/1140)).
The 63 is the day's own run count (16 `AI Fix with Copilot` + 31
`Copilot PR Automation` + 16 `Greetings`, per-workflow pagination verified
2026-12-08 against the repo-wide date-range query; 15 of the 63 fall before
the first patrol window's ~06:25Z edge and 48 in it, the split the Dec-7
section below records); the "90 of 90" this paragraph carried from PR #1181
through PR #1189 was a double-count: 63 (Dec-6's full day) + 27 (the Dec-7
runs through 06:16:17Z that the SLO 12 row already counts in Dec-7's own
day), the same 27 runs counted in both days' totals.
Sibling same-day rates at the same verification were
again 100% (console 100+, console-kb 27, docs 47, kubestellar-mcp 37,
homebrew-tap 38), which extends the org-wide condition that started
2026-12-04 02:54:36Z to roughly 54 hours - superseding this section's earlier
"20+ hours" duration claim. Zero `pull_request_target` successes in this
repository for five days (last success 2026-12-01T06:28:15Z). The
external/cross-repo classification, and with it the response guidance (no
workflow churn here), is unchanged by the third day: the sibling check still
shows the same-minute correlation in every repository. The count record for
this day is [issue #1140](https://github.com/kubestellar/console-marketplace/issues/1140).

### The 2026-12-07 continuation (the fourth consecutive 100% day, and the patrol's first firing)

The condition ran into a **fourth consecutive 100% day**: **all 57
`pull_request_target` runs on 2026-12-07 through the 23:14:22Z event failed
`startup_failure** (the 09:54:20Z count of 30 on 9 branches - `scanner/mutual-watch-1095`,
`telemetry/registry-drift-tracker-refresh`, `architect/kubeflow-notary-option-a-1137`,
`scanner/fix-1159`, `scanner/fix-1163`, `guide/docs-prbody-close-vector`,
`scanner-2/wire-registry-drift-summary`, `ops/patrol-liveness-1169`,
`telemetry/patrol-first-firing-1172` - extended by the 12:47Z-23:14Z PR stream on
`telemetry/dec7-count-close-1171`, `architect/tracker-contract-guard-1176`,
`scanner/wire-liveness-1169`, `sec/fix-md-escape-1178`,
`quality/extend-smoke-sample-crossplane-otel`,
`quality/jscpd-ratchet-main-glue-tests`, the dependabot PR and
`telemetry/dec7-count-extend-1171`),
spanning 00:25:17Z-23:14:22Z. The 09:40Z verification saw 27 runs on 8 branches
through 06:16:17Z and no run since - silence, not recovery, as it turned out:
three more runs landed at 09:54Z (the patrol-first-firing PR's own event, the
snapshot-to-closed-total drift the Dec 4/5/6 counts each needed a second pass
to correct) and the 12:43Z verification again saw no run since 09:54:20Z (no PR
events to trigger them). The PR stream then resumed and the day's count kept
climbing past every snapshot taken of it: 45 runs through the 14:45:52Z event,
50 through the 16:26:07Z event, 53 through the 18:07:20Z event (newest run
[47886865696](https://github.com/kubestellar/console-marketplace/actions/runs/47886865696),
zero-jobs signature re-verified), and **57 in-class runs through the 23:14:22Z
event at the 23:50Z verification** (newest run
[47942356248](https://github.com/kubestellar/console-marketplace/actions/runs/47942356248))
- all 57 `startup_failure`, across 17 branches for the day, the sixth snapshot
extension of this one day (the same drift the Dec 4/5/6 counts each needed a
second pass to correct, now inside a single day four times over). The four runs
after 18:07:20Z are PR #1186's own push events
(`telemetry/dec7-count-extend-1171`, 23:10:39Z-23:14:22Z), so the day's total
climbs even from the PRs that record it. No `pull_request_target` run has
occurred since 23:14:22Z as of the 23:50Z verification - silence (no PR events
to trigger them; PR #1186 was the last, merged 23:42:26Z), not recovery: the
siblings kept failing in the same window (console at 23:19:20Z, docs at
22:48:34Z, kubestellar-mcp at 22:07:04Z, console-kb at 20:03:21Z, homebrew-tap
at 16:28:58Z, all `startup_failure`). The midnight boundary (23:56:16Z Dec 6 to
00:25:17Z Dec 7) is 29 minutes, so Dec 6/7 are one sustained condition spanning
a calendar day, the same shape Dec 4/5 took.

**This is the first burst window the patrol detected.** The patrol's first
scheduled run ([47780244436](https://github.com/kubestellar/console-marketplace/actions/runs/47780244436),
2026-12-07T08:25:40Z, `success`) found the burst in-window and auto-filed
[issue #1171](https://github.com/kubestellar/console-marketplace/issues/1171)
at 08:25:50Z, labeled `workflow-failure`/`bug`/`lifecycle/frozen`, with all **75
in-window runs** in its table (48 from Dec 6 + 27 from Dec 7, the window edge
being the 26-hour lookback from 08:25:40Z, i.e. 2026-12-06 ~06:25Z). The
re-filed burst-window tracker was
[issue #1238](https://github.com/kubestellar/console-marketplace/issues/1238);
that issue carried the count record for the covered portion beyond the first
window and for every later run until the burst ended. The tracker was closed
2026-12-09T15:40:07Z by the owner after the root cause was fixed with a
repository Actions policy that again allows the `pull_request_target` event
(policy 28093, applied 15:38Z; verification run 48338932490 started and
progressed past the event gate rather than failing `startup_failure`), so the
record is finalized, not rotated: no successor tracker is open, and a future
burst files a fresh tracker under the patrol's dedup title. It is the successor to the
first window's record and to its first re-filing: #1171 was collateral-closed
**thirteen times** on 2026-12-07 (a relay-rewritten `Fixes #1171` keyword in
PR #1174's body at 13:07:16Z, then a sweep/prow re-close loop through
23:40:54Z re-firing that immutable connection on every later merge touching
the connected graph - tracked owner-side in
[issue #1182](https://github.com/kubestellar/console-marketplace/issues/1182)),
so the record rotated to the re-filed tracker #1185; #1185 was then
collateral-closed **three times within 17 minutes** on 2026-12-08 (prow at
01:40:16Z on the #1190 merge, because the opening relay rewrote that PR's
`Refs` citation into a `Fixes` keyword - the same #1174 vector; then the
sweep at 01:48:30Z and 01:56:56Z, keyed on #1190's claim metadata and firing
over `lifecycle/frozen`), so the record rotated again to a fresh tracker with
a clean timeline under the patrol's exact dedup title; that tracker, #1192, then
took twenty-eight collateral closes on 2026-12-08 (the Development-link close at
16:51:18Z and the close/reopen flap through 17:41:56Z - the fifth vector and
the war, recorded in the Dec-8 continuation below), so the record rotated a
third time to
[issue #1238](https://github.com/kubestellar/console-marketplace/issues/1238),
filed 2026-12-08 19:03:08Z from a moment the flap held #1192 closed. Every run after the
first window's edge (the three 09:54Z runs, then the 12:47Z-23:14Z PR
stream, 57 in-class runs through the 23:14:22Z event at the 23:50Z
verification, then the 23:58Z triple and Dec-8's runs) is recorded on the
open tracker instead, the same covered-portion/full-day split the Dec-6
count took; the Dec-8 continuation section below records the fifth
consecutive 100% day that trail is now climbing. The tracker's own history
is why the record needs the patrol's
comment loop rather than a one-shot filing, and it is why this paragraph's
contract citation names the re-filed tracker: each rotation was forced by
the merge of a PR whose body citation the opening relay had rewritten
(#1186's merge at 23:42:26Z kept the present-tense contract sentence on
#1171 while the sweep held it closed, redding the tracker-contract liveness
arm on the merge's own main push, run 47946926805, issue #1187; #1190's
merge at 01:40Z closed #1185 the same way, redding run 47964499955, issue
#1191) - the guard working as designed, on the wrong tracker. The
recurring-close mechanism stays parked owner-side in
[issue #1182](https://github.com/kubestellar/console-marketplace/issues/1182).

### The 2026-12-08 continuation (the fifth consecutive 100% day)

The condition ran into a **fifth consecutive 100% day**: **all 64
`pull_request_target` runs on 2026-12-08 through the 14:43:00Z event failed
`startup_failure`** at the ~15:0xZ fifth-pass verification (the day still
producing events: 00:20:18Z-14:43:00Z, PR-event triples plus singles on
twenty branches -
`ops/count-record-rotate-1187`, `ops/dec6-count-correction-1185`,
`ops/rotate-record-1192`, `outreach/repoint-funnel-trackers`,
`ops/dec8-fifth-day-record-1192`, `ops/dec8-fifth-day-record-1192-repick`,
`scanner/fix-1205`, `ops/dec8-count-extend-1192`,
`outreach/funnel-tracker-liveness-guard`, `sec/fix-md-escape-1178-remainder`,
`ops/dec8-relay-rewrite-record-1208`, `quality/patrol-issue-urls-escape`,
`telemetry/issue-lifecycle-doc-1210`, `guide/docs-slo17-status-note`,
`outreach/readme-community-section`, `quality/card-coverage-test-hermeticity`,
`scanner/fix-1222`, `outreach/installability-check`,
`strategist/runbook-likely-done-vector`, `guide/docs-python-floor` -
each triple one `AI Fix with Copilot` + one `Copilot PR Automation` + one
`Greetings` per branch, with four further singles (two
`Copilot PR Automation` runs on `ops/dec8-count-extend-1192` at 08:47:14Z -
PR #1207's merge-back push - and on `quality/patrol-issue-urls-escape` at
10:45:25Z and 11:13:40Z, one on `outreach/installability-check` at 14:11:46Z),
per-workflow split 20/24/20; zero-jobs
signature re-verified on all six runs of the two newest triples at the ~05:15Z
verification and on all three runs of the newest triple (48084707975,
48084705499, 48084710562, `guide/docs-python-floor`, 14:42:59Z-14:43:00Z) at
this fifth pass, `GET .../runs/<id>/jobs` returning `total_count: 0`). The day's
count is a snapshot, not a closed total - the same snapshot-to-closed-total drift
the Dec 4/5/6/7 sections each needed a second pass to correct, and the same drift
this day itself has now taken four times (12 of 12 through the 04:16:40Z event at
the ~05:15Z verification, 15 of 15 at the 06:33Z re-verification during PR
#1204's re-land, 21 of 21 at the ~08:00Z third pass, 28 of 28 through the
09:26:10Z event at the ~09:35Z fourth pass, 64 of 64 through the 14:43:00Z event
at the ~15:0xZ fifth pass); every triple so far is the PR
stream's own push events (the three count-record rotation PRs #1189/#1190/#1193,
the funnel-tracker PR #1199, the fifth-day record PR #1203 and its sweep-killed
re-land #1204, the scanner PR behind the supersession-misfire record
[issue #1205](https://github.com/kubestellar/console-marketplace/issues/1205),
the count-extend PR #1207, the funnel-tracker liveness-guard PR #1209, the
relay-rewrite-record PR behind issue #1208's record, and the day's eleven
later PRs: the md-escape remainder, the patrol-URLs escape, the
issue-lifecycle doc, the SLO 17 status note, the README community section, the
card-coverage hermeticity, the close-on-recovery job PR #1223 behind
[issue #1222](https://github.com/kubestellar/console-marketplace/issues/1222),
the installability check, the likely-done-vector record PR #1227, and the
Python-floor guide),
so the count climbs even from the PRs that record it. The four-day closed total
through the 23:14:22Z Dec-7 bound remains
223 (49 + 54 + 63 + 57); Dec-7's own day closed at 60 when the 23:58Z triple
(runs [47949397339](https://github.com/kubestellar/console-marketplace/actions/runs/47949397339)
and siblings, PR #1188's push) landed after the 23:50Z verification, the seventh
snapshot extension across the four recorded days. The org-wide picture at the
~15:0xZ fifth-pass verification (Actions API, `event=pull_request_target`
totals for the day): console 489, console-kb 63, docs 60, kubestellar-mcp 54,
homebrew-tap 32, every examined run concluded `startup_failure` - the burst
remains five-repository-wide on its fifth day.

**The tracker survived its first merge after the second rotation, then lost one
more close to the same mechanism.** The re-filed tracker
[#1192](https://github.com/kubestellar/console-marketplace/issues/1192) was
collateral-closed a fourth time at 04:36:15Z on Dec 8: PR #1193's merge fired the
`hive-close-on-merge` marker (its own rotation PR - the marker was attached by the
relay that opened it, not by the PR's Refs-only body), and the reopen at 04:55:42Z
carried fresh Actions-API evidence rather than a bare reopen (the 04:55Z comment's
per-repo table, 04:00Z-04:55Z). That makes the tracker's close-reopen history
fourteen closes of #1171, three of #1185, one of #1192 - the fifth shape the
owner-side #1182 loop has now produced. The close condition is unchanged and still
unmet: a patrol window with zero in-class `pull_request_target` runs, verified per
repo (the 04:55Z comment re-verified all six repos failing in the window; the
scanner's 05:58Z-06:00Z patrol-window comment re-verified it again with a
per-repo table). The patrol's second scheduled run fired at 08:22Z (run
[48018976257](https://github.com/kubestellar/console-marketplace/actions/runs/48018976257),
~9 minutes past its 08:13 UTC slot) and commented on the open exact-title tracker
with 57 in-window runs across 18 branches - no duplicate was filed, the dedup
title held.

**The tracker then took a fifth collateral close, and for the first time the
liveness guard - not a patrol comment - was what surfaced it.** PR #1207 (the
count-extend PR, merged 09:04:15Z) carried the same deliberate discipline as its
predecessors: a `Refs`-only citation in both its commit message and its submitted
body, with the closing-keyword adjacency audited before the sign-off. The live PR
body on GitHub nonetheless gained an appended closing keyword aimed at the tracker
after the PR was opened - the same relay-rewrite vector that closed #1171 via
PR #1174 and #1185 via PR #1190 - and prow closed
[#1192](https://github.com/kubestellar/console-marketplace/issues/1192) on the
merge at 09:04:17Z, two seconds after it. What was new this time: the
tracker-contract registry's liveness test
(`tests/closing-keyword-tracker-collision.test.mjs`, test 18) fetched the
protected number on the next `push`-to-main run of `Python Unit Tests` (run
[48025635464](https://github.com/kubestellar/console-marketplace/actions/runs/48025635464),
09:04:18Z, one second after the merge), saw it closed, and failed the job - the
first collateral close in the chain caught by the automated guard rather than by
someone reading the tracker. The monitor auto-filed
[issue #1208](https://github.com/kubestellar/console-marketplace/issues/1208)
("Workflow failure: Python Unit Tests") with the runbook link, the tracker was
reopened at 09:23:17Z per the runbook's triage steps (the close condition was and
is unmet: the patrol's own 08:22Z window comment carried 57 in-class runs). Two
further sweep-driven closes followed the reopen in the next twenty minutes
(09:29:53Z, reopened 09:31:55Z; 09:41:46Z, reopened 09:43:23Z) - the
`hive/partially-addressed` label the rotation PRs attached keeps the task-list
sweep re-targeting the tracker, the same loop shape #1185 took on the morning's
first rotation. The close-reopen history stood at that point at fourteen closes
of #1171, three of #1185, four of #1192; the afternoon war below took the
re-filed tracker's own day total to twenty-four.

**The fifth day's record PR survived one supersession misfire and re-landed.**
PR #1203 (the fifth-day record, head 8906d2d) was closed unmerged at ~06:0xZ by
the hive's supersession sweep, which read its `Refs #1192` citation as a claim on
the closed ancestor #1185 and closed it as duplicate work; the diff never touched
#1185's subject and #1192 is open, so nothing was actually superseded, and main's
tip at the close carried no Dec-8 record at all. The commit was re-landed
byte-identical as [PR #1204](https://github.com/kubestellar/console-marketplace/pull/1204)
and merged 07:00:24Z, which is why the fifth-day section above exists on the
default branch; the misfire itself is recorded as
[issue #1205](https://github.com/kubestellar/console-marketplace/issues/1205)
(the #1182 owner-side loop's sixth shape: same actor family keyed on derived
claim metadata rather than what the PR says, same blast radius of losing a day
of the record, different surface - the PR instead of the tracker).

**The #1182 loop then produced a sixth shape: closing the PR that carries the
record, not the tracker.** At 05:54:19Z on Dec 8 the hive's supersession sweep
(marker `hive:pr-supersession-sweep`) closed the unmerged record PR #1203 with
the comment "Claimed issue: console-marketplace#1185 / Closing PR: #1190",
although #1203 never claimed #1185: its head commit message and body cite only
the open tracker #1192, with a deliberately non-closing `Refs` citation (the
discipline the tracker-contract registry exists for), and the number 1185
appears nowhere in its message or body as a claim. The sweep followed the
tracker rotation chain (#1185 -> #1192) backwards from derived claim metadata
and attributed the closed ancestor's number to the PR. Its duplicate-work
premise also did not hold: #1192 is open, and main's tip at the close (`16fdd0b`,
#1199's merge) carried no fifth-day record - nothing superseded the PR, whose
checks were all green (CodeQL all three legs, validator unit tests, fuzz,
marketplace quality gate, dco). The repair is mechanical - the same commit
re-landed byte-identical as PR #1204, merged 07:00:15Z - and the mechanism
postmortem with the repo-side boundary is
[issue #1205](https://github.com/kubestellar/console-marketplace/issues/1205):
nothing in this repository's files can stop a hive-side sweep, and the
closing-keyword collision suite correctly found nothing to flag, because the PR
did everything right and was closed anyway. The record PR is the only thing
that keeps the tracker's history on the default branch, so a false supersession
costs more than a stale PR; the close history above stays the count of TRACKER
closes, and PR closes of this shape are counted separately (one so far: #1203).

**The tracker's fifth collateral close was the first the liveness guard caught,
not a patrol comment.** PR #1207 (the count-extend PR, merged 09:04:15Z) did
everything the closing-keyword discipline requires - `Refs`-only citation in
the commit message and the submitted body, adjacency audited before sign-off -
but the live PR body gained an appended closing keyword aimed at the tracker
after opening (the relay-rewrite vector, the same one that closed #1171 via
PR #1174 and #1185 via PR #1190), and prow closed
[#1192](https://github.com/kubestellar/console-marketplace/issues/1192) at
09:04:17Z. The tracker-contract registry's liveness test
(`tests/closing-keyword-tracker-collision.test.mjs`, "a protected tracker that
GitHub shows closed fails this suite (the relay-rewrite vector)") fetched the
protected number on the next `push`-to-main `Python Unit Tests` run
([48025635464](https://github.com/kubestellar/console-marketplace/actions/runs/48025635464),
created one second after the merge) and failed the job; the monitor auto-filed
[issue #1208](https://github.com/kubestellar/console-marketplace/issues/1208),
the tracker was reopened at 09:23:17Z per
[main-push-ci-failure-gap.md](./main-push-ci-failure-gap.md)'s triage steps,
and two further sweep-driven closes (09:29:53Z and 09:41:46Z, reopened
09:31:55Z and 09:43:23Z) followed the same morning. This is
the fifth collateral close of the re-filed tracker and the ninth of the
count-record chain (#1171 x14, #1185 x3,
#1192 x4) and the whole reason the liveness test exists: every prior close in
the chain was found by a human or agent reading the tracker, minutes to hours
later; this one was red on `main` within one second of the merge that caused
it. The guard cannot prevent the close (nothing repo-side can; see the
boundary note above), but it converts the collateral close into an actionable
CI failure with the recovery command in the failure message itself.

**The morning's two sweep closes became an afternoon close/reopen war, and the
guard reddened `main` four times while it ran.** After the 09:43:23Z reopen the
tracker did not hold: the likely-done sweep (the fourth collateral-close
vector, recorded as a failure class in
[main-push-ci-failure-gap.md](./main-push-ci-failure-gap.md) and diagnosed as
[issue #1225](https://github.com/kubestellar/console-marketplace/issues/1225))
closed it twenty more times between 09:57:04Z and 15:02:11Z (24 closes on the
day, 04:36:15Z-15:02:11Z, against 24 reopens, the last at 15:04:15Z; cadence
2-9 minutes, every state-change actor the same bot identity - the reopens are
the liveness machinery and agent sessions), with four
`push`-to-`main` `Python Unit Tests` runs reddening on the tracker-contract
liveness arm while the tracker was closed at run time -
[run 48039517902](https://github.com/kubestellar/console-marketplace/actions/runs/48039517902)
(10:25:19Z on `a2d0d02`, the #1212 merge, subtest 18 - the 10:12:07Z close
held through the run, reopened 10:33:40Z),
[run 48045734124](https://github.com/kubestellar/console-marketplace/actions/runs/48045734124)
(11:02:20Z on `396350c`, the #1221 merge, subtest 18 - the 11:02:11Z close
landed nine seconds before the run started),
[run 48059959213](https://github.com/kubestellar/console-marketplace/actions/runs/48059959213)
(12:28:18Z on `a6b3cd6`, the #1223 merge, subtest 18 - the 12:08:45Z close
held through the run, reopened 13:01:14Z) and
[run 48083786553](https://github.com/kubestellar/console-marketplace/actions/runs/48083786553)
(14:38:19Z on `57ce14d`, the #1227 merge - the likely-done-sweep runbook's own
landing, subtest 18 - the 14:38:30Z close landed eleven seconds after the run
started) - the monitor auto-filing
[issue #1224](https://github.com/kubestellar/console-marketplace/issues/1224)
for the 12:28Z red and commenting the 14:39Z red on it. The green runs between
them (09:43:19Z on `1e274f6`, 09:53:19Z on `d9f5d00`, 10:56:18Z on `8ac3614`,
11:57:16Z on `904ed1c`) are the moments the reopen side held the tracker open
across a push - the guard's own pass/fail pattern measuring the war. The
close/reopen history of the re-filed tracker therefore stands at 24 closes
and 24 reopens on the day (the runbook's earlier tally of "four closes of
#1192" was the 09:43Z snapshot; the war figure is the timeline's count,
04:36Z-15:02Z), and the tracker was open at the ~15:0xZ fifth-pass
verification, reopened 15:04:15Z. The war's deadlock
shape - the guard requires the tracker open, the recovery-close job from
PR #1223 requires a green run, the sweep keeps closing the tracker - is
recorded with its diagnosis in issue #1225; nothing repo-side can stop the
sweep, and the recovery-close job closes issue #1224 on the first green
`push`-to-`main` run after a reopen holds.

**The war outlived the 15:04Z tally: a fifth collateral-close vector closed
the tracker on a keyword-free merge, and the flap is the standing state.**
PR #1231 (the sixth-pass count extension, branch
`ops/dec8-sixth-pass-count-1192`) was opened 15:19:18Z with the full
citation discipline - a `Refs`-only body line, two commit messages whose
1192 citations say "deliberately not a closing keyword", no closing keyword
anywhere in the submitted text - and yet the opening relay attached a
Development-side link from the PR to this tracker (`connected` event on the
PR's timeline, 15:19:19Z, one second after opening; the PR's
`closingIssuesReferences` therefore shows 1192), and
`kubestellar-prow[bot]`'s merge at 16:51:15Z closed the tracker at
16:51:18Z through that link alone. No keyword fired; the
closing-keyword collision suite's BEFORE-side scan and the PR-side
liveness arm both had nothing to see, because the link is not text any
commit or body carries - it is a Development-panel connection attached
hive-side at PR-open, the fifth collateral-close vector in the chain
(after the commit-message prose, the PR-body keyword, the relay's
body-append rewrite, and the claim-metadata sweeps;
[issue #1233](https://github.com/kubestellar/console-marketplace/issues/1233)
records the full evidence). `lifecycle/frozen` does not stop it - the
label blocks `stale.yml`, not a Development-linked merge close. The
close made the day 25 closes against the 17:32:22Z reopen's 25, and the
war re-fired past the freeze: closes at 17:41:56Z and later took the
day to 28 closes against 27 reopens by 17:42Z, the sweep and the reopen
machinery still trading the tracker at a minutes cadence. `main` is red
in the same flapping pattern - the 16:51Z push run
([48111095463](https://github.com/kubestellar/console-marketplace/actions/runs/48111095463),
created one second after the merge, subtest 18) is the first red of the
fifth-vector phase, and every `Python Unit Tests` run that starts while
the tracker is closed reds on the liveness arm while every run that
starts while it is open passes it. The rotation to a fresh tracker - the
same repair #1171 -> #1185 -> #1192 each needed - is the tracked
deliverable in
[issue #1233](https://github.com/kubestellar/console-marketplace/issues/1233)
and has landed:
[issue #1238](https://github.com/kubestellar/console-marketplace/issues/1238)
was filed 2026-12-08 19:03:08Z from a moment the flap held #1192 closed
(the 17:40Z attempt had been deduped into the then-open #1192), under the
patrol's exact dedup title with the `workflow-failure`/`bug`/`lifecycle/frozen`
label set, so the patrol's 08:13 UTC run comments on it instead of filing a
parallel tracker. With the contract sentence above rotated to #1238, the
registry's protected set points at an open tracker and the liveness arm is
green again.

Signature (verified on all three runs): zero jobs (`GET .../runs/<id>/jobs` returns
`total_count: 0`), zero check runs, and 404 on the run-logs endpoint — a run rejected
at parse/startup time, not a step-level failure. In the same minute, every
`pull_request`-triggered workflow on the identical head SHA succeeded (`Validate JSON`,
`JSON Fuzzing`, `Marketplace Quality Gate`, `CodeQL Analysis`) or completed
(`Python Unit Tests` failed with a real, job-level test failure; `Copilot DCO` was
skipped by its guard). This is the same correlation signature documented for
console-kb's 2026-11-09 and 2026-12-04 bursts, and the burst window here fell inside
the same multi-repo window (see below).

### The 2026-12-09 end (the owner's policy fix, the burst's recovery, and the tracker's first legitimate close)

The burst ended **2026-12-09 by owner action, not by self-healing**: the owner
applied repository Actions policy 28093 ("Allow pull_request_target for PR
automation workflows", the same remedy applied to homebrew-tap as policy 28097)
at 15:38Z, after the earlier root-cause comment on the tracker had re-classified
the condition as GitHub's default Actions event policy blocking
`pull_request_target` on public repositories (enforced 2026-12-02) rather than a
transient platform regression. The tracker
[#1238](https://github.com/kubestellar/console-marketplace/issues/1238)
carries both comments in full: the 15:16Z root-cause audit (29 workflow files
across the six managed repos, nothing wrong in the YAML, the cross-org cohort
observation) and the 15:40Z fix comment naming the policy id, its narrow
`workflow_path` include list, the verification run, and the rollback command.

**The burst's final day and closed totals.** 2026-12-09 produced **39 in-class
runs** (9 `AI Fix with Copilot`, 21 `Copilot PR Automation`, 9 `Greetings`, on 9
branches: `arch/select-tracker-mode`,
`ci/scheduled-workflow-failure-signal-drift`,
`ops/1200-gate-record-landing-state`, `scanner/fix-1238-script`,
`scanner/fix-1245`, `scanner/fix-1251`, `scanner/fix-1255-pytest-data-roots`,
`scanner/fix-main-preset-allowlist`, `telemetry/patrol-page-cap-fatal-1248`)
from 00:57:37Z through **11:29:16Z**
([run 48291853975](https://github.com/kubestellar/console-marketplace/actions/runs/48291853975),
the burst's last `startup_failure`). No in-class run occurred between 11:29:16Z
and the 15:38Z fix - a four-hour silence gap that is PR-stream silence, not
recovery (the same caveat every recorded day carries; the silence held no
evidence either way until the fix landed). The verified fix boundary: the
owner's verification run
[48338932490](https://github.com/kubestellar/console-marketplace/actions/runs/48338932490)
(`Copilot PR Automation`, 15:38:46Z) started and was `skipped` by its own job
condition rather than `startup_failure` - a blocked event produces no run at
all, so any started run proves the event gate is open - and the first full
post-fix success is
[run 48349358914](https://github.com/kubestellar/console-marketplace/actions/runs/48349358914)
(`Greetings`, 16:27:57Z, `success`). Every `pull_request_target` run in this
repository since the fix has concluded `success` or `skipped` (5 successes and
13 skips on Dec-9 post-fix, verified 2026-12-10), and the burst did not recur.

The closed per-day totals for the whole outage window (each counted by unique
run id against same-day `created=` ranges, the method that agrees with the
patrol's own window count of 112 for Dec-8 06:26 through Dec-9 08:27):
**Dec 4: 49, Dec 5: 54, Dec 6: 63, Dec 7: 60, Dec 8: 97, Dec 9: 39 - 362
in-class runs over six consecutive 100% days**, the last success before the
window being
[run 46590673793](https://github.com/kubestellar/console-marketplace/actions/runs/46590673793)
(2026-12-01T06:28:15Z) and the first after it run 48349358914 above, a
~5.6-day span. The runbook's earlier per-day figures (49, 54, 63, 60 and the
Dec-8 snapshot of 71-of-71 at the ~17:40Z verification) were same-day
snapshots of still-producing days; the Dec-8 closed total is 97 (the 16:06:13Z
event that stood at 71 when the fifth-pass verification ran, plus the day's
post-verification stream) and Dec-9's is the 39 above. The four-day closed
total recorded above as 223 (49 + 54 + 63 + 57) is now 226 with Dec-7's own
day closed at 60; the six-day window total is the 362 above.

**The tracker closed legitimately for the first time in the chain.**
[#1238](https://github.com/kubestellar/console-marketplace/issues/1238) was
closed by the owner at **15:40:07Z**, three seconds after posting the fix
comment, and its timeline shows exactly one close event and zero reopens - the
first tracker in the #1171 -> #1185 -> #1192 -> #1238 chain to close without a
collateral-close mechanism (the chain's cumulative history: fourteen closes of
#1171, three of #1185, twenty-eight of #1192, and now one legitimate
human close of #1238). The close arrived roughly 16 hours before the next
08:13 UTC patrol slot could have reported a clean window, which is exactly the
shape the close audit's closer-classification fix (issue
[#1262](https://github.com/kubestellar/console-marketplace/issues/1262))
landed for: a `User` close is its own evidence, so the audit reports this
close OK rather than as a permanent false violation, while the two historical
`Bot` closes without an all-clear (#1185's and #1192's sweep closes) remain
recorded violations.

**What the next patrol slots do (the expected fresh filing, not a regression).**
The tracker's close on a human act means the patrol's dedup title finds no open
tracker, and its 26-hour lookback still holds Dec-9 pre-fix runs for one more
day: the 2026-12-10 08:13 UTC slot's window (from Dec-9 ~06:13) contains the
day's last 20 in-class runs, so that run **files a fresh burst tracker** under
the exact dedup title with those runs - the record of a recovered burst, not a
recurrence (no in-class run has occurred since 11:29:16Z Dec-9; every
`pull_request_target` run since the fix is green or condition-skipped). The
2026-12-11 08:13 UTC slot's window no longer contains any Dec-9 run, so that
run posts the `clean-window-body` all-clear on the fresh tracker (the
"Comment clean window on open tracker" step), and a maintainer closes it with
that comment as the evidence - the full close contract, exercised end to end
for the first time since the resolution and observability legs landed. Treat
the fresh filing as expected behavior; treat only a close without the
all-clear (or a fresh filing after the Dec-11 clean window) as a regression.
**How it actually resolved:** the filing half of this prediction arrived
verbatim (the 2026-12-10 slot filed the fresh tracker), but the owner closed
it as detector replay at 14:34:52Z the same day, before any clean window
could report - [the next subsection](#the-2026-12-10-fresh-filing-and-the-owners-replay-close-the-predicted-endgame-superseded)
records the filing, the close, and the Dec-11 slot's recorded expected shape.

**The postmortem remainder.** The Recording section's postmortem threshold
names `fuzz.yml`/`codeql.yml`/`scorecard.yml`/`stale.yml` incidents
explicitly, so the burst class is outside its letter - but the burst ran six
consecutive 100% days (362 runs, zero privileged-trigger conveniences: no
greeting comments, no Copilot automation, no AI-fix runs on any PR opened
Dec-4 through Dec-9 pre-fix), which is the "comparable multi-day streak"
shape the threshold exists to catch. A closing analysis for the outage window
using [`postmortem-template.md`](./postmortem-template.md) is the recorded open
remainder; this section is the timeline it would build from. **That remainder
is now delivered:**
[`postmortems/2026-12-04-pull-request-target-startup-failure-burst.md`](./postmortems/2026-12-04-pull-request-target-startup-failure-burst.md)
(filed per [issue
#1272](https://github.com/kubestellar/console-marketplace/issues/1272), with
this section as its timeline source).

### The 2026-12-10 fresh filing and the owner's replay close (the predicted endgame, superseded)

The expected-fresh-filing paragraph above predicted this day's patrol slot
correctly and then was overtaken by the owner's disposition of the filing:
record both halves, because the Dec-11 slot's behavior is only readable
against them.

**The filing arrived exactly as predicted.** The 2026-12-10 patrol slot ran
green ([run 48504908823](https://github.com/kubestellar/console-marketplace/actions/runs/48504908823),
created 08:28:20Z; the ~15-minute offset from the 08:13 cron is the daily
queue), `STARTUP_FAILURE_PATROL_SUMMARY` reading
`{"status":"burst","run_count":"20","action":"issue"}`: the 26-hour window
(from Dec-9 ~06:13) held exactly the day's last 20 in-class runs, Dec-9
06:41:11Z through 11:29:16Z on six branches
(`ci/scheduled-workflow-failure-signal-drift`,
`ops/1200-gate-record-landing-state`, `scanner/fix-1238-script`,
`scanner/fix-1251`, `scanner/fix-1255-pytest-data-roots`,
`scanner/fix-main-preset-allowlist`) - 5 `AI Fix with Copilot`, 10
`Copilot PR Automation`, 5 `Greetings`. With no open tracker left (the
successor closed 15:40:07Z the day before), the dedup title matched nothing,
so the slot filed a fresh one under the exact title:
[#1276](https://github.com/kubestellar/console-marketplace/issues/1276),
08:28:29Z, 20-row run table, the record of a recovered burst, not a
recurrence. The liveness arm reported all scheduled workflows within cadence
on the same run.

**The owner closed the fresh tracker as detector replay before any clean
window could report.** At 14:34:52Z the owner posted a closing comment and
closed the tracker one second later (`not_planned`) with the same ruling
applied org-wide that day (five repos' fresh trackers closed 14:34:50-57Z):
the event gate is already open (current runs healthy, every
`pull_request_target` run since the fix green or condition-skipped), the
filing is the detector reading a window that still contains pre-policy runs,
and "the detector needs to ignore runs older than the policy's activation
and to dedupe against an existing open burst issue per repo" - tracked
separately by the owner's own words, not by this runbook. The close audit
classifies this close **OK** under the #1262 human-close arm (a `User` close
is its own evidence; verified live: 5 closed trackers, 2 violations, both
historical `Bot` closes), so the audit step on every later patrol reads it
clean.

**What the 2026-12-11 slot therefore does (the recorded expected shape).**
The all-clear-plus-maintainer-close endgame the paragraph above predicted
cannot happen: there is no open tracker to receive the clean-window comment
(nothing re-filed since the close; verified live, zero `startup_failure` runs
in this repository since 11:29:16Z Dec-9), and the clean-window step searches
open issues only. The 2026-12-11 08:13 UTC slot's window (from Dec-10 ~06:13)
contains no in-class run, so the slot runs the "Comment clean window on open
tracker" step's else branch - "No open burst tracker; nothing to resolve",
`PATROL_ACTION=none` - the first clean window in the patrol's history passing
green and silent by design, not a defect. A fresh filing on that or any later
slot would mean a NEW in-class run (a genuine recurrence), not replay; the
org-wide policy ids for reference: console 28092, console-marketplace 28093,
console-kb 28094, docs 28095, kubestellar-mcp 28096, homebrew-tap 28097.

### Why it is not a local defect

- The three workflow files are byte-identical between the last known-good
  `pull_request_target` run ([Greetings run 46590673793](https://github.com/kubestellar/console-marketplace/actions/runs/46590673793),
  2026-12-01, success) and the failing heads: the last commit touching any of them is
  `f56573d` (2026-10-10), ~8 weeks and many green `pull_request_target` runs before
  the burst.
- `greetings.yml`/`ai-fix.yml`/`copilot-automation.yml` call
  `kubestellar/infra` reusable workflows pinned to immutable SHA
  `220beeeb`; that commit still resolves and still contains all three
  `reusable-*.yml` files with `workflow_call:` triggers (verified 2026-12-04).
- The same burst class hit sibling repositories in the same window, including
  workflows with **no** reusable workflow at all: `kubestellar/docs` from 02:54:36Z
  (five workflows across three windows: AI Fix with Copilot, Labeler, Greetings,
  Copilot PR Automation, PR Verifier), `kubestellar/console` from 03:09Z intermittently
  through at least 04:33Z (Hold Issue Guard, Tier Classifier, New Contributor PR Gate,
  PR AI Coding Notice, Hive Interactive, Greetings: all self-contained),
  `kubestellar/kubestellar-mcp` at 03:33:29-30Z (PR Verifier — self-contained;
  Greetings; AI Fix with Copilot), and `kubestellar/console-kb` at 04:03:30-33Z (four
  workflows, incl. self-contained PR Verifier since #3441).
  `kubestellar/homebrew-tap` had no `pull_request_target` runs in the window.
  Every affected workflow in `docs`, `console`, and `kubestellar-mcp` that calls no
  `kubestellar/infra` reusable workflow still `startup_failure`ed, which rules out
  any shared-pin theory as the root cause for this window.
- Conclusion: a transient external condition on GitHub's privileged
  (`pull_request_target`) dispatch path. The working set of evidence rules out the
  repo-local failure modes this repo has hit before (the missing-reusable-workflow
  class of #703/#444, which is 100% and permanent, and the self-reference class of
  #971, which fails every push).

### Detecting it manually

```bash
gh api "repos/kubestellar/console-marketplace/actions/runs?per_page=100" \
  --jq '.workflow_runs[] | select(.conclusion=="startup_failure") |
        [.id, .name, .event, .created_at, .head_branch] | @tsv'
```

Corroborate against siblings before assuming a repo-local cause (any one of them
failing the same way at the same time indicates the external/transient class; on
2026-12-04, five of the six `kubestellar/*` repos that run `pull_request_target`
workflows were hit within the same two-hour window):

```bash
for repo in console console-kb kubestellar-mcp docs homebrew-tap; do
  gh api "repos/kubestellar/$repo/actions/runs?per_page=100" \
    --jq '.workflow_runs[] | select(.conclusion=="startup_failure") |
          [.name, .created_at] | @tsv' | sed "s/^/$repo /"
done
```

### Impact assessment

- **Merge safety: none.** All PR merge gates in this repository run on the
  `pull_request` event (static-validation, card-quality-gate, validate,
  Python/TypeScript unit tests, JSON Fuzzing, CodeQL) and were green on the affected
  head SHA. No `required_status_checks`-protected check depends on a
  `pull_request_target` workflow.
- **What is actually lost during a burst:** the greeting comment on new PRs, and the
  Copilot PR-automation/ai-fix conveniences. Both re-run on the next matching PR
  event after the transient condition clears.

### Response

1. Verify the burst signature (zero jobs, zero check runs, 404 logs) with the command
   above, and check siblings for the same-minute correlation.
2. Do **not** change any `.github/workflows/` file in response to a burst that is
   correlated across sibling repositories: the byte-identical-file evidence above
   means there is nothing repo-local to fix, and a repin/reguard churn would add real
   risk to guard against a transient. The repo-local startup_failure classes this
   repository has already hit (#703, #971) were *permanent* (every run for
   days/months) and *repo-unique* (no sibling showed the same signature at the same
   time); a cross-repo correlated burst is not that. Duration alone does not change
   this: the 2026-12-04 condition ran all day org-wide (the full day, 49 of 49 runs
   here, 100% of `pull_request_target` runs in every checked sibling repository,
   20+ hours from the first org-wide run) and still cleared
   without any repository change here.
3. Watch the next `pull_request`/`pull_request_target` events on a new PR in this
   repo. If the same workflow names fail `startup_failure` again on a *later,
   different* PR while `pull_request`-triggered workflows stay green, **and siblings
   are clean at that time**, escalate as repo-local and re-triage from the #703
   playbook (check the reusable-workflow pin resolves and the caller file parses).
   The sibling check is the discriminator: same-minute correlation across repos means
   external; a repo failing alone means repo-local.
4. If bursts recur at a rate that materially delays PR processing (greeting or
   Copilot automation never running), file an issue proposing detection — with one
   hard constraint learned the hard way in
   [kubestellar/console-kb#3980](https://github.com/kubestellar/console-kb/issues/3980):
   a `startup_failure` **arm on `workflow-failure-issue.yml` cannot work**, because
   GitHub never starts a `workflow_run`-triggered run for a source run that failed
   at startup (console-kb's arm, merged 2026-12-04 07:40Z, produced 81 alert runs
   over the next 5 hours, all skipped, zero issues, against 22 `startup_failure`
   completions it should have caught). The only reliable detection surface is a
   **scheduled patrol that queries the Actions API** (`gh api .../actions/runs`
   filtered on `conclusion == "startup_failure"`, as the manual command above
   does); console-kb#3980 carries the folded original spec. **Landed:** the patrol
   exists as [`startup-failure-patrol.yml`](../.github/workflows/startup-failure-patrol.yml)
   (daily 08:13 UTC cron, 26-hour lookback), running the regression-tested
   `scripts/startup_failure_patrol.sh` from issue #1110 step 1 (its `list-runs`
   mode is exactly the manual command); the shape follows
   kubestellar/homebrew-tap PR #835, hardened by
   homebrew-tap#836/#838. The `list-runs` walk's page cap is fatal, not
   silent ([#1248](https://github.com/kubestellar/console-marketplace/issues/1248),
   the [homebrew-tap #905](https://github.com/kubestellar/homebrew-tap/pull/905)
   / [kubestellar-mcp #1515](https://github.com/kubestellar/kubestellar-mcp/issues/1515)
   contract): the API's own `total_count` for the window query is compared
   against the fetched total, so a window the 10-page cap cannot cover exits 1
   naming both numbers instead of reporting the newest 1000 runs as the whole
   burst (the oldest runs, which establish burst duration, are the ones a cap
   drops). `list-runs` also drops every run created before the repository
   Actions policy that allows `pull_request_target` was created (the
   burst cutoff, [issue #1284](https://github.com/kubestellar/console-marketplace/issues/1284),
   the [console #25668](https://github.com/kubestellar/console/pull/25668)
   canonical fix this repository's shell copy ports): the earliest
   active enabling policy's `created_at` read from
   `repos/<owner>/<repo>/actions/policies`, falling back to the
   `POLICY_CUTOFF` override and then the recorded activation instant
   `2026-12-09T15:27:20Z`, so a resolved burst's pre-fix history can
   never count as current evidence and re-file a settled issue. The
   policies endpoint is not readable by the repository token the
   patrol runs with (a 403 is the expected live shape), so the
   fallback is loud on stderr, never silent. A window holding only
   pre-policy runs reads as a clean window: the 2026-12-10 08:13 UTC
   slot's filing of fresh tracker
   [#1276](https://github.com/kubestellar/console-marketplace/issues/1276)
   over 20 runs created 06:41-11:29Z Dec-9 (before policy 28093
   existed at 15:38Z), closed by the owner as detector replay with
   the "ignore runs older than the policy's activation" ruling, was
   pre-policy history counted as current failure, exactly the class
   the cutoff removes. `workflow-failure-issue.yml` watches
   `Startup Failure Patrol` so the patrol's own ordinary failures alert, and SLO 12
   records the patrol as its detection mechanism. The patrol that *runs and fails*
   is therefore covered; the patrol that *stops running entirely* is the
   never-started class, covered by the workflow's `liveness` job, which runs the
   patrol script's `check-liveness` mode on the same cron
   ([below](#scheduled-workflow-liveness-never-started-class); issue #1169).
   **The escalation threshold, made explicit:** a burst day on which 100% of this
   repository's `pull_request_target` runs fail (the conveniences never run at all
   that day, as on 2026-12-04) crosses "materially delays PR processing" — on the
   next such day, file the detection-proposal issue rather than waiting for a
   multi-day streak. A shorter burst with any successful `pull_request_target` run
   does not cross it. The threshold was crossed on 2026-12-05, the second
   consecutive 100% day (54 of 54 runs through the 23:50:27Z event - see the
   [2026-12-05 recurrence section](#the-2026-12-05-recurrence-the-second-consecutive-100-day)
   above), which is why [issue #1110](https://github.com/kubestellar/console-marketplace/issues/1110)
   proposed the detector rather than waiting for a multi-day streak and why the
   patrol landed rather than staying a proposal; the day's
   count record is [issue #1125](https://github.com/kubestellar/console-marketplace/issues/1125),
   closed at 54/54 by [issue #1140](https://github.com/kubestellar/console-marketplace/issues/1140),
   which also records the third consecutive 100% day (2026-12-06). The fourth
   consecutive 100% day (2026-12-07, 57 of 57 runs through the 23:14:22Z
   event at the 23:50Z verification, the day's post-patrol-window runs
   carried on the re-filed tracker) is the
   first one the patrol itself detected: its first scheduled run filed
   [issue #1171](https://github.com/kubestellar/console-marketplace/issues/1171)
   with all 75 in-window runs (see the Dec-7 continuation section above), and
   the running record for what came after that first window is the re-filed
   tracker [issue #1238](https://github.com/kubestellar/console-marketplace/issues/1238)
   (itself the successor of #1192 after twenty-eight collateral closes on
   2026-12-08, the rotation recorded in the Dec-8 continuation).
   A fifth consecutive 100% day followed (2026-12-08, 64 of 64 runs through
   the 14:43:00Z event at the ~15:0xZ fifth-pass verification - see the
   Dec-8 continuation section); the classification did not change with the
   fifth day any more than it did with the second through fourth, and the
   response ladder above still governs.

### Closing the loop: the tracker's close condition

**The burst-tracking issue stays open until TWO conditions hold: the burst
clears (no in-class `pull_request_target` run in the patrol's lookback), AND
a patrol window reports a clean pass over its full lookback.** Until
2026-12-09 the second half had no detector: every post-list step of the
patrol workflow was gated on `run_count != '0'`, so on a clean window the
patrol went green and silent exactly when the tracker needed its all-clear
and would have waited forever for it. The "Comment clean window on open
tracker" step in
[`startup-failure-patrol.yml`](../.github/workflows/startup-failure-patrol.yml)
closes that gap (the port of console-kb's spec 8, from the #1238 folded
finding): on a clean window it selects the open tracker through the tested
`select-tracker` mode and posts the `clean-window-body` mode's all-clear
comment on it. The patrol does NOT close the tracker itself - ending an
incident stays a human act, so a maintainer closes the issue with that
comment as the evidence. If the burst recurs before a maintainer closes it,
the patrol comments the burst again within its next window and the close
condition resets.

**The close event is audited, not just trusted.** The tracker chain
(#1171 -> #1185 -> #1192 -> #1238) survived twenty-eight collateral closes
on 2026-12-08 alone - a relay-rewritten `Fixes` keyword, sweep closes over
stale PR claim metadata, and the keywordless connection a Development-side
link attached hive-side at PR-open - none of which carried a clean-window
all-clear, because the burst was verifiably live at every close. The
"Comment clean window on open tracker" all-clear heading is therefore the
only evidence the close contract accepts **from a bot close**, and the
"Audit closed burst trackers" step (the port of console-kb's spec 9, landed
there as #4107 script + #4120 wiring) re-derives the contract post-hoc on
every patrol run: a closed burst-tracking issue whose comment timeline
carries no clean-window all-clear is reported as a violation. Historical
violations are recorded facts, not gate regressions (they exit 0; only a
failed query or a possibly-truncated read exits 1), so the audit observes
the war without blocking the patrol. A tracker whose comment page comes back
exactly full (100 comments) is refused rather than judged - the all-clear
can sit past page 1, so the timeline must be walked by hand before that
close is judged (console-kb #4118's finding, landed there as #4119 and
carried by this port).

**A human close is its own evidence class (the #1262 fix).** The burst can
end with the tracker ALREADY closed by a human: on 2026-12-09 the owner
fixed the burst's root cause at 15:38Z (repository Actions policy 28093
re-allowing `pull_request_target`), verified the fix with run 48338932490,
and closed tracker #1238 at 15:40:07Z - roughly 16 hours before the next
08:13 UTC patrol slot, which is the earliest moment a clean window could
have reported. Such a close has no all-clear comment to find, and never
can: the all-clear the workflow renders after a clean window goes to the
tracker `select-tracker` finds, and that mode searches OPEN issues only, so
a closed tracker can never receive the comment the old audit demanded as
its only acceptable evidence. The result was a permanently false
VIOLATION on the repo's first legitimate root-cause-fix close, plus a
second on #1192's owner close (the duplicate-rotation close that pointed
the record at #1238). The audit therefore classifies by closer
(`closed_by.type` in the listing projection): a `User` close is its own
evidence - the patrol deliberately never closes the tracker itself
("ending an incident stays a human act"), so a human close carries exactly
the authority the all-clear exists to certify - while `Bot` closes keep
the all-clear requirement unchanged (every collateral close in the
#1171/#1185/#1192 chain was a bot close, and that is the class the audit
exists to catch), and an `unknown` closer keeps it too (an evidence class
never widens by absence). The by-hand
form is always available between patrol runs:

```bash
REPOSITORY=kubestellar/console-marketplace GH=gh \
  scripts/startup_failure_patrol.sh audit-tracker-closes
```

**The patrol run leaves a record.** The "Write patrol outcome record" step
(`if: always()`) emits the `STARTUP_FAILURE_PATROL_SUMMARY: {...}` line and
the Summary-tab table on every exit path - clean window, burst, or dead
query - because the patrol is the only detector for its class and a
silently skipped or failing run would otherwise leave nothing grep-able
behind. `PATROL_STATUS` keys on the list step's outcome rather than its
count, so a failed query can never read as a clean window.

## Marketplace Contribute funnel: stale tracker links (help-wanted class)

A distinct detection class carried by the same patrol script (issue #1202): a
registry entry whose `status: "help-wanted"` carries an `issueUrl` pointing at
a closed issue. Every "Contribute" button the console's Marketplace UI renders
opens `item.issueUrl` directly (`MarketplaceCard.tsx:171`,
`MarketplaceRow.tsx:78`), so a stale link dead-ends the contributor funnel at
a months-old completed tracker. The class has been hand-fixed twice (#1121:
30 entries at issues closed April-June 2026; #1194: the remaining four
repointed at fresh trackers #1195-#1198), and the `check-issue-urls` mode is
the guard holding those fixes.

**Status:** both halves have landed. The script half (mode + 21-assertion
regression section in `scripts/test_startup_failure_patrol.sh`) landed with
PR #1209 under #1202, whose closing keyword left the wiring unlanded until
[#1287](https://github.com/kubestellar/console-marketplace/issues/1287)
re-filed it; the `funnel` job now runs in `startup-failure-patrol.yml`
riding the patrol's daily 08:13 UTC cron (check, dedup via `select-tracker`,
comment/open steps, and the outcome record). The manual check below remains
the fallback between nightly runs, not the only detector - the funnel-wiring
drift pins (`tests/funnel-guard-wiring-drift.test.mjs`) hold this paragraph
to the wired state in both directions, so the job cannot silently disappear
without this paragraph flipping back.

**Current state: all five help-wanted entries report stale by owner ruling
(2026-12-08), not by regression.** The #1194 fix's replacement trackers
#1195-#1198 were closed by the owner on 2026-12-08 (19:16-19:19Z) with the
ruling "Intentional CNCF community card stub, not a defect. Closing to keep
the queue honest; the stub remains in registry.json." PR #1253 (merged
2026-12-09 07:21Z) then applied the #1108 option-A placeholder pattern to a
fifth entry, `kubeflow-monitoring`, whose `issueUrl` also points at the
closed #1195. The manual check below therefore prints one stale-tracker line
per help-wanted entry on every run - `kubeflow-monitoring` and `cncf-kubeflow`
at #1195, `cncf-metal3` at #1196, `cncf-notary` at #1197,
`cncf-operator-framework` at #1198 - and that output is the accepted state
under the ruling, not a re-opening of the #1121/#1194 gap. The recorded open
remainder is a data/code decision the ruling did not address: whether an
entry ruled an intentional stub should keep rendering a Contribute button to
a closed tracker. The entries cannot simply drop `status: "help-wanted"`
while the placeholder-pairing invariant
(`tests/test_placeholder_registry_status_pairing_invariants.py`, the #1108
ruling's shape) requires that status for any preset carrying
`_placeholder: true` - resolving the remainder means either new open
trackers, a funnel shape for ruled stubs, or a deliberate invariant change.

**Scope note:** the 33 `status: "available"` entries that still carry closed
`issueUrls` are deliberately out of scope - that is #1121's documented
history decision (the links record where each card's implementation was
tracked), and the mode's status filter encodes the ruling: only help-wanted
entries promise live work.

### Detecting it manually

The `funnel` job runs this check nightly (the same mode, the same output);
this block is the between-runs fallback and the triage path for the job's
filed tracker.

```bash
REPOSITORY=kubestellar/console-marketplace   GH=gh scripts/startup_failure_patrol.sh check-issue-urls
```

Stale entries print one line each (`- registry entry `id` points at <url>,
which is **closed** - the Contribute button for this entry dead-ends at a
closed tracker`), under a header naming the repository and detection
timestamp; a clean window prints nothing. As of 2026-12-09 the expected
output on `main` is the five owner-ruled lines named in the Current state
note above (see that note before treating them as a regression). The mode
exits 0 in both cases - closed trackers are the output, not a failure - and
exits 1 only when the registry cannot be parsed, an `issueUrl` is off the
pinned shape, or the API query itself fails, so a dead check never reports a
false all-clear.

### The funnel job's outcome record

The funnel job is the only scheduled detector for the closed-tracker
class, so its runs must leave a grep-able record on every exit path - the
same contract the patrol job's `STARTUP_FAILURE_PATROL_SUMMARY` and the
liveness job's `SCHEDULED_LIVENESS_SUMMARY` records hold for their
classes. `scripts/startup_failure_patrol.sh funnel-summary` (issue
#1287's script half, the `liveness-summary` shape) emits the record,
keyed on `FUNNEL_STATUS` (`pass`/`stale`/`query_error`) rather than the
stale count alone, because the count cannot distinguish a clean window
from a dead query:

```text
FUNNEL_SUMMARY: {"level":"info","status":"stale","stale_count":"5","action":"issue","repository":"kubestellar/console-marketplace"}
```

| Key | Meaning |
|---|---|
| `level` | `info` on pass/stale, `error` on query_error |
| `status` | `pass` (clean window), `stale` (one or more help-wanted entries point at closed trackers - the detected state, not a job failure), `query_error` (the check step's query failed) |
| `stale_count` | the check step's `stale_count` output, or the literal `unknown` after a failed query so the record can never be read as a clean zero |
| `action` | what the workflow did (`none`/`issue`/`comment`); `unknown` when unset |

The mode exits 0 on pass and stale, 1 on query_error and any unexpected
value (the record is emitted first, so the failure stays grep-able), and
appends the bounded Summary-tab table through the shared
`write_step_summary` rule when `GITHUB_STEP_SUMMARY` is set. The `funnel`
job in `startup-failure-patrol.yml` (issue #1287's workflow half, landed)
invokes the mode on its "Write funnel outcome record" step, `if:
always()`, so every funnel run ends on the `FUNNEL_SUMMARY:` line above;
the drift pins below hold the subsection to the wired state in both
directions, so the job cannot silently disappear without this subsection
flipping back to the unwired caveat.

**Workflow half (landed).** The "Write funnel outcome record" step in the
`funnel` job (issue #1287's spec; the step below is the landed reference,
copied from the workflow):

```yaml
      - name: Write funnel outcome record
        # The outcome record (the liveness job's #1281 shape): the funnel job
        # is the only scheduled detector for its class, so its run must leave
        # a grep-able record on every exit path.
        if: always()
        env:
          REPOSITORY: ${{ github.repository }}
          FUNNEL_STATUS: ${{ steps.funnel.outcome == 'success' && (steps.funnel.outputs.stale == 'true' && 'stale' || 'pass') || 'query_error' }}
          STALE_COUNT: ${{ steps.funnel.outputs.stale_count || 'unknown' }}
          FUNNEL_ACTION: ${{ env.FUNNEL_ACTION || 'unknown' }}
        run: scripts/startup_failure_patrol.sh funnel-summary
```

The `env.FUNNEL_ACTION` shape follows the patrol job's `PATROL_ACTION`
pattern: the comment step sets `FUNNEL_ACTION=comment`, the open step
`FUNNEL_ACTION=issue`, and the quiet path leaves it unset so the record
defaults to `unknown`.

## Scheduled workflow liveness (never-started class)

Every alerting layer this repository has is event-driven:
`workflow-failure-issue.yml` and `workflow-failure-watcher.yml` fire on
`workflow_run` `completed` events, and the patrol fires on its own cron. A
scheduled workflow that **stops running entirely** - GitHub's 60-day
repository-inactivity auto-disable, a `schedule:` block dropped in a refactor
(the file stays valid, so actionlint and every drift test pass), or a manual
disable in the Actions UI - produces no event at all, so none of those layers
can see it. This is the never-started class, whose tracker
[issue #1169](https://github.com/kubestellar/console-marketplace/issues/1169)
closed when both halves landed (2026-12-07);
the sibling repositories filed the same class for their canaries
(kubestellar/kubestellar-mcp#1432, kubestellar/homebrew-tap#837).

**Status:** both halves have landed. `scripts/startup_failure_patrol.sh
check-liveness` compares each of the eight scheduled workflows' newest-run age
against its cron period plus grace (24h + 36h for the dailies, 168h + 36h for
the weeklies, the constants the landed kubestellar-mcp staleness leg uses), so
a single missed or delayed run does not page while a stopped workflow pages
within two periods at most. The workflow wiring - the `liveness` job in
`startup-failure-patrol.yml`, riding the patrol's daily 08:13 UTC cron and
filing/commenting the `workflow-failure`-labeled liveness issue from that
output - landed 2026-12-07 (issue #1169's workflow half). The manual check
below remains the final fallback: the patrol's own watch-table row is the belt
to the liveness job's braces, and if the workflow stops running entirely BOTH
go silent together, which only the manual invocation can see.

**First scheduled run (2026-12-08, the tracker's close condition):** the
liveness job's first cron slot ran green and completed the class's landing.
Run [48018976257](https://github.com/kubestellar/console-marketplace/actions/runs/48018976257)
(the patrol workflow's Dec-8 08:22:35Z schedule run, head `09d7e2e6`) ran both
jobs: `patrol` succeeded 08:22:37-08:22:45Z and `liveness` succeeded
08:22:37-08:22:44Z, its "Check scheduled workflows are within cadence" step
printing `all scheduled workflows within cadence` and setting
`late_count=0`/`late=false` - the empty-window clean-run contract the issue's
spec set for the first firing, verified in the job log (job 147314993361).
Because the window was clean, no liveness issue was filed or commented: the
`late == 'true'` guards on the dedup/comment/open steps correctly skipped all
three, which is the intended quiet path for this class (the burst leg's
comment-on-existing path is the one that stays chatty during an outage). The
tracker's close condition - "the liveness leg is live on `main` and its first
scheduled run has completed green" - is therefore met as of 2026-12-08T08:22Z;
the manual fallback below remains the final backstop for the window where the
workflow itself stops running entirely.

### The liveness job's outcome record

The liveness job is the only detector for this class, so its run must leave a
grep-able record on every exit path. Until issue
[#1281](https://github.com/kubestellar/console-marketplace/issues/1281)'s
record step landed, the Dec-10 2026-08:28 UTC run
([48504908823](https://github.com/kubestellar/console-marketplace/actions/runs/48504908823),
job log verified) ended its "Check scheduled workflows are within cadence"
step on the single prose line `all scheduled workflows within cadence` - zero
`*_SUMMARY:` matches in the whole job log, no Summary-tab table - while the
patrol job in the same workflow file carried two records
(`STARTUP_FAILURE_PATROL_SUMMARY`, `BURST_TRACKER_CLOSE_AUDIT_SUMMARY`) and
every other detector workflow in this repo carried one (the SLO
7/8/9/15/16/17 class). The record step has since landed; every liveness run
now ends on the `SCHEDULED_LIVENESS_SUMMARY:` line below.

**Script half:** `scripts/startup_failure_patrol.sh liveness-summary`
(issue #1281's script half) emits the record the job calls:

```text
SCHEDULED_LIVENESS_SUMMARY: {"level":"info","status":"pass","late_count":"0","action":"none","repository":"kubestellar/console-marketplace"}
```

| Key | Meaning |
|---|---|
| `level` | `info` on pass/late, `error` on query_error |
| `status` | `pass` (clean window), `late` (one or more late workflows - the detected state, not a job failure), `query_error` (the check step's query failed) |
| `late_count` | the check step's `late_count` output, or the literal `unknown` after a failed query so the record can never be read as a clean zero |
| `action` | what the workflow did (`none`/`issue`/`comment`); `unknown` when unset |

Fixed keys only, the same bounding contract every other `*_SUMMARY` record in
this repo documents. The mode exits 0 on pass and late, 1 on query_error and
any unexpected value (the record is emitted first, so the failure stays
grep-able), and appends the bounded Summary-tab table through the shared
`write_step_summary` rule when `GITHUB_STEP_SUMMARY` is set.

**Workflow half (landed).** The "Write liveness outcome record" step in the
`liveness` job, placed after the open-issue step, `if: always()`, following
the patrol job's own outcome-record step's shape (issue #1281's spec; the step
below is the landed reference, copied from the workflow):

```yaml
      - name: Write liveness outcome record
        # The structured outcome record for the liveness job (issue
        # #1281; the patrol job's own outcome-record step is the
        # shape): the liveness job is the only detector for the
        # never-started class, so its run must leave a grep-able
        # record on every exit path. LIVENESS_STATUS keys on the check
        # step's *outcome*, not its late_count: the count cannot
        # distinguish a clean window from a dead query, and keying on
        # the count is exactly how a failed query reads as clean.
        if: always()
        env:
          REPOSITORY: ${{ github.repository }}
          LIVENESS_STATUS: ${{ steps.liveness.outcome == 'success' && (steps.liveness.outputs.late == 'true' && 'late' || 'pass') || 'query_error' }}
          LATE_COUNT: ${{ steps.liveness.outputs.late_count || 'unknown' }}
          LIVENESS_ACTION: ${{ env.LIVENESS_ACTION || 'unknown' }}
        run: scripts/startup_failure_patrol.sh liveness-summary
```

The `env.LIVENESS_ACTION` shape follows the patrol job's `PATROL_ACTION`
pattern: the comment step sets `LIVENESS_ACTION=comment`, the open step
`LIVENESS_ACTION=issue`, and the quiet path `LIVENESS_ACTION=none`; the record
defaults to `unknown`.

### Detecting it manually

```bash
REPOSITORY=kubestellar/console-marketplace \
  GH=gh scripts/startup_failure_patrol.sh check-liveness
```

Late workflows print one line each (`- `Workflow Name` (`file.yml`): newest
run <ts> is <N>h old (limit ...)`); a clean window prints nothing. The mode
exits 0 in both cases - late workflows are the output, not a failure - and
exits 1 only when the API query itself fails, so a dead check never reports a
false all-clear. To eyeball the raw data the mode reads:

```bash
for f in stale marketplace-auto-qa console-registry-drift \
         console-render-smoke startup-failure-patrol fuzz codeql scorecard; do
  gh api "repos/kubestellar/console-marketplace/actions/workflows/$f.yml/runs?per_page=1" \
    --jq '(.workflow_runs[0].created_at // "never ran")' | sed "s/^/$f: /"
done
```

### Triage

1. Check the workflow's Actions tab first: a manually disabled workflow shows
   a "This scheduled workflow is disabled because..." banner with a re-enable
   button (the 60-day inactivity case names the pusher).
2. If the file still exists and the `schedule:` block is gone or mistyped,
   that is a refactor regression: restore the block from the last commit that
   touched the file.
3. A workflow that is late in **every** `kubestellar/*` repository at once is
   a GitHub-side scheduled-runs incident, not repo-local: corroborate before
   changing anything, same as the burst class.

### Recovery

Re-enable the workflow (Actions tab button or `gh workflow enable`), then
trigger one run via `workflow_dispatch` to confirm it starts, then verify the
next scheduled slot actually fires - the liveness signal only clears once a
run lands inside the period-plus-grace window.

## Keeping the three lists honest: the drift gate (issue #1200)

Everything above this section rests on three hand-maintained lists that must
agree with the workflow tree: the monitor's `workflows:` watch list in
`workflow-failure-issue.yml`, the `WATCHED_SCHED` table in
`scripts/startup_failure_patrol.sh`, and this runbook's own enumeration (the
[Detecting a Failure Today](#detecting-a-failure-today) table plus the
dedicated sections). Seven landed instances of a workflow arriving without
its failure-signal wiring ([#573](https://github.com/kubestellar/console-marketplace/issues/573)/[#545](https://github.com/kubestellar/console-marketplace/issues/545),
[#598](https://github.com/kubestellar/console-marketplace/issues/598),
[#849](https://github.com/kubestellar/console-marketplace/issues/849),
[#890](https://github.com/kubestellar/console-marketplace/issues/890),
[#1086](https://github.com/kubestellar/console-marketplace/issues/1086),
[#1116](https://github.com/kubestellar/console-marketplace/issues/1116),
[#1169](https://github.com/kubestellar/console-marketplace/issues/1169))
were each found only after a red or silent window, because nothing bound the
lists to the tree or to each other.

The gate that closes the class is
[`tests/scheduled-workflow-failure-signal-drift.test.mjs`](../tests/scheduled-workflow-failure-signal-drift.test.mjs)
(landed in [PR #1252](https://github.com/kubestellar/console-marketplace/pull/1252),
2026-12-09, per the owner ruling on
[#1200](https://github.com/kubestellar/console-marketplace/issues/1200)):
it derives the scheduled set from `.github/workflows/*.yml` and checks all
three lists in both directions, so the eighth unwired landing fails its own
PR. It runs in the existing `node --test 'tests/**/*.test.mjs'` step of
Python Unit Tests, so a PR that adds a `schedule:` block with no list edits
sees the failures on its own checks.

**Current state: warning-only (the grace period).** The owner ruled "do it,
as a warning-only gate first (one release), then enforce", so the suite's
`WARNING_ONLY` constant is `true`: a derived mismatch prints a `::warning::`
workflow annotation and the suite stays green. The annotations are visible
on the PR's test run (and in its check logs) the moment any list drifts, so
treat every `scheduled-workflow drift gate (warning-only per #1200)`
warning as a real finding to fix in the same PR, not a note to ignore.

**Enforcement (the flip, not yet done):** after one green release window on
`main`, flip `const WARNING_ONLY = true;` to `false` in the test file - that
one line turns every case into a hard failure with no test-body edits. The
last test in the suite pins the switch's presence and boolean form so the
ratchet cannot be silently disarmed. Until that flip lands, this issue stays
open to track it; the flip itself is tracked on
[#1200](https://github.com/kubestellar/console-marketplace/issues/1200),
where the grace period and the one-release condition were ruled.

## Recording the Incident

Use the [Incident Report issue template](../.github/ISSUE_TEMPLATE/incident-report.md)
(applies `lifecycle/frozen`) to capture the timeline, impact, root cause, and follow-up
actions for any confirmed crash or missed detection window. The template's front matter
also names an `incident` label, but that label does not exist in this repository, so
GitHub silently drops it when the issue is created; add it by hand if a maintainer has
since created it (see #691).

**When to file:** don't wait for a human/agent to notice on their own. File an Incident
Report as soon as a failure in this runbook's scope (`fuzz.yml`, `codeql.yml`,
`scorecard.yml`, or `stale.yml`) has **persisted past that workflow's next scheduled
run without recovering** — i.e., two or more consecutive scheduled failures, not just
one. A single red run can be a transient infra flake; a second consecutive failure of
the same scheduled workflow is a confirmed missed-detection-window incident under this
runbook's own scope and should get a filed Incident Report, updated as the incident
continues (see [issue #712](https://github.com/kubestellar/console-marketplace/issues/712)
for the first incident recorded under this guidance — the `scorecard.yml` outage
described in [Current Status](#current-status) above went 13.5+ days and 70
consecutive failed runs before an Incident Report was filed for it, which is the gap
this threshold is meant to close).

**When a postmortem is also required:** file a postmortem (using
[`postmortem-template.md`](./postmortem-template.md), saved to
`runbooks/postmortems/YYYY-MM-DD-<short-title>.md` and linked from the closing
comment of the Incident Report) once a pipeline/scheduled-scan incident under this
runbook's scope has been open for **more than 7 days, or has produced 3 or more
consecutive weekly-schedule failures** (for `fuzz.yml`/`codeql.yml`/`scorecard.yml`)
**or a comparable multi-day streak of daily failures** (for `stale.yml`) — whichever
threshold the incident crosses first. This mirrors the existing content-incident
threshold in [`registry-incident-response.md#postmortem-template`](./registry-incident-response.md#postmortem-template)
("user-visible for more than a few hours"), scaled to this runbook's weekly/daily
cadence instead of hours, so a long-running silent-alert-gap incident like the one in
[#712](https://github.com/kubestellar/console-marketplace/issues/712) (14+ days, 79+
consecutive failed runs as of this writing) gets the same postmortem treatment a
content incident of comparable duration would receive, rather than being tracked only
in an ever-growing Incident Report issue with no closing analysis.
>
> [#712](https://github.com/kubestellar/console-marketplace/issues/712)'s outage
> (2026-08-31 to 2026-09-17, ~17 days, 81+ consecutive failed runs) cleared this
> threshold well before it was closed as resolved, but no postmortem was filed at
> closing time. That gap is now closed:
> [`postmortems/2026-09-17-scorecard-gcr-billing-gate-outage.md`](./postmortems/2026-09-17-scorecard-gcr-billing-gate-outage.md).
