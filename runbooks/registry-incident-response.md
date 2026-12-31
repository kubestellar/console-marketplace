# Registry Incident Response & Rollback Runbook

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `registry.json`, `dashboards/`, `presets/`, `card-presets/`, `themes/`

---

## Table of Contents

1. [When to Use This Runbook](#when-to-use-this-runbook)
2. [Detecting a Broken Release](#detecting-a-broken-release)
3. [Immediate Triage](#immediate-triage)
4. [Rolling Back](#rolling-back)
5. [Verifying Recovery](#verifying-recovery)
6. [Communicating to Users](#communicating-to-users)
7. [Postmortem Template](#postmortem-template)

---

## When to Use This Runbook

> **Not seeing content findings, just no `[Auto-QA]` issues at all for several nights?**
> See [`auto-qa-pipeline-failure.md`](./auto-qa-pipeline-failure.md) instead — this
> runbook covers *content* incidents (a bad change reaching `main`), not the nightly
> scan pipeline itself failing to run.

`registry.json` (and the dashboard/preset/card-preset/theme files it points at) is fetched
directly by KubeStellar Console's Marketplace UI. There is no build step or deploy between a
merge to `main` and a user seeing the result. Use this runbook when any of the following is true:

- A `[Auto-QA]` issue is filed by the nightly `marketplace-auto-qa.yml` scan with label
  `auto-qa:registry`, `auto-qa:schema`, or `auto-qa:theme`, and the finding describes something
  a user would currently hit (broken `downloadUrl`, missing file, invalid JSON).
- A user reports the Marketplace tab in Console failing to load, an item failing to install, or
  an install producing a broken dashboard/card/theme.
- The `Validate JSON` or `Marketplace Quality Gate` PR checks would have failed but the change
  still reached `main` (e.g., merged before checks completed, or merged with failing checks —
  see note below).

> **Note:** As of [#560](https://github.com/kubestellar/console-marketplace/issues/560)
> (closed — the documented recommendation itself was fixed) and
> [#935](https://github.com/kubestellar/console-marketplace/issues/935) (closed — a
> repository administrator applied and verified the live setting),
> `required_status_checks` (`static-validation`, `card-quality-gate`, `validate`) is
> now merge-blocking in the live branch protection settings on `main`. A merge to
> `main` today implies those checks passed. See
> [`branch-protection-policy.md`](../.github/branch-protection-policy.md) for the
> reconciled policy (note: required PR reviews were deliberately left disabled so the
> hive bot can keep auto-merging its own PRs). Re-verify directly with
> `gh api repos/kubestellar/console-marketplace/branches/main/protection` if this is
> ever in doubt — this SLO's tracking issue has a history of being closed without the
> live setting being confirmed applied (#866, #932).

---

## Detecting a Broken Release

| Signal | Where to look |
|---|---|
| Nightly Auto-QA finding | Issues labeled `auto-qa`, `auto-qa:registry`, `auto-qa:schema`, `auto-qa:theme` |
| PR-time check result | `Validate JSON` / `Marketplace Quality Gate` runs on the merge commit's PR |
| User report | Issues opened against Console or this repo describing a broken install |

### Verify manually

```bash
git clone https://github.com/kubestellar/console-marketplace
cd console-marketplace

# Fast structural check (schema, naming, registry consistency)
python3 scripts/validate_marketplace.py --mode static

# Full check, including downloadUrl reachability and drift/staleness
# (requires a sparse checkout of console for card-type cross-reference)
git clone --depth 1 https://github.com/kubestellar/console ../console
python3 scripts/validate_marketplace.py --mode full --console-path ../console
```

The validator's exit code is a three-state enum, not a boolean: `1` for any errors,
`2` for warnings only, `0` for clean. **Exit code 1** (or any `errors` in the output)
confirms a live problem. **Exit code 2 is warnings-only and non-blocking** (the repo's
own CI runs a "Warn on warnings" step for it and stays green), so treat it as triage
input, not a confirmed incident; the standing full-mode baseline includes unpinned
downloadUrl warnings on the re-seeded CNCF entries (see CONTRIBUTING, "Re-pinning
the registry", for the fold-at-next-re-pin rule).

---

## Immediate Triage

1. **Identify the offending entry.** Cross-reference the `id` in the Auto-QA issue or the failing
   `validate_marketplace.py` output against `registry.json`.
2. **Identify the offending commit, and its merge shape.** This repo receives merges to
   `main` in two shapes: prow merges produce two-parent `Merge pull request #N from ...`
   commits (`.prow.yaml` `tide.merge_method` governs only those), while hive-lane and
   dependabot merges land as single-parent squash commits through the GitHub API. Tell
   the shape apart before reverting: a two-SHA parent list means a merge commit.
   ```bash
   git log --oneline -- registry.json dashboards/ presets/ card-presets/ themes/ | head -20
   git show <commit-sha> --stat        # "Merge: <sha> <sha>" in the header = merge commit
   git log --format='%h %P' -1 <commit-sha>   # two SHAs = merge commit, one = squash
   ```
3. **Assess blast radius:** is it one registry entry, or does the change also touch shared files
   (e.g., a theme referenced by multiple entries, or `registry.json` structure itself)?

---

## Rolling Back

Prefer a `git revert` of the exact offending merge commit — it preserves history and is
unambiguous about what's being undone, which matters since `registry.json` is hand-edited JSON,
not generated. The revert command depends on the merge shape identified in triage step 2:
without `-m 1`, `git revert` is fatal on every two-parent merge commit (`error: commit ...
is a merge but no -m option was given`), and those merges are the majority of merges to
`main` in this repository.

Run only the revert form matching the shape identified in triage step 2, then the push
and PR lines — pasting the whole block runs the plain form too, which is the exact
fatal error above on a two-parent merge.

```bash
git checkout -b rollback/registry-<date>
# Two-parent prow merge commit ("Merge: <sha> <sha>" in git show): revert main's
# first-parent side (the pre-PR state of the branch): that is the content state
# a content rollback wants to restore.
git revert --no-edit -m 1 <offending-commit-sha>
# Single-parent squash commit (hive-lane / dependabot merge): plain revert.
git revert --no-edit <offending-commit-sha>
git push origin rollback/registry-<date>
gh pr create --repo kubestellar/console-marketplace \
  --head rollback/registry-<date> \
  --base main \
  --title "rollback: revert <short description> (breaks marketplace)" \
  --body "Reverts <offending-commit-sha>. See #<incident-issue-number>."
```

If only `registry.json` needs to change (e.g., a bad `downloadUrl` was added but the underlying
file is fine), a targeted fix in the same PR is acceptable in place of a full revert — but default
to revert-first when in doubt, then follow up with a corrected re-submission.

The PR-time checks are merge-blocking (`required_status_checks` on `main`, per
[`branch-protection-policy.md`](../.github/branch-protection-policy.md) and
[SLO 2](./SLO.md#slis-and-slos)), but they don't slow a content-only rollback down much:
`Validate JSON` and `Marketplace Quality Gate` complete in well under a minute each on a
one-file revert. Still ask a maintainer (`@clubanderson` or `@caniszczyk`, per
`CODEOWNERS`) to merge the rollback PR as soon as its checks go green rather than
waiting for the normal review cadence.

---

## Verifying Recovery

After the rollback merges:

```bash
git pull origin main
python3 scripts/validate_marketplace.py --mode full --console-path ../console
```

Confirm the specific `id` that was broken now resolves correctly, and re-run (or wait for) the
nightly Auto-QA scan to confirm the corresponding issue can be closed.

## Recording the Incident

Use the [Incident Report issue template](../.github/ISSUE_TEMPLATE/incident-report.md) (applies
`lifecycle/frozen` so the stale-bot in `.github/workflows/stale.yml` never auto-closes an open
incident tracking issue — see #559) to capture the timeline, impact, root cause, and follow-up
actions once the immediate rollback is verified. The template's front matter also names an
`incident` label, but that label does not exist in this repository, so GitHub silently drops it
when the issue is created; add it by hand if a maintainer has since created it (see #691).

---

## Communicating to Users

If the break was user-visible (Marketplace tab failing to load, or a specific item failing to
install), comment on the triggering issue (or open one if a user reported it directly) noting:
- What broke and since when (offending commit + merge date)
- The revert commit/PR that fixed it
- That affected users should retry the install — no client-side cache-clearing is required, since
  the Console UI fetches `registry.json` live.

---

## Postmortem Template

Use this for any incident that reached `main` and was user-visible for more than a few hours
(i.e., caught by the nightly scan rather than PR checks).

Do not draft an ad-hoc postmortem — use the single source of truth,
[`postmortem-template.md`](./postmortem-template.md), and file the completed copy at
`runbooks/postmortems/YYYY-MM-DD-<short-title>.md` per its instructions. That template's
**Action Items** section should reference, at minimum:
- Whether `required_status_checks` should be enabled for `Validate JSON` /
  `Marketplace Quality Gate` (see `.github/branch-protection-policy.md`)
- Any additional validation needed in `validate_marketplace.py` to catch this class of issue
  earlier (static/cross-repo mode instead of relying on the nightly full scan)

(`tests/postmortem-template-drift.test.mjs` fails CI if the section name quoted here
drifts from the template again, or if either mandated bullet above is dropped.)
