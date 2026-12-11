# Scheduled Scan Alert Gap Runbook — maintenance

> Split from the former single-file `runbooks/scheduled-scan-alert-gap.md` (issue #1286).
> Sections live where [the index](./README.md) maps them; this page carries the
> maintenance contract sections. Every heading anchor is preserved verbatim.

## Keeping the three lists honest: the drift gate (issue #1200)

Everything above this section rests on three hand-maintained lists that must
agree with the workflow tree: the monitor's `workflows:` watch list in
`workflow-failure-issue.yml`, the `WATCHED_SCHED` table in
`scripts/startup_failure_patrol.sh`, and this runbook's own enumeration (the
[Detecting a Failure Today](runbook.md#detecting-a-failure-today) table plus the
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
[`tests/scheduled-workflow-failure-signal-drift.test.mjs`](../../tests/scheduled-workflow-failure-signal-drift.test.mjs)
(landed in [PR #1252](https://github.com/kubestellar/console-marketplace/pull/1252),
2026-12-09, per the owner ruling on
[#1200](https://github.com/kubestellar/console-marketplace/issues/1200)):
it derives the scheduled set from `.github/workflows/*.yml` and checks all
three lists in both directions, so the eighth unwired landing fails its own
PR. It runs in the existing `node --test 'tests/**/*.test.mjs'` step of
Python Unit Tests, so a PR that adds a `schedule:` block with no list edits
sees the failures on its own checks.

**Current state: enforced (the grace period has closed).** The owner ruled
"do it, as a warning-only gate first (one release), then enforce"; the
grace-period window closed 2026-12-11 when the owner approved the flip on
[#1200](https://github.com/kubestellar/console-marketplace/issues/1200)
(`/hive approve` on the window-state record: 13 consecutive green Python
Unit Tests main runs carrying the suite since the #1252 landing, spanning
two days; the tree verified flip-clean with zero present mismatches; and
the tap sibling's identical flip already landed as
[kubestellar/homebrew-tap#946](https://github.com/kubestellar/homebrew-tap/pull/946)
under the same ruling). The suite's `WARNING_ONLY` constant is `false`: a
derived mismatch now fails the check that carries it, on the PR that causes
it. A `::warning::` annotation named `scheduled-workflow drift gate
(warning-only per #1200)` can no longer appear on a current run; if one
shows in an old log it is history, not a live signal.

The responder contract is unchanged by the flip: a mismatch was a finding
to fix in the same PR when it was a warning, and it still is now that it
is red - not a note to ignore.

**Enforcement (landed).** The flip was the ruled one line - `const
WARNING_ONLY = true;` to `false` in the test file - which turns every
derived case into a hard failure with no test-body edits. The last test in
the suite pins the switch's presence and boolean form so the ratchet cannot
be silently disarmed, in either direction.

## Recording the Incident

Use the [Incident Report issue template](../../.github/ISSUE_TEMPLATE/incident-report.md)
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
described in [Current Status](runbook.md#current-status) above went 13.5+ days and 70
consecutive failed runs before an Incident Report was filed for it, which is the gap
this threshold is meant to close).

**When a postmortem is also required:** file a postmortem (using
[`postmortem-template.md`](../postmortem-template.md), saved to
`runbooks/postmortems/YYYY-MM-DD-<short-title>.md` and linked from the closing
comment of the Incident Report) once a pipeline/scheduled-scan incident under this
runbook's scope has been open for **more than 7 days, or has produced 3 or more
consecutive weekly-schedule failures** (for `fuzz.yml`/`codeql.yml`/`scorecard.yml`)
**or a comparable multi-day streak of daily failures** (for `stale.yml`) — whichever
threshold the incident crosses first. This mirrors the existing content-incident
threshold in [`registry-incident-response.md#postmortem-template`](../registry-incident-response.md#postmortem-template)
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
> [`postmortems/2026-09-17-scorecard-gcr-billing-gate-outage.md`](../postmortems/2026-09-17-scorecard-gcr-billing-gate-outage.md).
