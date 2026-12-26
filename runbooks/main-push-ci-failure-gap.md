# Main-Push CI Failure Alert Gap Runbook

**Repository:** `kubestellar/console-marketplace`
**Applies to:** `.github/workflows/python-unit-tests.yml`,
`.github/workflows/ts-unit-tests.yml`, the `push`-triggered legs of
`.github/workflows/codeql.yml` and `.github/workflows/scorecard.yml`, and
the `push`-triggered legs of `.github/workflows/console-render-smoke.yml`
(watched) and `.github/workflows/shellcheck.yml` (unwatched as of
2026-12-20; see the Scope Note)

---

## Scope Note

This runbook covers CI workflows that run on `push` to `main` (i.e. after a PR has
already merged) and are now covered by an automated failure alert — distinct from
[`scheduled-scan-alert-gap.md`](./scheduled-scan-alert-gap/README.md), which covers the same
workflows' `schedule`/`workflow_dispatch` legs, and already-alerted via
`.github/workflows/workflow-failure-issue.yml`.

`python-unit-tests.yml` and `ts-unit-tests.yml` both run on `pull_request` **and**
`push: branches: [main]` (so a merge that passed PR checks on a stale base, or a direct
push, can still break `main`). `.github/workflows/workflow-failure-issue.yml` now
watches those unit-test workflows, plus the already-watched CodeQL and Scorecard
workflows, and opens/comments on a `workflow-failure` issue when their `push` run fails
on `main`.

Two further workflows carry the same `push: branches: [main]` leg:

- `console-render-smoke.yml` - watched by name (`Console Render Smoke Test`
  has been on the monitor's `workflows:` list since 2026-12-04, so its red
  main-push runs file issues; SLO 13).
- `shellcheck.yml` - **unwatched**: `Shellcheck` is not on the monitor's
  `workflows:` list, so a red `push`-to-`main` run of that workflow files no
  issue and leaves nothing but its own `LINT_SUMMARY` record line (the job
  is `continue-on-error: true` advisory, so a red *scan* concludes green at
  the run level and the record line is its only observable - SLO 24's own
  row). A red *run* (dead checkout, action crash) is entirely unalerted.
  Adding the name to the watch list is a one-line workflow edit (see the
  folded finding on the dedupe checklist, tracker
  [#1426](https://github.com/kubestellar/console-marketplace/issues/1426));
  the monitor's `if:` gate already admits `push` events on
  `head_branch == 'main'` for watched names.

## Current Status

**Gap confirmed by a real, undetected incident.** Commit `27b777376a745e39a20b866708454e4e68795af4`
("Consolidate validator tests by function instead of coverage pass", #883) landed on
`main` via push at 2026-10-03T05:12:30Z and broke `Python Unit Tests`
(run [37099079391](https://github.com/kubestellar/console-marketplace/actions/runs/37099079391),
job `Validator Unit Tests`, conclusion `failure`). No `workflow-failure`-labeled issue
was filed — `workflow-failure-issue.yml` does not watch `python-unit-tests.yml` at all,
and even if it did, its `if:` guard would have skipped a `push` event. `main` stayed red
for roughly 2h40m until a human/agent noticed it independently and filed
[issue #884](https://github.com/kubestellar/console-marketplace/issues/884) at
07:48:53Z; the fix merged in [PR #885](https://github.com/kubestellar/console-marketplace/pull/885),
restoring green at run
[37107961200](https://github.com/kubestellar/console-marketplace/actions/runs/37107961200)
(07:55:24Z). The detection step in that window was entirely manual.

**Gap closed for monitored `main` pushes.** `.github/workflows/workflow-failure-issue.yml`
now includes `Python Unit Tests` and `TypeScript Unit Tests` in its `workflow_run`
watch list and allows failed `push` runs only when
`github.event.workflow_run.head_branch == 'main'`.

## Detecting a Failure Manually

If the alert is delayed or unavailable, check for a red `main` push run directly:

```bash
gh run list --repo kubestellar/console-marketplace --branch main --event push \
  --json name,conclusion,createdAt,databaseId \
  --jq '.[] | select(.conclusion=="failure")'
```

If a failure is found, open a `[operations]`- or role-appropriate issue immediately
(do not assume someone else has already noticed) and link the failing run.

## Closing the Auto-Filed Issue After Recovery (issue #1210)

The monitor's issue lifecycle was asymmetric: `workflow-failure-issue.yml`
opened an issue on a failing run and commented on every later failure, but
nothing in the repository closed the issue when the watched workflow went
green again. The auto-filed body's own step 3 ("**Do not close** this issue
until the workflow passes on `main`") named a close condition that only a
human or an agent session could execute. Measured on the Python Unit Tests
collateral-close class alone, that hand-close fired five times in three
days ([#1148](https://github.com/kubestellar/console-marketplace/issues/1148),
[#1163](https://github.com/kubestellar/console-marketplace/issues/1163),
[#1184](https://github.com/kubestellar/console-marketplace/issues/1184),
[#1187](https://github.com/kubestellar/console-marketplace/issues/1187),
[#1191](https://github.com/kubestellar/console-marketplace/issues/1191)),
and [#1208](https://github.com/kubestellar/console-marketplace/issues/1208)
stayed in the actionable queue for hours after its close condition was met
(workflow green on `main` at 09:43:41Z), inviting a duplicate triage.

**The recovery-close job has landed**: `workflow-failure-issue.yml` now
carries a `close-on-recovery` job (landed per issue
[#1222](https://github.com/kubestellar/console-marketplace/issues/1222), the
workflow-file remainder of the #1210 finding) that closes the matching open
`workflow-failure` issue within one `workflow_run` event of the watched
workflow completing green on the same leg again, with a comment naming the
green run. The hand procedure below stays as the fallback and as the
verification rule the job encodes: close once BOTH hold:

1. The watched workflow's latest `push`-to-`main` run (or `schedule`/
   `workflow_dispatch` run, for the scheduled legs) completed `success` —
   verify against the run the issue's comment trail names, not just a
   local re-run, so the green run actually exercised the same workflow
   file on `main`:
   ```bash
   gh run list --repo kubestellar/console-marketplace --branch main --event push \
     --json name,conclusion,createdAt,databaseId \
     --jq '.[] | select(.conclusion=="success") | select(.name=="<workflow name>")' | head -1
   ```
2. The failure's root cause is actually resolved (for the collateral-close
   class below, that means the protected tracker is OPEN again — a green
   run with the tracker still closed is the guard's next red, not a
   recovery), and the closing comment names the green run.

A `workflow-failure` issue whose close condition is met but which stays
open is not free: it occupies the actionable queue, invites duplicate
triage, and hides the SLO's "met" claim from the issue list alone. When
closing, leave one comment naming the green run so the close is auditable
without re-deriving it from the Actions history.

**The fix-PR citation rule (issue #1415, the PR-description vector aimed
at the auto-filed issues themselves).** A PR that fixes a monitor-filed
red cites its issue with `Refs #N`, never `Closes #N`/`Fixes #N`/
`Resolves #N`. The auto-filed issue's close condition is run state - the
watched workflow green on `main` - which the fix PR cannot verify: at the
moment a fix merges, the workflow's post-fix state is asserted by the
PR's own tests but not yet observed on `main`, and if the fix were
incomplete the red would not re-appear until the workflow's next
scheduled or push-triggered run. The `close-on-recovery` job above is
the only close path for auto-filed `workflow-failure` issues precisely
because it fires on the green run itself; a closing keyword in a fix
PR's description bypasses it and closes the issue two seconds after
merge with no recovery comment and no green-run citation. Measured on
#1396 (2026-12-16): the funnel job's fix PR #1397 carried a closing
keyword, the merge at 11:05:59Z closed the auto-filed issue at
11:06:01Z, and the patrol's next scheduled run was 21 hours away - zero
post-fix signal existed at close time. The issue body's step 3 ("Do not
close this issue until the workflow passes on `main`") reaches the human
reader but never reached the lane writing the PR; this paragraph is that
rule's PR-facing half. When drafting a fix PR for a monitor-filed red,
treat `Refs #N` as the only correct citation shape, and verify with
`gh pr view N --json closingIssuesReferences` before merge that the
relay has not rewritten it (the same re-check the collateral-close class
below mandates, for the same reason).

**The issue-state vector (2026-12-26, auto-filed issue #1516, closed twice
in one day): a lane's completion machinery can close the tracker with no
PR body anywhere near it.** The citation rule and its guard suite
(`tests/workflow-failure-fix-pr-citation.test.mjs`, issue #1415) cover the
PR-DESCRIPTION vector - but on 2026-12-26 the registry-drift tracker
[#1516](https://github.com/kubestellar/console-marketplace/issues/1516)
was closed at 08:07:16Z by a relay-rewritten closing keyword (caught by
the citation guard, recovered by the 09:23:50Z reopen) and then closed
AGAIN at 20:41:10Z by the hive's verify-close autoclose, whose own
verification comment said the close condition had not fired ("ran green
on `main` at the 2026-12-27 07:05 UTC scheduled run... not yet"), while
the newest `Console Registry Drift Check` run on `main` was still the
07:04:55Z failure that had filed the tracker. No merged PR was involved,
so the citation suite had nothing to scan: the vector is a lane trusting
its completion marker over the run state the marker itself names. The
issue-state guard
(`tests/workflow-failure-tracker-close-state.test.mjs`) is the closed-set
read for this vector: it audits every standing closed auto-filed
`Workflow failure:` tracker against the watched workflow's newest
`main` run that existed at close time (green = compliant, red or absent
= the premature-close class), with a floor at the recovery-close job's
2026-12-18 landing and a settled-debt constant for future recorded
closes, the same baseline+breach shape the patrol's audit-tracker-closes
mode uses for burst trackers. Measured on this firing: the premature
close stood for 21 minutes before the operations lane reopened it at
21:02:45Z with a comment naming the evidence; without the reopen, the
next `push`-to-`main` run of the guard would have reddened with the
violation and the recovery command in the failure message. A lane that
finds its verification marker pointing at a close condition that has not
fired must not close the tracker: the marker is a claim about future run
state, and only `close-on-recovery` converts it into an observed green
run.

**First live firing (2026-12-18, PR #1450 / auto-filed issue #1449): the
guard caught the relay-rewrite vector the rule's own drafting re-check
cannot reach.** The fix PR for the #1448 merged-without-validation red
carried the rule's exact citation discipline - its submitted body cited the
auto-filed issue with `Refs #1449` and its head commit message ended with a
`Refs #1449` line naming the close-on-recovery job as the owner - and the
opening relay nonetheless rewrote the body's citation into a closing keyword
(the `hive:issue-link-fixed` marker, the same rewrite vector the
collateral-close class below records for the tracker contracts), prow's
12:28:22Z merge closed the auto-filed tracker (issue #1449) two seconds
later, and the run-state guard in
`tests/workflow-failure-fix-pr-citation.test.mjs` failed the next
`push`-to-`main` run (50295299453, started 12:28:25Z, one second after the
merge; test 358 of 421, the suite's only failure) with the recovery command
in the failure message itself. Two facts this firing adds to the #1396
measurement:

1. The drafting re-check ("verify with `gh pr view N --json
   closingIssuesReferences` before merge") is not sufficient even when a
   lane runs it correctly at drafting time, because the rewrite happens at
   PR-open and can land after the last check window. PR #1450 was opened
   09:53:52Z with the rewrite already in the live body, and its authoring
   lane's post-open re-check window (the PR's CI runs) had closed before
   any re-read. The recoverable shape is the re-check at REVIEW time: a
   reviewer or verifying lane reading `closingIssuesReferences` on an open
   fix PR for a monitor-filed red sees the rewrite and can edit the body
   back to `Refs` before the merge (which is how this firing was recovered:
   the body was restored to its submitted shape and the link cleared).
2. The guard's failure message names the full recovery: reopen the issue
   and let the recovery-close job close it on the green run. Measured on
   this firing: the reopen at 13:03:04Z, the body restored to `Refs`, the
   link cleared (`closingIssuesReferences` empty), and the suite green on
   the very next local run - 421/421 - with no code change anywhere in the
   recovery. The red was the state, not the tree.

## Failure Class: Closing-Keyword Collateral Close (2026-12-07, #1163)

`Validator Unit Tests` can fail on `main` with no code defect at all: a
wiring-tracker issue the repository's docs cite as OPEN was closed by a
closing keyword in commit-message PROSE, and the tracker-liveness guard in
`tests/registry-drift-summary-doc-drift.test.mjs` correctly turned that
state change red (run 47730949139).

**Mechanism.** GitHub applies closing keywords (`close[s]`/`fix[es]`/
`resolve[s]` followed by `#N`) from any commit message that lands on the
default branch, regardless of the PR body's intent. PR #1160's body said
`Refs #1158` ("no closing keyword, since the parked workflow half keeps the
variant open"), but its head commit message carried the sentence "...it
resolves #1158 open"; kubestellar-prow's merge landed that message and
GitHub closed #1158 two seconds later. The chain #1089 -> #1112 -> #1110
-> #1158 is the same class, four times, each on a different pushable half.

**Second vector (2026-12-07, run 47740035547, auto-filed issue #1165): the
PR description itself.** A closing keyword anywhere in a pull request's
description links that PR to the named issue, and merging a linked PR into
the default branch closes the linked issue, regardless of what the rest of
the body says (a `Refs #N` line in the same body does not unlink the
keyword match) and regardless of whether any commit message is clean.
PR #1164, the guard PR for the commit-message vector above, had a clean
commit message (every mention phrased as "issue #1158 -", "reopening
#1158", "the #1089 -> ... -> #1158 chain") and its collision guard passed
green on the PR head (run 47738290754). But PR #1164's own description
quoted the incident phrase twice in prose - a closing keyword directly in
front of the tracker number, the exact shape the Prevention section warns
about - which linked #1164 to the tracker at PR creation (the `connected`
event on #1158's timeline, 02:46:06Z), and
the merge at 03:06:16Z closed the tracker two seconds later. The fifth
collateral close in the chain came from the PR written to prevent the
fourth. Corroborating semantics: GitHub's "Linking a pull request to an
issue" documentation states the keywords are honored in "a supported
keyword in the pull request's description ... or in a commit message", and
that editing the description to remove the keyword is the only way to
unlink a keyword-created link.

**Third vector (2026-12-08, issue #1205): a sweep keyed on claim metadata,
not on what the PR says.** The hive's supersession sweep closed the unmerged
record PR #1203 as "superseded" (marker `hive:pr-supersession-sweep`,
05:54:19Z), attributing to it a claim on the CLOSED ancestor tracker #1185
that appears nowhere in the PR's body or commit message - both cite only the
open tracker #1192 with a deliberately non-closing `Refs` citation. The sweep
had followed the tracker rotation chain (#1185 -> #1192) backwards from
derived claim metadata, and its duplicate-work premise failed on all three
counts: the claimed number was not in the PR's own text, the PR's actual
subject (#1192) was open, and main's tip at the close (`16fdd0b`) carried no
part of the PR's diff - nothing was superseded. Unlike the first two vectors,
this one closes the PR that carries the record rather than the tracker
itself, so the default branch loses the record's update until the commit is
re-landed (PR #1204 did this mechanically, byte-identical, merged 07:00:15Z).
The repo-side boundary is real: the closing-keyword collision suite scans
commit messages and PR bodies, not a hive-side sweep's derived metadata, and
it correctly found nothing to flag - the PR did everything right. That
asymmetry is the finding; the mechanism postmortem and the sweep-side fix
(verify the claimed number in the PR's own text, that it is closed, and that
the cited closing PR actually covers the diff before closing anything) live
in [issue #1205](https://github.com/kubestellar/console-marketplace/issues/1205).

**First vector's second firing, appended after opening (2026-12-08, run
48025635464, auto-filed issue #1208).** PR
#1207, the count-extend PR for the burst tracker #1192, carried the full
discipline: a `Refs`-only citation in its commit message and its submitted
body, closing-keyword adjacency audited before the sign-off. The live PR body
on GitHub nonetheless carried an appended closing keyword aimed at the tracker
after the PR was opened (it appears nowhere in the submitted body), the PR's
`closingIssuesReferences` showed the closing link, and prow closed #1192 at
09:04:17Z on the merge - the same rewrite vector as the 2026-12-07
count-record close, this time on a PR whose post-open citation re-check could
not have run (the check window closed before the append). The difference from
every earlier close in the chain: the tracker-contract registry's liveness
test failed the `push`-to-`main` `Python Unit Tests` run created one second
after the merge, the monitor auto-filed issue #1208 with this runbook's link,
and the tracker was reopened within twenty minutes following the triage steps
below. The guard cannot prevent the close - nothing repo-side can append or
remove text on a live PR body - but this firing is the proof it converts a
collateral close into an actionable red with the recovery command in the
failure message itself. The full close-and-reopen history of the chain is
carried in the burst runbook's
[incident-class section](./scheduled-scan-alert-gap/incident-class.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows).

**Triage.** If the failing test is `the wiring tracker named by the docs is
still open` (or the suite-level collision guard in
`tests/closing-keyword-tracker-collision.test.mjs` names a tracker):

1. Confirm the tracker was closed by keyword, not completion: read the
   issue timeline (`gh api repos/kubestellar/console-marketplace/issues/N/timeline`)
   and check the closing event's actor is the merge bot and its timestamp
   matches a merge, with no linked closing PR whose diff actually delivers
   the tracker's parked half.
2. Reopen the tracker (`gh issue reopen N --repo kubestellar/console-marketplace`).
   The docs on main are correct as written; no code change is needed.
3. Leave one comment on the auto-filed `workflow-failure` issue naming the
   run, the closed tracker, and the reopen, so the next red run has the
   context. The issue closes when the workflow passes on `main` again.

**Prevention.** `tests/closing-keyword-tracker-collision.test.mjs` scans
the default branch's commit messages (and, on a PR branch, the branch's own
commits) for a closing keyword aimed at a number the docs still cite as an
open tracker under a registered contract, failing the same `Validator Unit
Tests` job BEFORE the merge can close the tracker. The protected set is the
suite's tracker-contract registry (issue #1176): each entry registers the
contract phrases that make a cited number close-resistant (the wiring chain
that retired when its wiring landed, the patrol-filed burst count-record
tracker's present-tense contract sentence, and the liveness-spec tracker's
never-started-class citations), so a new tracker class is protected the
moment its docs state its contract in a registered shape - not the moment
someone grows a new regex for it. The registry's liveness test fetches each
protected number and fails when GitHub shows it closed, converting the
manual reopen loop the liveness-spec tracker needed on 2026-12-07 (closed
four times in one day: a PR keyword whose own line said the workflow half
stays open, then the hive's closed-by-merged-pr sweep three times, the last
despite a `lifecycle/frozen` label) into an automated red on the next push.

The PR-description vector is now guarded after the fact by that same
liveness test, including the relay-rewrite shape the 2026-12-07 count-record
close proved: a PR can carry the correct `Refs #N` in both its commit
message and its prose and still lose the tracker, because the opening
relay rewrites non-closing citations to closing ones (the
`hive:issue-link-fixed` marker) and the merge closes the tracker two
seconds later. That backstop has now fired for real (2026-12-08, issue
#1208): the #1207 merge closed tracker #1192 through a keyword appended to
the live PR body after opening, and the liveness test failed the next
`push`-to-`main` unit-test run one second after the merge - the first
collateral close in the chain caught by the guard rather than by someone
reading the tracker. The commit-message scan still cannot see a PR body (it
reads git history, and a PR body does not exist in it), so the writing
rule below remains the first line of defense and the liveness test is the
backstop that fires whatever surface closed the tracker.
For both surfaces the writing rule is the same: when a PR body or commit
message names a tracker that must stay open, phrase it as "tracked in #N"
or "issue #N stays open"; never place a closing keyword immediately before
the number. When quoting an incident whose cause was a closing keyword, in
a PR body, a commit message, or an issue comment on a PR, break the
keyword/number adjacency so the quote cannot link: name the number in
words ("a closing keyword in front of the tracker number"), quote the
keyword without the number, or split the reference ("the phrase that
caused it was keyword 1158"), instead of reproducing the exact phrase. Editing the PR
description to remove the keyword match is the only way to unlink an
already-created keyword link, so check the linked issues before merge
(`gh pr view N --json closingIssuesReferences`) whenever a PR's prose
discusses a tracker that must stay open. Because the opening relay may
rewrite a non-closing citation into a closing one after the PR is
created (the `hive:issue-link-fixed` marker; the 2026-12-07
count-record close is the instance), re-run that same check AFTER the
PR is opened, not only while drafting it: if a tracker that must stay
open appears in `closingIssuesReferences`, edit the body to break the
keyword/number adjacency and re-check until the link clears, or the
merge will close the tracker however careful the commit message was.

## Failure Class: Likely-Done Sweep Close (2026-12-08, #1225)

`Validator Unit Tests` can also fail on `main` when no PR, commit message,
or PR description carried a closing keyword at all: the hive's
completed-claim evaluation stamps `hive/likely-done` on a protected tracker
and closes it seconds later, keying on claim-completion inference rather
than the tracker's own close condition. Measured on the burst count-record
tracker #1192 (2026-12-08): the 13:12:06Z `hive/likely-done` label was
followed by the close at 13:12:09Z - three seconds - while the burst the
tracker records was still live (54 of 54 in-class runs that day) and the
tracker-contract registry protected it. The close/reopen war that followed
ran at a 2-7 minute cadence for over an hour (19 closes, 17 reopens
12:08Z-14:03Z, every state-change actor the same bot identity; the reopen
side is the liveness machinery and agent sessions, the close side this
sweep), and `main` stayed red the whole time because the
tracker-liveness guard fires on every push.

**Triage.** If the failing test is the tracker-liveness guard and the
issue timeline shows a `hive/likely-done` label immediately before the
close (check `gh api repos/kubestellar/console-marketplace/issues/N/events`
for a `labeled` event within seconds of the `closed` event, same actor):

1. Reopen the tracker (`gh issue reopen N --repo kubestellar/console-marketplace`)
   and expect the sweep to re-close it within minutes; the measured
   cadence is 2-7 minutes. Reopen and hold until a `push`-to-`main` run of
   the failing workflow goes green, which proves the guard is satisfied,
   then let the recovery-close job (#1223) close the auto-filed
   `workflow-failure` issue on the first green run.
2. Do not treat the green run as the tracker's close condition: a burst
   count-record tracker closes on a patrol window with no in-class runs,
   not on any workflow's green. The likely-done sweep conflates the two;
   the tracker stays open until its own condition holds.
3. The sweep itself is hive-side and out of this repository's reach: every
   close/reopen actor is the hive bot, and naming the exact sweep needs the
   hive audit log (issue #1225 step 2, owner-side). What this repository
   can do is what it already does - the tracker-contract registry makes
   each collateral close a red `main` run instead of a silent record loss.

**Prevention.** Same registry, same liveness test: the protected set makes
the sweep's misfire visible on the next push. The writing rules in the
closing-keyword section do not apply here (no keyword is involved); the
defense is the registry itself plus the triage loop above.


## Failure Class: Development-Link Collateral Close (2026-12-08, #1192's 25th close, issue #1233)

`Validator Unit Tests` can fail on `main` with no code defect, no closing
keyword, and no sweep label: a PR opened by the hive relay carries a
Development-side `connected` link from the PR to a protected tracker
(attached at PR-open time, one second after creation), and merging the
linked PR into the default branch closes the linked issue through the
link alone. Measured on the burst count-record tracker #1192: PR #1231
(merged 16:51:15Z) had a `Refs`-only body line, two commit messages whose
tracker citations say "deliberately not a closing keyword", and no closing
keyword anywhere in its submitted text, its commits, or prow's merge
commit - yet its `closingIssuesReferences` showed the tracker, because the
relay's `connected` event (15:19:19Z, on the PR's own timeline) had linked
them, and `kubestellar-prow[bot]` closed the tracker at 16:51:18Z, three
seconds after the merge.

**Why the existing guards cannot see it.** The closing-keyword collision
suite scans commit messages and PR bodies for keyword adjacency; the
PR-side liveness arm fetches the tracker state on the PR's own runs. A
Development link is neither: it is a timeline event on the PR, attached
hive-side at open, invisible to every text surface the discipline audits.
The PR author did everything the closing-keyword section prescribes and
the close happened anyway - this is the first vector in the chain that
text discipline cannot prevent.

**Triage.** If the failing test is the tracker-liveness arm (subtest 18,
"the relay-rewrite vector" in `tests/closing-keyword-tracker-collision.test.mjs`)
and the tracker's timeline shows a close at the same second as a merge
with no `hive/likely-done` label preceding it:

1. Check the merged PR's own timeline for a `connected` event at
   PR-open time (`gh api repos/kubestellar/console-marketplace/issues/<PR>/events`):
   a `connected` event with no closing keyword in the PR's text is this
   class. `lifecycle/frozen` on the tracker does not prevent it (the
   label blocks `stale.yml`, not a Development-linked merge close).
2. Reopen the tracker if its own close condition is unmet (for the burst
   count-record class: a patrol window with zero in-class
   `pull_request_target` runs, verified per repo) - and expect the
   likely-done sweep to keep trading it (the 2026-12-08 flap ran to 28
   closes against 27 reopens on the day). The guard's red follows the
   flap: every `Python Unit Tests` run starting while the tracker is
   closed reds; every run starting while it is open passes.
3. The durable repair is the rotation the chain has needed at every
   vector so far - file a fresh tracker under the patrol's dedup title
   (from a moment the old one is closed) and rotate the contract
   citation, tracked for this instance in
   [issue #1233](https://github.com/kubestellar/console-marketplace/issues/1233).
4. The link attachment itself is hive-side (the opening relay attaches
   it; the PR author cannot see or remove it), the same owner-side
   boundary the Likely-Done section records for the sweep.

**Prevention.** None repo-side: the link is not text any commit or body
carries, so no repo-side scan can catch it pre-merge. The defense is the
same registry liveness arm - it converts the close into the red that
names the recovery command - plus the rotation loop above.
