# Workflow-Failure-Monitor Self-Monitoring Gap Runbook

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/workflow-failure-issue.yml`

---

## Scope Note

This runbook covers a gap in the alerting mechanism itself, not in any of the
workflows it watches. See [`scheduled-scan-alert-gap.md`](./scheduled-scan-alert-gap.md)
and [`main-push-ci-failure-gap.md`](./main-push-ci-failure-gap.md) for the
original gaps `workflow-failure-issue.yml` was built to close.

## Current Status

**Gap open.** The two-part fix from [#941](https://github.com/kubestellar/console-marketplace/issues/941)
was applied by [#970](https://github.com/kubestellar/console-marketplace/pull/970)
(merged 2026-10-13) and then **reverted** by [#981](https://github.com/kubestellar/console-marketplace/pull/981)
(merged 2026-10-16): GitHub rejects a `workflow_run` workflow that lists its
own name, so the self-reference made the file invalid and every push (including
to `main`) created a `startup_failure` run with zero jobs. The revert removed
the watch-list entry and the `if:` branch, and left a `NOTE` comment in the
workflow forbidding the self-reference.

The two-part diff in #941 must **not** be re-applied as written: the
`workflow_run` self-reference it depends on is not possible on GitHub Actions.
SLO 11 needs a different mechanism (for example a second, separate watcher
workflow, or a scheduled self-check step); that decision is tracked in
[the runbook-currency issue](https://github.com/kubestellar/console-marketplace/issues/1073).

## Detecting a Failure Manually (the only mechanism while the gap is open)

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
(see the decision tracked in
[the runbook-currency issue](https://github.com/kubestellar/console-marketplace/issues/1073)).
