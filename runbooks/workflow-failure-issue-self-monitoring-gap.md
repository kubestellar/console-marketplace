# Workflow-Failure-Monitor Self-Monitoring Gap Runbook

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/workflow-failure-issue.yml`

---

## Scope Note

This runbook covers a gap in the alerting mechanism itself, not in any of the
workflows it watches. See [`scheduled-scan-alert-gap.md`](./scheduled-scan-alert-gap/README.md)
and [`main-push-ci-failure-gap.md`](./main-push-ci-failure-gap.md) for the
original gaps `workflow-failure-issue.yml` was built to close.

## Current Status
**Gap closed: the mutual-watch watcher has landed.** The two-part fix from [#941](https://github.com/kubestellar/console-marketplace/issues/941)
was applied by [#970](https://github.com/kubestellar/console-marketplace/pull/970)
(merged 2026-10-13) and then **reverted** by [#981](https://github.com/kubestellar/console-marketplace/pull/981)
(merged 2026-10-16): GitHub rejects a `workflow_run` workflow that lists its
own name, so the self-reference made the file invalid and every push (including
to `main`) created a `startup_failure` run with zero jobs. The revert removed
the watch-list entry and the `if:` branch, and left a `NOTE` comment in the
workflow forbidding the self-reference.

The two-part diff in #941 must **not** be re-applied as written: the
`workflow_run` self-reference it depends on is not possible on GitHub Actions.
The decided replacement is **landed**: the maintainer chose Option B on
[#1073](https://github.com/kubestellar/console-marketplace/issues/1073)
(2026-12-04) - a second watcher workflow
([`workflow-failure-watcher.yml`](../.github/workflows/workflow-failure-watcher.yml))
that watches `Open Issue on Workflow Failure` by name and files a deduplicated
`workflow/monitor-down`-labeled issue (`lifecycle/frozen`, so `stale.yml`
cannot close it), with the monitor's own watch list naming the watcher back,
so the pair mutually monitor each other and no third layer is needed (mutual
watch between two distinct files is valid; only same-file self-reference is
rejected). It landed per [issue #1095](https://github.com/kubestellar/console-marketplace/issues/1095),
the live tracker that carried the exact workflow replacement text.

**Observed firing once, on a false red.** The watcher's first live firing
was the 2026-12-19 monitor-summary wiring loop (issue
[#1465](https://github.com/kubestellar/console-marketplace/issues/1465),
postmortem
[2026-12-19-monitor-summary-wiring-loop.md](./postmortems/2026-12-19-monitor-summary-wiring-loop.md)):
the monitor's summary-step defect concluded every correctly-gated-out run
`failure`, the watcher fired on that false red 21 times between 02:12:12Z
and 05:23:51Z (first run
[50430098758](https://github.com/kubestellar/console-marketplace/actions/runs/50430098758),
last
[50448596283](https://github.com/kubestellar/console-marketplace/actions/runs/50448596283)),
filed tracker
[#1462](https://github.com/kubestellar/console-marketplace/issues/1462)
("Workflow monitor down: Open Issue on Workflow Failure", created
02:12:23Z), appended 20 `Still down` comments through 05:24:00Z, and #1462
closed via the monitor's own close-on-recovery arm at 07:19:24Z on the
first green post-repair run. The firing was the watcher working exactly as
designed - it filed one deduplicated tracker, commented while the monitor
stayed red, and handed off to the recovery close - the red it reported was
false, not the detection (the postmortem's own "what went well" record).
A firing on a **real** monitor failure is still unobserved; that firing
remains the verification the alert arm has not yet had, and the
manual-detection section below stays the fallback for it.

The watcher's gate also lists `startup_failure`, but that arm is inert for
the never-started class: GitHub does not start a `workflow_run`-triggered run
for a source run that concluded `startup_failure`
(kubestellar/console-kb#3980). The working detector for that class is the
scheduled Actions-API patrol
([`startup-failure-patrol.yml`](../.github/workflows/startup-failure-patrol.yml),
SLO 12).


## Detecting a Failure Manually (fallback while the watcher is absent or itself down)

1. Go to the [Actions tab](https://github.com/kubestellar/console-marketplace/actions/workflows/workflow-failure-issue.yml)
   and filter to the `Open Issue on Workflow Failure` workflow.
2. Look for any run with a red ✗ conclusion.
3. If found, check whether the underlying monitored-workflow failure it should
   have reported on already has an open `workflow-failure`-labeled issue; if
   not, file one manually following the same template `workflow-failure-issue.yml`
   uses (see the "Open new issue" step in the workflow source for the format).

Also check for `startup_failure` runs named by the workflow file path, not just
red ✗ runs: that was the signature of the #970 regression, and it is how this
workflow would fail if a future edit reintroduced an invalid `workflow_run`
self-reference.

## Recovery

This runbook's "Current Status" should be updated whenever the gap's state
changes on `main`: cite the merging PR and, if the mechanism fired, the run
number. Do not mark it RESOLVED by re-applying #941's diff; a valid closure
needs a mechanism that does not rely on a `workflow_run` self-reference
(the decided mechanism, mutual watch, landed per
[issue #1095](https://github.com/kubestellar/console-marketplace/issues/1095)).

If the watcher itself needs changes: it is a distinct file
(`workflow-failure-watcher.yml`), so unlike the #941 diff it can be edited
directly - but it must never gain its own name in its `workflow_run` trigger,
the same self-reference limit that reverted #970. The monitor
(`workflow-failure-issue.yml`) watches the watcher back by name
(`Workflow Failure Watcher`); removing that entry reopens this gap.
