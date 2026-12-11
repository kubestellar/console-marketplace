# Postmortem: `pull_request_target` `startup_failure` Burst — Org-Wide Actions Event-Policy Gate

**Date of incident:** 2026-12-04 to 2026-12-09
**Date of postmortem:** 2026-12-10
**Authors:** operations
**Severity:** P3

---

## Summary

Every `pull_request_target`-triggered workflow in this repository (Copilot PR
Automation, Greetings, AI Fix with Copilot) concluded `startup_failure` — zero
jobs, 404 run logs — on every run for just over five days, from
2026-12-04T04:12:39Z through 2026-12-09T11:29:16Z (362 in-class runs over six
consecutive calendar days at a 100% failure rate). The root cause was GitHub's
default Actions event policy blocking `pull_request_target` on public
repositories (enforced 2026-12-02 org-wide), not any change in this repository:
the affected workflow files were byte-identical to their last-known-good state,
and the same burst hit every sibling `kubestellar/*` repository in the same
window. No Marketplace content or user-facing functionality was affected — the
impact was the loss of all privileged-trigger PR automation (greetings, Copilot
automation, AI-fix runs) for the duration. The burst ended
2026-12-09T15:38Z when the owner applied repository Actions policy 28093
("Allow pull_request_target for PR automation workflows", a narrowly scoped
`workflow_path` include list), verified by a started-and-skipped run rather
than any repo-side change.

---

## Impact

- **Duration:** ~5.6 days from the last pre-window success
  ([run 46590673793](https://github.com/kubestellar/console-marketplace/actions/runs/46590673793),
  2026-12-01T06:28:15Z `Greetings`) to the owner's policy fix
  (2026-12-09T15:38Z); 127.3 hours from the first in-class failure to the
  last. Per-day in-class totals (counted by unique run id over same-day
  `created=` ranges): Dec 4: 49, Dec 5: 54, Dec 6: 63, Dec 7: 60, Dec 8: 97,
  Dec 9: 39 — 362 runs, zero successes in class.
- **Affected content:** None — no `registry.json`/`dashboards/`/`presets/`/
  `card-presets/`/`themes/` content was affected.
- **Detection pipeline affected:** all three `pull_request_target` workflows
  (Copilot PR Automation 159 runs, Greetings 103, AI Fix with Copilot 100 over
  the window).
- **Users affected:** No content-delivery users. Indirect: every PR opened
  Dec-4 through Dec-9 pre-fix lost the privileged-trigger conveniences (no
  greeting comments, no Copilot automation, no AI-fix runs); PR authors were
  unaffected in merge/CI terms because the pull_request-triggered checks ran
  on their own event.
- **Functionality lost:** No content-delivery functionality lost. Silent loss
  of the repository's PR-automation surface for the full outage.

---

## Root Cause

GitHub's default Actions event policy for public repositories began blocking
`pull_request_target` as an event (enforced 2026-12-02), so every
`pull_request_target` run was rejected before any job started — the run
concludes `startup_failure` with zero jobs and no check run, which is why no
`workflow_run`-triggered failure alert could ever observe the class (a
`workflow_run`-triggered run never starts for a `startup_failure` source,
proven in kubestellar/console-kb#3980). Not a local defect: the three workflow
files were byte-identical between the last known-good run and the failing
heads (last commit touching any of them `f56573d`, 2026-10-10), the
`kubestellar/infra` reusable workflows at pin `220beeeb` still resolved and
carried their `workflow_call:` triggers, and sibling repositories with no
reusable workflow at all failed identically in the same window (docs from
02:54:36Z, console from 03:09Z, kubestellar-mcp at 03:33:29Z, console-kb at
04:03:30Z, all Dec 4). The remedy is repository-side policy, not workflow
changes: Actions policy 28093 ("Allow pull_request_target for PR automation
workflows") with an include list of exactly the `pull_request_target` workflow
files and their other allowed events, applied by the owner 2026-12-09T15:38Z.
Rollback, if ever needed:
`gh api -X DELETE repos/kubestellar/console-marketplace/actions/policies/28093`.

---

## Detection

Manual audit only for the first ~3 days: the burst was detected at
2026-12-04T11:58:27Z (~7.8 hours after the first in-class failure, same-day —
SLO 12's target, met by manual means) when
[#1087](https://github.com/kubestellar/console-marketplace/issues/1087) was
filed. The existing `workflow_run`-triggered alert
(`workflow-failure-issue.yml`) is structurally blind to this class: a
`startup_failure` run never starts a downstream `workflow_run`-triggered run,
so no `workflow_run`-based monitor can be extended to cover it. The only
viable detector is a scheduled Actions-API patrol; that patrol
(`startup-failure-patrol.yml`, SLO 12) was proposed while the burst ran, landed
2026-12-06T21:23:14Z (PR #1111, merge `0e354203`), and first fired
2026-12-07T08:25:40Z
([run 47780244436](https://github.com/kubestellar/console-marketplace/actions/runs/47780244436)),
auto-filing the first patrol issue
([#1171](https://github.com/kubestellar/console-marketplace/issues/1171)) with
75 in-window runs. Time from detector landing to first detection: one cron
slot (~11 hours). Time from burst start to a working automated detector:
~3.2 days — the gap this patrol now permanently closes for the class.

---

## Response

1. 2026-12-04T11:58:27Z: [#1087](https://github.com/kubestellar/console-marketplace/issues/1087)
   filed (manual detection; runbook table and SLO 12 understated the window,
   corrected in #1125/#1140).
2. 2026-12-05/06: burst recurred at 100% each day; the runbook's explicit
   escalation threshold (2nd consecutive 100% day) crossed;
   [#1110](https://github.com/kubestellar/console-marketplace/issues/1110)
   proposed landing the Actions-API patrol the runbook already described.
3. 2026-12-06T21:23:14Z: patrol landed (PR #1111) with 43 shell tests and its
   own liveness leg; every subsequent day's window was tracked by the patrol
   (first firing #1171, successors #1185/#1192/#1238 after the
   collateral-close war of 2026-12-08 — 28 closes on the #1192 chain alone,
   each caught by the tracker-contract liveness arm reddening
   `push`-to-`main` `Python Unit Tests` runs, the class diagnosed as
   [#1225](https://github.com/kubestellar/console-marketplace/issues/1225)).
4. 2026-12-09T15:16:13Z: the owner's root-cause audit on the tracker
   (29 workflow files across the six managed repos, nothing wrong in the YAML,
   cross-org cohort) re-classified the condition as GitHub's default Actions
   event policy.
5. 2026-12-09T15:38Z: owner applied repository Actions policy 28093;
   verification run
   [48338932490](https://github.com/kubestellar/console-marketplace/actions/runs/48338932490)
   (Copilot PR Automation, 15:38:46Z) started and was `skipped` by its own job
   condition — a blocked event produces no run at all, so any started run
   proves the gate open. First full post-fix success:
   [run 48349358914](https://github.com/kubestellar/console-marketplace/actions/runs/48349358914)
   (Greetings, 16:27:57Z).
6. 2026-12-09T15:40:07Z: burst tracker
   [#1238](https://github.com/kubestellar/console-marketplace/issues/1238)
   closed by the owner — the chain's first legitimate close (fourteen closes
   of #1171, three of #1185, twenty-eight of #1192, all collateral).
7. 2026-12-10: this postmortem filed, closing the runbook's recorded open
   remainder ([#1272](https://github.com/kubestellar/console-marketplace/issues/1272)).

`scheduled-scan-alert-gap.md`'s response ladder (verify the signature,
corroborate siblings, no workflow churn on a sibling-correlated burst) was
followed: no workflow file was changed during the outage, and the fix was
policy-side. `registry-incident-response.md`'s content steps did not apply
(not a content incident).

---

## Timeline

| Time (UTC) | Event |
|------------|-------|
| 2026-12-01T06:28:15Z | Last successful `pull_request_target` run before the outage ([run 46590673793](https://github.com/kubestellar/console-marketplace/actions/runs/46590673793), Greetings) |
| 2026-12-04T04:12:39Z | First in-class `startup_failure` in this repository (sibling onsets: docs 02:54:36Z, console 03:09Z, kubestellar-mcp 03:33:29Z, console-kb 04:03:30Z) |
| 2026-12-04T11:58:27Z | [#1087](https://github.com/kubestellar/console-marketplace/issues/1087) filed (manual detection, ~7.8h) |
| 2026-12-05 | Second consecutive 100% day (54/54); escalation threshold crossed |
| 2026-12-06T21:23:14Z | Startup-failure patrol landed (PR #1111, merge `0e354203`) |
| 2026-12-07T08:25:40Z | Patrol's first scheduled run green ([run 47780244436](https://github.com/kubestellar/console-marketplace/actions/runs/47780244436)); auto-filed [#1171](https://github.com/kubestellar/console-marketplace/issues/1171) with 75 in-window runs |
| 2026-12-08 | Close/reopen war on the tracker chain (28 closes of #1192, each caught by the tracker-contract liveness arm; diagnosed as [#1225](https://github.com/kubestellar/console-marketplace/issues/1225)); day closed at 97/97 in-class runs |
| 2026-12-09T11:29:16Z | Last in-class failure ([run 48291853975](https://github.com/kubestellar/console-marketplace/actions/runs/48291853975)) |
| 2026-12-09T15:16:13Z | Owner's root-cause audit comment (platform event policy, not local) |
| 2026-12-09T15:38Z | Owner applies Actions policy 28093; verification run [48338932490](https://github.com/kubestellar/console-marketplace/actions/runs/48338932490) starts (15:38:46Z, `skipped`, not `startup_failure`) |
| 2026-12-09T15:40:07Z | Tracker [#1238](https://github.com/kubestellar/console-marketplace/issues/1238) closed by the owner — the chain's first legitimate close |
| 2026-12-09T16:27:57Z | First full post-fix success ([run 48349358914](https://github.com/kubestellar/console-marketplace/actions/runs/48349358914), Greetings) |
| 2026-12-10T08:28 | Patrol slot ran green ([run 48504908823](https://github.com/kubestellar/console-marketplace/actions/runs/48504908823)) and filed the predicted fresh tracker, [#1276](https://github.com/kubestellar/console-marketplace/issues/1276) (20 in-window runs, the day's last 20 in-class: Dec-9 06:41-11:29Z) |
| 2026-12-10T14:34:52Z | Owner closed the fresh tracker as detector replay (`not_planned`) before any clean window could report — the all-clear-plus-close endgame below was superseded ([runbook record](../scheduled-scan-alert-gap/incident-class.md#the-2026-12-10-fresh-filing-and-the-owners-replay-close-the-predicted-endgame-superseded)) |
| 2026-12-10 | This postmortem filed |

---

## What Went Well

- The manual signature check (zero jobs, 404 logs, all `pull_request_target`
  workflows at once, sibling-correlated) correctly routed the incident to
  platform-side, and the response ladder's "no workflow churn on a
  sibling-correlated burst" held: not one workflow file was changed during
  the outage, so nothing had to be reverted when the policy fix landed.
- The patrol went from proposal (#1110, Dec 6) to landed with 43 shell tests,
  a liveness leg, and a dedup contract (PR #1111, same day) while the burst
  was still live, and its first scheduled firing worked end to end.
- The tracker-contract liveness arm did its job during the close/reopen war:
  every collateral close of the burst tracker reddened a `push`-to-`main`
  `Python Unit Tests` run within minutes, so no close went unobserved.

---

## What Went Poorly

- The class was invisible to the existing alert surface by construction: a
  `workflow_run`-triggered monitor can never observe a `startup_failure`
  source run (kubestellar/console-kb#3980), so until the Actions-API patrol
  existed, the only detector was a human reading the Actions tab. The burst
  ran ~3.2 days before a working automated detector fired.
- The burst-tracker chain survived 45 collateral closes across its first three
  trackers before the legitimate close (14 of #1171, 3 of #1185, 28 of
  #1192), consuming multiple agent sessions in reopen/record cycles; the
  close-contract audit and closer-classification fixes (#1245, #1262) landed
  only during and after the war, not before it could do damage.
- The `startup_failure` conclusion produces zero jobs and no check run, so
  the failure never appears on a PR's checks UI — the PRs merged during the
  window showed no red mark anywhere a reviewer would look.

---

## Where We Got Lucky

- The outage hit only the PR-automation conveniences, not any content-
  delivery or PR-blocking path: the same org-wide event-policy gate applied
  to a `push`-triggered workflow class would have reddened every merge.
- The platform gate was narrow enough that a per-repository policy with an
  exact `workflow_path` include list could re-allow the event without
  reopening the `pull_request_target` security surface repo-wide.
- The burst's last in-class failure (11:29:16Z Dec 9) preceded the policy fix
  by four hours, so the fix boundary is unambiguous: every
  `pull_request_target` run since the fix has concluded `success` or
  `skipped`.

---

## Action Items

| Action | Type | Owner | Due | Issue |
|--------|------|-------|-----|-------|
| File this postmortem so the outage has a closing analysis, not just a runbook section (the runbook's recorded open remainder) | process | operations | 2026-12-10 | [#1272](https://github.com/kubestellar/console-marketplace/issues/1272) |
| Verify the 2026-12-10 08:13 UTC patrol slot files the expected fresh tracker for the recovered burst, and the 2026-12-11 slot posts the clean-window all-clear (the close contract's second half, exercised end to end for the first time) — **delivered 2026-12-10, with the second half superseded**: the filing arrived as predicted; the owner closed it as detector replay at 14:34:52Z before a clean window could report, and the record lives in the runbook's fresh-filing section | detect | operations | 2026-12-10 | [scheduled-scan-alert-gap.md](../scheduled-scan-alert-gap/incident-class.md#the-2026-12-10-fresh-filing-and-the-owners-replay-close-the-predicted-endgame-superseded) |
| Keep the Actions-API patrol's liveness leg green (a patrol that stops running re-opens the exact blindness this incident ran under) | detect | operations | — | [SLO 12](../SLO.md#slis-and-slos) |
