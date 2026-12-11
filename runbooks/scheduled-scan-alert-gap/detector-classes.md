# Scheduled Scan Alert Gap Runbook — detector classes

> Split from the former single-file `runbooks/scheduled-scan-alert-gap.md` (issue #1286).
> Sections live where [the index](./README.md) maps them; this page carries the two
> patrol-detected classes. Every heading anchor is preserved verbatim.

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

**The Auto-QA twin of this state cannot re-file it: the ruled-stub replay
arm landed (issue #1297, option (b), PR
[#1298](https://github.com/kubestellar/console-marketplace/pull/1298)).**
The nightly scan's duplicate suppression only skips findings whose matching
issue closed within the last seven days, so the installability finding over
these same five entries (its finding issue,
[#1251](https://github.com/kubestellar/console-marketplace/issues/1251),
closed 2026-12-09T07:21:37Z with the placeholder classification) had a
predictable re-file clock: the window expired 2026-12-16T07:21:37Z and the
next nightly scan after it (2026-12-17 06:22 UTC) would have re-filed
`[Auto-QA] installability: 0 error(s), 5 warning(s)` as a fresh issue
carrying the `ai-fix-requested` label that restarts the #1109
Copilot-assignment loop. The arm closes that clock permanently: a category
whose findings are entirely the validator's ruled placeholder warning (the
"recognized placeholder/local-component pattern" branch of
check_installability, keyed on the payload's own `_placeholder: true`
marker) is skipped whenever any closed Auto-QA issue carries the same title
pattern, however old, so the expiry instant no longer bounds anything. The
closed set is genuinely complete (issue
[#1304](https://github.com/kubestellar/console-marketplace/issues/1304)):
the dedup fetch paginates every closed Auto-QA issue
(`github.paginate`), so a settled disposition cannot age out of the
window the arm can see the way the pre-#1304 top-50-by-recency page
would have let it. Any
finding the placeholder branch does not produce (a parse error, a
non-placeholder unknown card_type, a fetch failure) still files, so a
genuine regression is never swallowed; a category output truncated at
the report script's `PER_CATEGORY_LIMIT` also files (fail-open) and
now logs its own `Ruled-stub arm not evaluated:` warning naming the
truncation, so the disarm is distinguishable from a regression. From
2026-12-11 the expected run-log
shape is the skip line `Skipping ruled-stub replay: "..." matches closed
#<n> (owner-ruled placeholder state; issue #1297)` in the nightly scan
log; a fresh installability issue after that date is either a non-placeholder
finding, a truncated category output (the warning above), or the arm
failing - investigate before re-litigating the stub
ruling. The pin on this record in
`tests/funnel-guard-wiring-drift.test.mjs` holds the flipped state in both
directions; the recorded open remainder is still option (c), the funnel
ruling's data fix (whether a ruled stub should keep rendering a Contribute
button to a closed tracker).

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
classes. `scripts/startup_failure_patrol.sh funnel-summary`
(issue #1287's script half, the `liveness-summary` shape) emits the
record, keyed on `FUNNEL_STATUS` (`pass`/`stale`/`query_error`) rather
than the stale count alone, because the count cannot distinguish a clean
window from a dead query:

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

