#!/usr/bin/env bash
# startup_failure_patrol.sh - the scheduled Actions-API patrol the
# scheduled-scan-alert-gap runbook's response step 4 proposes for the
# correlated `pull_request_target` `startup_failure` burst class
# (runbooks/scheduled-scan-alert-gap/README.md, "Incident class: correlated
# startup_failure bursts across all pull_request_target workflows").
#
# Why this exists: a `workflow_run`-triggered arm can never observe a
# source run that concluded `startup_failure` - GitHub does not start
# the downstream run for such a source (the constraint proven in
# kubestellar/console-kb#3980) - so
# .github/workflows/workflow-failure-issue.yml cannot be extended to
# cover the burst class. The only viable detector is a scheduled
# workflow querying the Actions API over a lookback window, which is
# what the startup-failure-patrol workflow (issue #1110 step 2, to be
# landed by a workflows-permission lane) runs; this script is its
# tested half (the query, the lookback filter and the body rendering
# live here, not inline in the workflow, matching how
# test_apply-branch-protection.sh serves apply-branch-protection.sh).
# The class recurred here at a 100% rate on both 2026-12-04 (49/49,
# tracked by #1087) and 2026-12-05 (23/23, tracked by #1110), crossing
# the runbook's explicit escalation threshold.
#
# Shape follows the landed, security-reviewed reference implementation
# in kubestellar/homebrew-tap (PR #835, hardened by sec-check
# homebrew-tap#836 in PR #838 and paginated by homebrew-tap#846 in PR
# #845), including its markdown-escaping rule (see md_escape_field
# below) and its window/paging design (see the list-runs case).
#
# Modes:
#   startup_failure_patrol.sh list-runs
#     Queries the Actions API for runs concluded `startup_failure` in
#     this repository, filters to the documented burst class (event
#     `pull_request_target`), to the last LOOKBACK_HOURS hours
#     (default 26, slightly more than a day so a daily patrol never
#     misses a burst that straddles two patrol runs), and to runs
#     created after the repository Actions policy allowing
#     `pull_request_target` was created (the burst cutoff, the console
#     #25668 canonical fix ported: the earliest active enabling
#     policy's created_at from repos/<owner>/<repo>/actions/policies,
#     falling back to the POLICY_CUTOFF override and then a recorded
#     activation instant, so a resolved burst's pre-fix history can
#     never count as current evidence and re-file a settled issue -
#     the 2026-12-10 re-filing the owner ruled detector replay), and
#     prints one TSV line per run:
#     `<run-id>\t<workflow-name>\t<created-at>\t<branch>`.
#     Prints nothing (exit 0) when the window is clean. The window is
#     bounded server-side (`created=<since>..*`) and pages past the
#     100-run API page cap until a partial page (MAX_PAGES=10 sanity
#     cap), so a burst larger than one page is reported in full - the
#     truncation defect homebrew-tap#846 documented on this same patrol
#     shape when its burst put 107 in-window runs in one repository;
#     the fix is issue #1153 here. A cap-exhausted walk (10 full
#     pages) is fatal, not silent (issue #1248, the homebrew-tap #905
#     / kubestellar-mcp #1515 contract): the API's own total_count
#     for the window query is compared against the fetched total, and
#     a window the cap cannot cover exits 1 with both numbers rather
#     than reporting a truncated burst as the whole window.
#   startup_failure_patrol.sh patrol-body
#     Renders the markdown body for the burst issue from the TSV on
#     stdin (the output of list-runs): the lookback window, the run
#     count, the run table, and the runbook link. Used for both the
#     new-issue and the comment-on-existing paths, like
#     workflow-failure-issue.yml's own body-building steps.
#   startup_failure_patrol.sh check-liveness
#     The never-started-class leg (issue #1169): every alerting layer
#     this repository has - workflow-failure-issue.yml,
#     workflow-failure-watcher.yml and this patrol itself - is
#     event-driven (a `workflow_run` `completed` event, or the patrol's
#     own cron run), and a scheduled workflow that stops triggering
#     entirely (GitHub's 60-day repo-inactivity auto-disable, a
#     `schedule:` block dropped in a refactor, a manual disable in the
#     Actions UI) produces no event at all, so no layer can see it.
#     This mode queries the Actions API for each watched scheduled
#     workflow's NEWEST run and compares its `created_at` age to the
#     workflow's cron period plus a grace. Prints one markdown line
#     per late workflow (or nothing when every workflow is within
#     cadence) and exits 0 either way: like list-runs, an empty window
#     is a clean window, not a failure, and the workflow half (the
#     liveness job that files the issue) decides what to do with the
#     output. The watch table (workflow-file:display-name:period:grace) lives in
#     WATCHED_SCHED below; the constants follow the landed
#     kubestellar-mcp canary staleness leg (issue #1432 there):
#     24h/168h cron periods with a 36h grace for dailies and a 36h
#     grace on top of 168h for weeklies, so a single missed or delayed
#     run does not page and a truly stopped workflow pages within two
#     periods at most.
#
#   startup_failure_patrol.sh check-issue-urls
#     The stale-tracker leg (issue #1202): every "Contribute" button the
#     console's Marketplace UI renders opens the help-wanted registry
#     entry's issueUrl directly, and this funnel class has now broken
#     twice by hand (#1121: 30 entries at closed issues; #1194: the
#     remaining 4) with no check holding the fix. This mode reads
#     registry.json, selects the entries with status "help-wanted"
#     (the entries whose Contribute button is live; the "available"
#     entries that still carry closed issueUrls are #1121's documented
#     history decision, not a defect), queries each entry's issueUrl
#     target state via the Issues API, and prints one markdown line
#     per entry whose target is not open. Prints nothing (exit 0)
#     when every help-wanted tracker is open: like list-runs, an
#     empty window is a clean window, not a failure. A failed query
#     exits 1 so a dead check never reports a false all-clear.
#   startup_failure_patrol.sh clean-window-body
#     The resolution half of the burst tracker's close condition (the
#     port of console-kb's spec 8 clean-window-body mode, landed there
#     as PR #4096's script half): the tracker's close condition is
#     "the burst clears AND a patrol window reports a clean pass", but
#     every post-list step of the patrol workflow is gated on
#     run_count != '0', so on a clean window the patrol goes green and
#     silent exactly when the tracker needs its all-clear and waits
#     forever for it. This mode renders that all-clear body: the
#     clean-window heading (the exact string the close-audit mode
#     below accepts as the only compliant close evidence), the
#     repository and lookback window, the patrol run link when set,
#     and the runbook's close-discipline link. It does NOT close the
#     issue - ending an incident stays a human act, so a maintainer
#     closes the tracker with this comment as the evidence.
#   startup_failure_patrol.sh patrol-summary
#     The structured outcome record for every patrol run (the port of
#     console-kb's spec 8 patrol-summary mode): a single-line
#     STARTUP_FAILURE_PATROL_SUMMARY: {json} record with fixed keys
#     (level, status, run_count, lookback_hours, action) on stdout
#     plus the bounded $GITHUB_STEP_SUMMARY table when that variable
#     is set - the same record/table split the repo's other CI summary
#     scripts (fuzz_summary.py, validate_json_summary.py,
#     registry_drift_summary.py) follow, via scripts/step_summary_io.py.
#     Meant for the workflow's final if: always() step so the record
#     appears on every exit path: the patrol is the only detector for
#     its class, so its own outcome record is the one place a silently
#     skipped or failing patrol would otherwise leave nothing
#     grep-able behind. Reads PATROL_STATUS (pass|burst|query_error)
#     and RUN_COUNT (the list step's count, or the literal "unknown"
#     after a failed query so the record can never be read as a clean
#     zero) and the optional PATROL_ACTION (vocabulary-guarded and
#     status-cohered since the fold on #1375: a value outside
#     PATROL_ACTION_VOCABULARY reads query_error at exit 1 after the
#     record is emitted, and a pass/burst/query_error status refuses
#     the actions its step gating cannot produce). The record also carries the
#     second window a patrol run measures - the run-that-never-starts
#     window the stuck step counts (issue #1317, the console #25736
#     class) - as the stuck_status/stuck_run_count legs read from the
#     optional STUCK_STATUS/STUCK_RUN_COUNT: absent means the literal
#     "unknown", never "clean"/"0", so a dropped binding can never turn
#     every patrol run into an all-clear for the stuck class. And it
#     carries the stuck arm's own action (issue #1335, the console
#     #25766 class) as the stuck_action leg read from the optional
#     STUCK_ACTION: the burst arm's PATROL_ACTION cannot speak for the
#     stuck arm, whose steps in the workflow write no action, so a run
#     that detected a zombie and filed or commented on the stuck
#     tracker would record action "none" one second after doing it.
#     Absent means the literal "unknown", never "none" - the same
#     absent-measurement polarity the other stuck legs carry.
#   startup_failure_patrol.sh liveness-summary
#     The structured outcome record for the liveness job's runs (issue
#     #1281; the same contract patrol-summary holds for the patrol
#     job): a single-line SCHEDULED_LIVENESS_SUMMARY: {json} record
#     with fixed keys (level, status, late_count, action) on stdout
#     plus the bounded $GITHUB_STEP_SUMMARY table when that variable
#     is set, via the same write_step_summary helper. The liveness job
#     is the only detector for the never-started class (issue #1169),
#     so its own outcome record is the one place a silently skipped
#     or failing liveness run would otherwise leave nothing grep-able
#     behind - every other detector workflow in this repo already
#     carries one (the SLO 7/8/9/15/16/17 class). Reads LIVENESS_STATUS
#     (pass|late|query_error - late is the detected state, not a
#     liveness-job failure, the same distinction patrol-summary draws
#     for burst) and LATE_COUNT (the check step's late_count output,
#     or the literal "unknown" after a failed query so the record can
#     never be read as a clean zero) and the optional LIVENESS_ACTION
#     (vocabulary-guarded and status-cohered since the fold on #1375:
#     a value outside LIVENESS_ACTION_VOCABULARY reads query_error at
#     exit 1 after the record is emitted, and a pass/late/query_error
#     status refuses the actions the liveness job's step gating
#     cannot produce).
#   startup_failure_patrol.sh audit-tracker-closes
#     The post-hoc observer of the tracker's close contract (the port
#     of console-kb's spec 9 close audit, landed there as PR #4107's
#     script half and PR #4120's wiring), with TWO evidence classes
#     (the #1262 fix). A BOT-closed burst-tracking issue is compliant
#     ONLY when its comment timeline carries the patrol's clean-window
#     all-clear (the CLEAN_WINDOW_HEADING string the clean-window-body
#     mode renders); whatever bot closed it - a closing keyword, a
#     relay-rewritten citation, a Development-side connection attached
#     hive-side at PR-open, the sweeps' own direct closes - the audit
#     reports the violation. A USER-closed tracker needs no
#     all-clear: the patrol deliberately never closes the tracker
#     itself, so a human close IS the contract's evidence, and a burst
#     that ends by root-cause fix (the 2026-12-09 owner close of
#     #1238 after policy 28093) closes the tracker up to 16 hours
#     before the first clean window could report - the all-clear it
#     waited for can never arrive, because select-tracker searches
#     OPEN issues only. This mode walks the repository's closed-issue
#     listing to its end (paged, with a loud page cap so a truncated
#     read can never read as a clean audit), reads each closed
#     tracker's comment timeline, and prints one verdict line per
#     closed tracker on stdout plus a BURST_TRACKER_CLOSE_AUDIT_SUMMARY:
#     {json} record. Historical violations are reported and exit 0
#     (recorded facts, not gate regressions - the tap's #897 ruling,
#     kept identical); only a failed query exits 1, so a dead query
#     can never read as a clean audit. The record's breach leg (issue
#     #1365, the #1334 badge-ratchet shape) separates the settled war
#     debt (the committed AUDIT_BASELINE_VIOLATIONS census of
#     finally-closed bot closes whose all-clear can never arrive)
#     from a NEW uncontracted close - the one event the mode exists
#     to catch - so a fresh breach reads error-level with breach > 0
#     while the settled census stays warn-level with breach 0.
#   startup_failure_patrol.sh funnel-summary
#     The structured outcome record for the funnel job's runs (issue
#     #1287's script half; the same contract patrol-summary holds for
#     the patrol job and liveness-summary for the liveness job): a
#     single-line FUNNEL_SUMMARY: {json} record with fixed keys
#     (level, status, stale_count, action) on stdout plus the bounded
#     $GITHUB_STEP_SUMMARY table when that variable is set, via the
#     same write_step_summary helper. The funnel job is the only
#     scheduled detector for the closed-tracker funnel class (issue
#     #1202's wiring half; the class is twice hand-fixed #1121/#1194),
#     so its own outcome record is the one place a silently skipped or
#     failing funnel run would otherwise leave nothing grep-able
#     behind. Reads FUNNEL_STATUS (pass|stale|query_error - stale is
#     the detected state, not a funnel-job failure, the same
#     distinction patrol-summary draws for burst and liveness-summary
#     for late) and STALE_COUNT (the check step's stale_count output,
#     or the literal "unknown" after a failed query so the record can
#     never be read as a clean zero) and the optional FUNNEL_ACTION
#     (vocabulary-guarded and status-cohered since the fold on #1375:
#     a value outside FUNNEL_ACTION_VOCABULARY reads query_error at
#     exit 1 after the record is emitted; a stale window refuses
#     FUNNEL_ACTION none - the arm that measured a stale window
#     always files - and a pass window accepts none or unknown, the
#     latter the live clean-window reading until the FUNNEL_ACTION=none
#     workflow write lands, spec'd on #1375 for a workflows-capable
#     lane).
#   startup_failure_patrol.sh stuck-queued-count
#     The stuck-run observer (issue #1308, the run-that-never-starts
#     class, the port of kubestellar/homebrew-tap PR #973 and
#     kubestellar-mcp PR #1552; kubestellar/console PR #25722 is the
#     Node port): counts this repository's workflow runs that are
#     STILL `queued` older than STUCK_THRESHOLD_HOURS. No existing
#     detector can see this class - workflow-failure-issue.yml and
#     workflow-failure-watcher.yml fire on `workflow_run` completed
#     events (a run that never starts never completes), list-runs
#     queries runs that CONCLUDED `startup_failure` (a zombie queued
#     run never concludes), and check-liveness compares each watched
#     workflow's NEWEST run's created_at against its cron period - and
#     a zombie queued run UPDATES that timestamp, so a workflow whose
#     every run sticks `queued` reads as perfectly alive to the
#     liveness leg (the console runbook's own proof of this blind
#     spot). The worst case is a PR-gating workflow stuck this way:
#     the check sits queued on the PR forever with no failure to
#     alert on, silently blocking the merge. This repository holds
#     zero stuck runs today (verified 2026-12-11), so the mode is
#     preventive coverage for the burst shape the siblings recorded
#     (a 2026-12-07 19:28Z org event left 7 zombies in console, 6 in
#     docs and 1 in kubestellar-mcp). Prints exactly one
#     `run_count=<N>` line on stdout and exits 0 on a successful
#     query whether the count is zero or non-zero (a non-zero count
#     is the detected state, not a failure - the alarm branch
#     belongs to the caller); exits 1 on a failed or unparsable
#     query or a non-numeric STUCK_THRESHOLD_HOURS, so a dead query
#     can never read as a clean queue. Invoked by the patrol job's
#     `Check for stuck queued runs` step in startup-failure-patrol.yml
#     (the daily 08:13 UTC cron), which takes over the alarm branch -
#     deduping onto a stable `Workflow failure: run stuck in queued
#     and never started` title through select-tracker and exiting 1
#     on a non-zero count so a detected zombie reds the patrol job;
#     tests/stuck-queued-wiring-drift.test.mjs holds the runbook to
#     the wired state in both directions.
#   startup_failure_patrol.sh badge-ratchet
#     The retired-workflow badge ratchet (issue #1334, the owner
#     ruling "approve as a ratchet: record the baseline now, fail only
#     on increases, warning-only for one release then enforce"): the
#     retired `Unit Tests` workflow (id 286081699, the workflow_dispatch-only
#     no-op .github/workflows/unit-tests.yml restored by PR #767)
#     still shows a red badge because its only recorded run is the
#     2026-05-30 failure (#766's closing step - a maintainer dispatch
#     that records a passing run - never ran). GitHub keeps a
#     workflow's badge pinned to its NEWEST run's conclusion, so the
#     badge is red exactly while the newest run of the retired
#     workflow failed. This mode queries that workflow's runs, counts
#     the runs whose conclusion is `failure` (the red-run census the
#     badge summarizes), compares the count against the committed
#     BADGE_RATCHET_BASELINE (1, the 2026-05-30 failure recorded
#     2026-12-12) and prints one `red_runs=<N>` line plus a
#     BADGE_RATCHET_SUMMARY: {json} record. Fails only on INCREASES:
#     a count at or below the baseline is the recorded state (a red
#     badge below the baseline is debt the ratchet carries, exactly
#     the jscpd-baseline.json shape), and a count above it is a NEW
#     failing run of a retired workflow - the event #766's closing
#     step exists to make visible. While BADGE_RATCHET_WARNING_ONLY
#     is true (the ruling's one-release grace period), an increase
#     logs a ::warning:: and exits 0; flipping the constant to false
#     in the same change that drops the grace period makes an
#     increase exit 1 - the WARNING_ONLY flip shape
#     tests/scheduled-workflow-failure-signal-drift.test.mjs landed
#     for the #1200 ruling. A failed or unparsable query exits 1 so a
#     dead query can never read as an at-baseline pass.
#   startup_failure_patrol.sh merged-fork-unvalidated-count
#     The merged-without-validation observer (the fold on #1109, the
#     console-marketplace port of kubestellar/docs#7929 and
#     kubestellar/console-kb#4199, with the #1361 head comparison):
#     counts this repository's `pull_request` runs concluded `failure`
#     whose jobs endpoint reports zero jobs AT THE PR'S FINAL HEAD -
#     the record a fork PR leaves when tide merges it while its
#     workflows were never approved to start (never started, flipped
#     to `failure` at merge time; PR #1305's merge left 13 such runs
#     on 2026-12-11 - 6 at the final head, 7 at the superseded
#     pre-approval head - including runs of the six pull_request-only
#     validation workflows that have no post-merge net: TypeScript
#     Unit Tests, Marketplace Quality Gate, JSON Fuzzing, Validate
#     JSON, Lint Workflows, Card Test Coverage). No existing mode or
#     workflow can observe the class (list-runs queries
#     `startup_failure`, stuck-queued-count queries runs still
#     `queued`, check-liveness reads the newest run's age, and the
#     monitor/watcher fire on `workflow_run` completed events - a
#     run that never starts never completes), the same argument that
#     forced the patrol shape. Three-stage query: a candidates page
#     (`status=failure&event=pull_request&created=<since>..*`,
#     UNVALIDATED_WINDOW_HOURS default 26) walked to a partial page
#     under MAX_PAGES (a capped walk is fatal, never a truncated
#     count), then one `repos/<repo>/actions/runs/<id>/jobs`
#     total_count per candidate, then - for each zero-job run - the
#     PR resolution that compares the run's head to the PR's current
#     head (issue #1361, the docs #7953 / console-kb #4213
#     false-positive fix: `repos/<repo>/commits/<sha>/pulls` first,
#     the `pulls?head=<owner>:<branch>&state=all` fork recovery when
#     that answers empty, the fork-PR blind spot the commits-
#     association endpoint carries). A zero-job run at a SUPERSEDED
#     head (a fork PR approved mid-flight: pre-approval pushes leave
#     the same zero-job records while the merged content ran green at
#     its final head) and a run whose PR closed unmerged (content
#     never landed) do NOT count; a dead or empty PR resolution still
#     counts, so an unresolved lookup never reads as an exclusion.
#     Prints `run_count=<N>` plus `status=clean|detected`; a non-zero
#     count is the detected state and still exits 0 (the alarm branch
#     belongs to the caller - the same polarity stuck-queued-count
#     carries); exits 1 on a dead or unparsable query at the first
#     two stages, a capped candidate walk, or a non-numeric
#     UNVALIDATED_WINDOW_HOURS, so a dead query can never read as a
#     clean window.
#   startup_failure_patrol.sh select-tracker
#     The dedup-selection leg (issue #1245): the four alerting sites
#     (this workflow's burst job and liveness job, and
#     workflow-failure-issue.yml's open-issue job and close-on-recovery
#     job) each select their existing open issue with the same
#     search-then-reduce block, pasted inline four times and already
#     drifted between two commits of the same PR (#1244: the patrol
#     variants' warning cites the runbook on tracker flaps, the
#     monitor variants' does not). This mode is that block, extracted:
#     it reads SEARCH_TITLE (required) and LABEL (default
#     "workflow-failure"), runs the gh issue list query with the
#     reduce-to-one jq (a multi-match reduces to the OLDEST open
#     tracker and emits a ::warning:: line naming every match, the
#     2026-12-08 #1192/#1238 flap lesson), splits the warning onto
#     stderr and prints ONLY the selected issue number on stdout -
#     empty output with exit 0 when no open issue carries the title -
#     so every caller collapses to one invocation plus its own
#     exists/issue_number handling. A failed query is fatal (exit 1)
#     like every other mode: a dead dedup must never read as
#     no-open-issue.
#
# Required env vars:
#   REPOSITORY        - e.g. "kubestellar/console-marketplace" (all modes)
#   SEARCH_TITLE      - select-tracker only: the exact issue title to
#                       dedup against (exported so the --jq filter can
#                       read it via env.SEARCH_TITLE, the same
#                       search-then-select shape the four workflow
#                       sites used inline)
# Optional:
#   LOOKBACK_HOURS    - lookback window for list-runs / window line in
#                       the body (default 26)
#   POLICY_CUTOFF     - list-runs only: ISO-8601 instant used as the
#                       burst cutoff when the repository Actions policy
#                       lookup gives none (the "configurable date"
#                       fallback, wired to the
#                       STARTUP_PATROL_POLICY_CUTOFF repository
#                       variable by the workflow half); unset means the
#                       recorded activation instant
#                       2026-12-09T15:27:20Z. A malformed value fails
#                       the patrol (never silently widens it). Epoch 0
#                       (1970-01-01T00:00:00Z) legitimately disables
#                       the cutoff for the window-filter tests.
#   STUCK_THRESHOLD_HOURS - stuck-queued-count only: how old a run
#                       still in `queued` must be before it counts as
#                       stuck (default 6; this repository's queue
#                       latency is ~0s on every run that starts, so 6h
#                       is far above any legitimate delay while still
#                       catching a same-day zombie). A non-numeric
#                       value fails loudly exactly like a malformed
#                       POLICY_CUTOFF, for the same false-all-clear
#                       reason: a broken window computation must not
#                       read as a clean queue.
#   UNVALIDATED_WINDOW_HOURS - merged-fork-unvalidated-count only: the
#                       lookback window the candidate query bounds
#                       server-side (default 26, the same slightly-more-
#                       than-a-day window list-runs uses so a daily
#                       patrol never misses a merge that straddles two
#                       patrol runs). A non-numeric value fails loudly
#                       exactly like a malformed STUCK_THRESHOLD_HOURS,
#                       for the same false-all-clear reason.
#   BADGE_RATCHET_BASELINE - badge-ratchet only: the committed red-run
#                       census of the retired Unit Tests workflow the
#                       ratchet carries (default 1, the 2026-05-30
#                       failure recorded 2026-12-12 when the ratchet
#                       landed). A count at or below it passes; only an
#                       increase fails (the ruling's "fail only on
#                       increases"). Lowering it after a maintainer
#                       dispatch records a passing run is the same
#                       ratchet-down move jscpd-baseline.json carries.
#   BADGE_RATCHET_WARNING_ONLY - badge-ratchet only: the ruling's
#                       one-release grace period (the #1200 shape).
#                       While true an increase logs a ::warning:: and
#                       exits 0; the enforcement flip is one line.
#   GH                - override the gh binary (used by tests)
#   NOW               - override the timestamp line (used by tests)
#   PATROL_RUN_URL    - link to the patrol run itself, appended to the
#                       body when set (used by the workflow)
#   LABEL             - select-tracker only: the label filter of the
#                       dedup query (default "workflow-failure", the
#                       label every alerting site filters on)
#   PATROL_STATUS     - patrol-summary only: "pass" (query succeeded,
#                       zero runs - a clean window), "burst" (query
#                       succeeded, one or more runs - the detected
#                       state, not a patrol failure) or "query_error"
#                       (the list step's query failed)
#   RUN_COUNT         - patrol-summary only: the list step's run_count
#                       output, or the literal "unknown" after a failed
#                       query so the record can never be read as a
#                       clean zero
#   PATROL_ACTION     - patrol-summary only: what the workflow did
#                       about the window ("none", "issue", "comment",
#                       "clean_window"); defaults to "unknown". A value
#                       outside PATROL_ACTION_VOCABULARY is treated as
#                       "query_error" (the fold on #1375, the kb #4238
#                       class port), and the status/action pair must
#                       cohere with the burst arm's step gating: pass
#                       pairs none/clean_window, burst pairs the two
#                       filings (never none), query_error pairs
#                       unknown. An unknown action keeps every status.
#   STUCK_STATUS      - patrol-summary only: the stuck step's outcome
#                       ("clean", "stuck" - the detected state, not a
#                       patrol failure - or "query_error"); optional,
#                       and absent means the record carries the literal
#                       "unknown", never "clean". A value outside the
#                       vocabulary is treated as "query_error", never as
#                       pass.
#   STUCK_RUN_COUNT   - patrol-summary only: the stuck step's count
#                       output; optional, and absent means the literal
#                       "unknown" so the record can never be read as a
#                       clean zero
#   STUCK_ACTION      - patrol-summary only: what the stuck arm did
#                       about ITS window ("none" - measured clean,
#                       filed nothing; "issue"/"comment" - the stuck
#                       tracker's two filings; "unknown" when unset,
#                       never "none"). Optional, and absent means the
#                       literal "unknown": the burst arm's PATROL_ACTION
#                       cannot speak for the stuck arm, whose steps
#                       write no action today (issue #1335, the console
#                       #25766 class - the run that filed the stuck
#                       tracker recorded action "none" one second after
#                       doing it). A value outside the vocabulary is
#                       treated as "query_error", the same refusal arm
#                       every status leg carries.
#   LIVENESS_STATUS   - liveness-summary only: "pass" (the check
#                       succeeded, zero late workflows), "late" (the
#                       check succeeded, one or more workflows late -
#                       the detected state, not a liveness-job failure)
#                       or "query_error" (the check step's query
#                       failed)
#   LATE_COUNT        - liveness-summary only: the check step's
#                       late_count output, or the literal "unknown"
#                       after a failed query so the record can never
#                       be read as a clean zero
#   LIVENESS_ACTION   - liveness-summary only: what the workflow did
#                       about the window ("none", "issue", "comment");
#                       defaults to "unknown". A value outside
#                       LIVENESS_ACTION_VOCABULARY is treated as
#                       "query_error" (the fold on #1375), and the
#                       status/action pair must cohere with the
#                       liveness job's step gating: pass pairs none,
#                       late pairs the two filings (never none),
#                       query_error pairs unknown. An unknown action
#                       keeps every status.
#   FUNNEL_STATUS     - funnel-summary only: "pass" (the check
#                       succeeded, zero stale trackers), "stale" (the
#                       check succeeded, one or more help-wanted
#                       entries point at closed trackers - the
#                       detected state, not a funnel-job failure) or
#                       "query_error" (the check step's query failed)
#   STALE_COUNT       - funnel-summary only: the check step's
#                       stale_count output, or the literal "unknown"
#                       after a failed query so the record can never be
#                       read as a clean zero
#   FUNNEL_ACTION     - funnel-summary only: what the workflow did
#                       about the window ("none", "issue", "comment");
#                       defaults to "unknown". A value outside
#                       FUNNEL_ACTION_VOCABULARY is treated as
#                       "query_error" (the fold on #1375), and the
#                       status/action pair must cohere with the funnel
#                       job's step gating: pass pairs none OR unknown
#                       (none is the clean-branch write whose workflow
#                       half is spec'd on #1375; until it lands the
#                       live clean reading is unknown, the honest
#                       absent-measurement reading), stale pairs the
#                       two filings (never none), query_error pairs
#                       unknown. An unknown action keeps every status.
#   GITHUB_STEP_SUMMARY - set by the Actions runner; patrol-summary,
#                       liveness-summary, funnel-summary and
#                       audit-tracker-closes append their tables to
#                       this file when it is set
#
# list-runs exit status: 0 on a successful query whether or not any runs
# were found (an empty window is a clean window, not a failure), 1 on a
# failed query so a dead patrol never reports a false all-clear, and 1
# on a cap-exhausted walk: a window the MAX_PAGES cap cannot cover in
# full (or one whose response carried no total_count to verify it
# against) must fail loudly rather than report the newest 1000 runs as
# the whole window (issue #1248, the homebrew-tap #905 /
# kubestellar-mcp #1515 contract).
# patrol-body exit status: 0 on success, 1 on missing env var.
# check-liveness exit status: 0 on a successful pass whether or not any
# workflow is late (late workflows are the mode's OUTPUT, not its
# failure), 1 on a failed query or a missing env var so a dead patrol
# never reports a false all-clear.
# check-issue-urls exit status: 0 on a successful pass whether or not any
# tracker is closed (closed trackers are the mode's OUTPUT, not its
# failure; the workflow half decides what to do with the output), 1 on a
# failed query, an unparsable registry, or a missing env var so a dead
# check never reports a false all-clear.
# select-tracker exit status: 0 on a successful query whether or not an
# open issue was found (no match is no-open-issue, an output, not a
# failure), 1 on a failed query or a missing SEARCH_TITLE so a dead
# dedup never reads as no-open-issue. The selected number (or nothing)
# goes to stdout; a multi-match ::warning:: goes to stderr for the run
# log, never into stdout, so the caller's single-number assumption
# cannot be broken by output mixing.
# clean-window-body exit status: 0 on success, 1 on a missing env var.
# patrol-summary exit status: 0 when PATROL_STATUS is "pass" or "burst",
# 1 on "query_error" or any other value (the record is emitted first so
# the failure stays grep-able, then the exit status carries it to the
# job conclusion for an if: always() step). The stuck legs follow the
# same polarity: STUCK_STATUS "stuck" is an info-level incident marker
# that exits 0 (the alarm exit belongs to the stuck step that filed the
# tracker, the same way a detected burst carries it), while
# STUCK_STATUS "query_error" - or any value outside the vocabulary -
# sets the record level to error and exits 1, so the summary step never
# washes the stuck step's own red out. STUCK_ACTION follows the same
# refusal arm: a value outside its vocabulary sets the record level to
# error and exits 1 (a typo'd workflow binding must fail the step, not
# emit a record nothing can interpret), while a measured action on a
# stuck window - the leg's whole point, issue #1335 - keeps the run at
# info level and exits 0: the filing already happened and the record
# now says so.
# liveness-summary exit status: 0 when LIVENESS_STATUS is "pass" or
# "late", 1 on "query_error" or any other value (the record is emitted
# first so the failure stays grep-able, then the exit status carries it
# to the job conclusion for an if: always() step - the same contract
# patrol-summary holds).
# funnel-summary exit status: 0 when FUNNEL_STATUS is "pass" or
# "stale", 1 on "query_error" or any other value (the record is emitted
# first so the failure stays grep-able, then the exit status carries it
# to the job conclusion for an if: always() step - the same contract
# patrol-summary and liveness-summary hold).
# merged-fork-unvalidated-count exit status: 0 on a successful query
# whether the count is zero or non-zero (a non-zero count is the
# detected state, not a mode failure; the alarm branch belongs to the
# caller), 1 on a failed or unparsable query at either stage, a capped
# candidate walk, a non-numeric UNVALIDATED_WINDOW_HOURS, or a missing
# env var so a dead query can never read as a clean window.
# audit-tracker-closes exit status: 0 on a successful audit (clean or
# with historical violations), 1 on a failed query (a dead query must
# never read as a clean audit) or a possibly-truncated comment page
# (a full COMMENTS_PAGE_SIZE page is refused, never judged: the
# console-kb #4118/#4119 contract).
#
# Stdout-only structured output: no exporter, metrics backend, or
# off-box data flow is added.

# shellcheck disable=SC2016  # literal backtick/markdown strings in single quotes, not variable expansion
set -uo pipefail

# Repo root (the directory containing this script's parent), used by
# check-issue-urls to find registry.json by default.
REPO_ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

mode="${1:-}"
now="${NOW:-$(date -u '+%Y-%m-%d %H:%M UTC')}"
lookback_hours="${LOOKBACK_HOURS:-26}"

# The stable title the patrol files under (the dedup key select-tracker
# searches for and the close audit selects closed trackers by).

# classify_unvalidated_candidate <run_head_sha> <rows...> - the
# merged-fork-unvalidated-count head-comparison verdict (issue #1361,
# the docs #7953 / console-kb #4213 port): whether a zero-job
# `failure` run counts as the merged-without-validation class.
#
# Input rows are TSV lines from either PR-resolution query
# (commits/<sha>/pulls or pulls?head=...&state=all), each
# `number<TAB>head.sha<TAB>merged_at`:
#   - `final_head_zero_jobs` - the run sits at the PR's current head,
#     so no later head exists and the zero-job failure at this head
#     is the record the merge left. COUNTS.
#   - `superseded_head` - the PR's current head differs from the
#     run's head, so a later head exists (the approval and the green
#     runs it produced); the merged content was validated at that
#     head. Does NOT count.
#   - `closed_unmerged` - the PR never merged (an empty merged_at):
#     its content did not land, so nothing landed unvalidated. Does
#     NOT count; checked FIRST so it wins over final_head at any head
#     - a PR that never merged cannot leave unvalidated merged
#     content whatever head the run sat at.
#   - `unresolved` - no usable row: the polarity contract keeps the
#     COUNT (a dead lookup must never read as an exclusion, the same
#     rule the mode's fatal-query stages carry).
# The verdict is printed on stdout; the caller counts on
# final_head_zero_jobs and unresolved.
classify_unvalidated_candidate() {
  local run_head_sha="$1"
  shift
  local row pr_head_sha merged_at
  # Pass 1: closed-unmerged wins at any head.
  for row in "$@"; do
    merged_at="$(printf '%s' "$row" | awk -F'\t' '{print $3}')"
    if [ "$merged_at" = "" ]; then
      printf 'closed_unmerged\n'
      return 0
    fi
  done
  # Pass 2: a row whose head equals the run's head is the final head.
  for row in "$@"; do
    pr_head_sha="$(printf '%s' "$row" | awk -F'\t' '{print $2}')"
    if [ -n "$pr_head_sha" ] && [ "$pr_head_sha" = "$run_head_sha" ]; then
      printf 'final_head_zero_jobs\n'
      return 0
    fi
  done
  # Pass 3: a row whose head differs is a superseded head.
  for row in "$@"; do
    pr_head_sha="$(printf '%s' "$row" | awk -F'\t' '{print $2}')"
    if [ -n "$pr_head_sha" ] && [ "$pr_head_sha" != "$run_head_sha" ]; then
      printf 'superseded_head\n'
      return 0
    fi
  done
  printf 'unresolved\n'
}

BURST_TRACKER_TITLE="Workflow failure: pull_request_target startup_failure burst"

# The heading the clean-window-body mode renders as the first line of
# the all-clear comment. Only a comment whose body starts with this
# heading counts as the all-clear the close audit accepts, so prose
# describing the close condition cannot satisfy the contract (the
# console-kb/tap #897 lesson, kept identical in the port).
CLEAN_WINDOW_HEADING="## Clean window: pull_request_target startup_failure burst"

# The burst class the patrol scopes to (the cutoff's event).
PATROL_EVENT="pull_request_target"

# The retired Unit Tests workflow the badge ratchet watches (issue
# #1334): the workflow_dispatch-only no-op restored by PR #767. The
# runs API's workflow endpoint takes a workflow ID or FILE NAME, not
# the display name, so the file is the query key (the same rule
# WATCHED_SCHED's check-liveness leg follows).
BADGE_RATCHET_WORKFLOW_FILE="unit-tests.yml"
# The committed red-run baseline (issue #1334's ruling: "record the
# baseline now, fail only on increases"): the retired workflow's run
# census at the ratchet's landing held exactly one `failure`
# conclusion, the 2026-05-30 run 26688602838 (#766's stuck badge).
# A maintainer dispatch that records a passing run lowers the count
# to zero; lower this constant in the same change (the jscpd-baseline
# ratchet-down move).
BADGE_RATCHET_BASELINE_DEFAULT=1
# The ruling's one-release grace period (the #1200 WARNING_ONLY
# shape): while true an increase logs a ::warning:: and exits 0. The
# enforcement flip is this one constant, changed to false after one
# green release window, in the same change that records the flip's
# evidence (the #1200 precedent recorded 13 consecutive green runs).
BADGE_RATCHET_WARNING_ONLY_DEFAULT=true
# The committed settled-violation census for the close audit (issue
# #1365, the #1334 ratchet shape applied to the audit's own record):
# the count of finally-closed burst trackers whose close violated the
# contract and can never be remediated (the all-clear the contract
# demands can only be posted on an OPEN tracker, so a finally-closed
# bot close without an all-clear is a violation forever). At the
# constant's landing the census held exactly two: #1171 (closed
# 2026-12-07T23:40:54Z) and #1185 (closed 2026-12-08T01:56:56Z), both
# bot closes from the 2026-12-07/08 collateral-close war. The audit
# reports the breach leg beside this census leg, so a NEW uncontracted
# close - the event the mode exists to catch - is distinguishable from
# the settled war debt in the summary record. A census below the
# constant (a reopened-then-human-closed tracker re-auditing OK, or a
# recount after GitHub prunes a closed issue) is the recorded state
# getting better: lower this constant in the same change (the
# badge-ratchet's ratchet-down note).
AUDIT_BASELINE_VIOLATIONS_DEFAULT=2
# The action-leg vocabularies (the fold on #1375, the kb #4238 class
# port): every <JOB>_ACTION env a summary record's action leg reads is
# validated against the set of values the workflow's own steps write
# for it, the same refusal arm every status leg carries - a bound
# value outside the vocabulary maps to query_error, level error, and
# exits 1 after the record is emitted, so a typo'd workflow binding
# fails the step instead of emitting a record nothing can interpret.
# The stuck arm's action leg already carried this shape inline
# (issue #1335); these constants hold the run-wide and sibling-job
# legs to the same contract. Every vocabulary keeps `unknown` (the
# unset/absent-measurement word) and `query_error` (the refusal word
# the guard itself maps to); the vocabulary members are exactly the
# values the corresponding workflow steps write plus those two.
#   PATROL_ACTION: none|comment|issue|clean_window|unknown - the
#     burst arm's four writes (the two filing branches, the
#     clean-window resolution branch, the no-open-tracker branch).
#   LIVENESS_ACTION: none|comment|issue|unknown - the liveness job's
#     clean branch and its two filing branches.
#   FUNNEL_ACTION: none|comment|issue|unknown - the funnel job's two
#     filing branches plus `none`, the clean-branch write whose
#     workflow half is spec'd on #1375 for a workflows-capable lane
#     (until it lands the funnel record's live clean reading is
#     `unknown`, which the vocabulary and the coherence rule both
#     accept - the honest absent-measurement reading, never a
#     refusal).
PATROL_ACTION_VOCABULARY='none comment issue clean_window unknown query_error'
LIVENESS_ACTION_VOCABULARY='none comment issue unknown query_error'
FUNNEL_ACTION_VOCABULARY='none comment issue unknown query_error'
# Fallback burst cutoff (ISO-8601, whole seconds UTC), used only when
# neither the repository's Actions policy API nor POLICY_CUTOFF yields
# an instant: the earliest activation instant recorded for the fleet's
# "Allow pull_request_target for PR automation workflows" policies
# (2026-12-09T15:27:20Z; this repository's own policy is 28093,
# applied 15:38Z), so a run created before the remediation can never
# re-file a settled burst even on a runner whose token cannot read the
# policies endpoint (the repository GITHUB_TOKEN lacks the
# admin-scoped read the endpoint needs, which is why the fallback is
# loud, not silent).
DEFAULT_POLICY_CUTOFF_ISO="2026-12-09T15:27:20Z"

# policy_cutoff_epoch_ms <gh_bin> <repository>
# Resolves the burst cutoff, in epoch seconds, that list-runs filters
# the window against (the console #25668 canonical fix, ported to this
# shell copy the same way kubestellar-mcp's #1553 port did). Resolution
# order:
#   1. Policy activation (primary): read
#      repos/<owner>/<repo>/actions/policies, then each policy's detail
#      for its allowed_events, and take the EARLIEST created_at among
#      active policies that allow $PATROL_EVENT. Earliest, not latest,
#      so a later enabling policy cannot push the cutoff past genuine
#      post-activation failures.
#   2. POLICY_CUTOFF env (fallback 1): an ISO-8601 instant. A malformed
#      value fails the patrol (exit 1) instead of widening the window -
#      reading it as "no cutoff" would re-open the re-filing bug, the
#      same contract LOOKBACK_HOURS carries.
#   3. DEFAULT_POLICY_CUTOFF_ISO (fallback 2), logged on stderr because
#      a silent fallback would hide a token-permission change that
#      quietly pins the cutoff to the built-in default.
# The policy lookup is best-effort BY DESIGN: the policies endpoint is
# not readable by the repository token the patrol runs with (a 403 is
# the expected live shape), so a failed lookup falls back loudly and
# the patrol still runs with the recorded instant - it never widens
# the window and never dies on the 403.
policy_cutoff_epoch_ms() {
  local gh_bin="$1" repository="$2" policy_ids detail_tsv earliest_ms ms
  earliest_ms=""
  # The list projection emits one line per policy: `id\tcreated_at`.
  # A failed or unparsable lookup is NOT fatal here (the policies
  # endpoint needs an admin-scoped read the repository token lacks, so
  # a 403 is the expected live shape on the runner): the fallbacks
  # below carry the window, loudly.
  if policy_ids="$("$gh_bin" api "repos/${repository}/actions/policies" \
      --jq '(.policies // []) | map([(.id | tostring), (.created_at // "")] | @tsv) | .[]' 2>/dev/null)"; then
    # Walk each policy's detail for its allowed_events (the list
    # endpoint omits the rules array, where the allow-list lives). The
    # detail projection emits exactly one
    # `created_at<TAB>enforcement<TAB>allows` line, where the third
    # field is the event name ONLY when a restrict_action_events
    # rule's allow-list names it (the collected stream is empty
    # otherwise, and join of an empty array is the empty string), so a
    # policy that does not allow the event still yields a parseable
    # line with an empty third field.
    while IFS="$(printf '\t')" read -r policy_id _list_created; do
      [ -n "$policy_id" ] || continue
      detail_tsv="$("$gh_bin" api \
        "repos/${repository}/actions/policies/${policy_id}" \
        --jq "[.created_at, .enforcement, ([(.rules // []) | map(select(.type == \"restrict_action_events\") | (.parameters.allowed_events // []) | .[]) | .[] | select(. == \"${PATROL_EVENT}\")] | join(\"\"))] | @tsv" 2>/dev/null || true)"
      if [ -n "$detail_tsv" ]; then
        local pol_created pol_enforcement allows
        pol_created="$(printf '%s' "$detail_tsv" | cut -f1)"
        pol_enforcement="$(printf '%s' "$detail_tsv" | cut -f2)"
        allows="$(printf '%s' "$detail_tsv" | cut -f3)"
        if [ "$pol_enforcement" = "active" ] && [ "$allows" = "$PATROL_EVENT" ]; then
          ms="$(date -u -d "$pol_created" +%s 2>/dev/null)" || ms=""
          if [ -n "$ms" ] && [ "$ms" -gt 0 ] 2>/dev/null; then
            if [ -z "$earliest_ms" ] || [ "$ms" -lt "$earliest_ms" ]; then
              earliest_ms="$ms"
            fi
          fi
        fi
      fi
    done <<EOF3
$(printf '%s\n' "$policy_ids")
EOF3
  else
    echo "startup_failure_patrol.sh: list-runs: policy lookup failed for repo=${repository}; falling back to POLICY_CUTOFF / ${DEFAULT_POLICY_CUTOFF_ISO}" >&2
  fi
  if [ -n "$earliest_ms" ]; then
    printf '%s\n' "$earliest_ms"
    return 0
  fi
  # Loud in both fallback arms: a silent one would hide a token change
  # or a policy edit that quietly pins the cutoff to the fallback.
  if [ -z "${POLICY_CUTOFF:-}" ]; then
    echo "startup_failure_patrol.sh: list-runs: no active policy allows ${PATROL_EVENT} in repo=${repository}; using the recorded activation instant ${DEFAULT_POLICY_CUTOFF_ISO}" >&2
  else
    echo "startup_failure_patrol.sh: list-runs: no active policy allows ${PATROL_EVENT} in repo=${repository}; falling back to POLICY_CUTOFF / ${DEFAULT_POLICY_CUTOFF_ISO}" >&2
  fi
  if [ -n "${POLICY_CUTOFF:-}" ]; then
    # A parse failure is the only invalid shape: epoch 0 (1970-01-01) is
    # a legitimate "disable the cutoff" value the window-filter tests
    # use, so emptiness (not smallness) is the refusal condition.
    ms="$(date -u -d "${POLICY_CUTOFF}" +%s 2>/dev/null)" || ms=""
    case "$ms" in
      ''|*[!0-9]*)
        echo "startup_failure_patrol.sh: invalid POLICY_CUTOFF '${POLICY_CUTOFF}' (expected an ISO-8601 instant)" >&2
        printf 'invalid\n'
        return 0
        ;;
    esac
    printf '%s\n' "$ms"
    return 0
  fi
  date -u -d "${DEFAULT_POLICY_CUTOFF_ISO}" +%s
}

require() {
  local var_name="$1"
  if [ -z "${!var_name:-}" ]; then
    echo "startup_failure_patrol.sh: missing required env var $var_name" >&2
    exit 1
  fi
}

# validate_action_leg <env var name> <vocabulary> - the action-leg
# vocabulary guard (the fold on #1375, the kb #4238 class port; the
# stuck arm's #1335 arm generalized). Writes the validated value for
# the caller's record to stdout; the caller captures it into its own
# variable (the shellcheck-clean indirection: an indirect printf -v
# here hides the assignment from SC2154 at every call site). A bound
# value outside the vocabulary yields query_error; unset yields
# unknown (the absent-measurement word, never a refusal: by-hand runs
# bind nothing and must never fail). The vocabulary string is
# space-separated and includes both unknown and query_error so the
# mapped value re-validates.
validate_action_leg() {
  local env_name="$1" vocabulary="$2" value
  value="${!env_name:-unknown}"
  case " ${vocabulary} " in
    *" ${value} "*) ;;
    *) value='query_error' ;;
  esac
  printf '%s' "$value"
}

# write_step_summary <markdown> - the shared $GITHUB_STEP_SUMMARY append
# rule this repository's CI summary scripts follow
# (scripts/step_summary_io.py's write_step_summary): append when the
# variable is set (the Actions runner sets it for every job step), else
# print, so local and test runs still see the table.
write_step_summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$1" >> "$GITHUB_STEP_SUMMARY"
  else
    printf '%s\n' "$1"
  fi
}

# json_escape <string> - render <string> as a JSON string literal body.
# The summary records interpolate REPOSITORY and PATROL_ACTION (runner
# and workflow plumbing, not PR-controlled), but the escape keeps the
# one-line JSON record well-formed whatever lands in them - a broken
# record line is unreadable to every grep that reads it.
json_escape() {
  printf '%s' "$1" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read())[1:-1])'
}

# md_escape_field <string> - render <string> as inert markdown table-cell
# content (the rule homebrew-tap#836 established after the same patrol
# there was found to interpolate unescaped fields). The patrol body
# interpolates Actions-API fields into a GitHub issue; the run's
# head_branch comes from a pull request's source branch, which an
# outside PR author chooses freely (Git ref-name rules still allow
# backticks, pipes, brackets, <, > and &), and the workflow name is
# repo-maintained but untrusted input all the same. Unescaped,
# a branch name like `ev`il|[b](https://evil.example/x)` breaks out of
# the inline-code span, splits the table row and plants a live link in
# an auto-filed issue an on-call maintainer reads mid-incident.
#
# Escapes: & < > ` [ ] as HTML entities (they render as literal
# characters on GitHub, so the reader still sees the original branch
# name), and | as \| so a cell cannot break the table layout. sed is
# used rather than bash ${var//pat/repl}: a literal & in a pattern
# replacement is special under bash 5.2's patsub_replacement (it reuses
# the matched text), and the entity replacements all contain &.
md_escape_field() {
  printf '%s' "$1" | sed \
    -e 's/&/\&amp;/g' \
    -e 's/</\&lt;/g' \
    -e 's/>/\&gt;/g' \
    -e 's/`/\&#96;/g' \
    -e 's/\[/\&#91;/g' \
    -e 's/\]/\&#93;/g' \
    -e 's/|/\\|/g'
}

# print_liveness_header - the markdown preamble printed once, before the
# first late-workflow line check-liveness emits. Kept as a function so
# the mode's loop stays readable: the header belongs to the output's
# shape, not to any single row. The link is the runbook's
# never-started-class anchor (added in the same change as this mode);
# a reader landing on the auto-filed issue needs the runbook's
# manual-detection and recovery steps, not just the alarm.
# print_tracker_header - the markdown preamble printed once, before the
# first stale-tracker line check-issue-urls emits, mirroring
# print_liveness_header's shape so the auto-filed issue a maintainer
# reads carries the repository, the detection timestamp and the class
# explanation rather than a bare list of dead links.
print_tracker_header() {
  printf '## Marketplace Contribute funnel: stale tracker links\n\n'
  printf 'The help-wanted registry entries below point at issues that are not open. Every Contribute button the console Marketplace UI renders opens the entry issueUrl directly, so each of these dead-ends the contributor funnel at a closed tracker. This class has been hand-fixed twice (#1121, #1194); this check is the guard that holds those fixes (#1202).\n\n'
  printf '| Detail | Value |\n'
  printf '|--------|-------|\n'
  printf '| **Repository** | `%s` |\n' "$REPOSITORY"
  printf '| **Detected** | %s |\n' "${NOW:-$(date -u '+%Y-%m-%d %H:%M UTC')}"
  if [ -n "${PATROL_RUN_URL:-}" ]; then
    printf '| **Patrol run** | %s |\n' "$PATROL_RUN_URL"
  fi
  printf '\n'
}

print_liveness_header() {
  printf '## Scheduled workflow not running (liveness)\n\n'
  printf 'The scheduled-workflow liveness check found scheduled workflows whose newest run is older than their cron period plus grace. A workflow that stops triggering entirely (GitHub 60-day repo-inactivity auto-disable, a `schedule:` block dropped in a refactor, or a manual disable in the Actions UI) produces no `workflow_run` event, so the event-driven alert layers cannot see it; this check is the only detector for that class.\n\n'
  printf '| Detail | Value |\n'
  printf '|--------|-------|\n'
  printf '| **Repository** | `%s` |\n' "$REPOSITORY"
  printf '| **Detected** | %s |\n' "${NOW:-$(date -u '+%Y-%m-%d %H:%M UTC')}"
  if [ -n "${PATROL_RUN_URL:-}" ]; then
    printf '| **Patrol run** | %s |\n' "$PATROL_RUN_URL"
  fi
  printf '\n'
}

case "$mode" in
  list-runs)
    require REPOSITORY
    gh_bin="${GH:-gh}"
    # Window and paging design (issue #1153, the homebrew-tap #846 shape
    # this script's header cites as its reference implementation):
    #   - the lookback window is ALSO passed server-side as the Actions
    #     runs API's `created=<since>..*` parameter, so a page is bounded
    #     to the window by the API rather than by the newest-first
    #     ordering that a single page happens to have;
    #   - pages are fetched until one returns fewer than PER_PAGE raw
    #     runs (that partial page is the last; the raw count is the
    #     page's total startup_failure runs BEFORE the pull_request_
    #     target filter, see the marker comment below), with a sanity
    #     cap of MAX_PAGES so a pathological result set cannot loop a
    #     scheduled job forever. homebrew-tap's same burst class put 107
    #     in-window runs in one repository: a single per_page=100 page
    #     silently truncated the window by exactly the runs that
    #     mattered (the oldest ones, which establish burst duration).
    #     A cap-exhausted walk is itself FATAL, not silent (issue
    #     #1248, the homebrew-tap #905 / kubestellar-mcp #1515
    #     contract): the API's own total_count for the same window
    #     query is compared against the fetched total, and a window
    #     the cap cannot cover fails the mode (exit 1) with both
    #     numbers rather than reporting a truncated burst as the whole
    #     window - the dropped runs are the oldest ones, which
    #     establish burst duration. A response carrying no total_count
    #     cannot be verified either way, so the walk is reported
    #     unverified rather than assumed complete; no silent path
    #     remains.
    # No quotes around the command substitution, and 2>&1 inside it so a
    # failed query's error text is captured in page_json. A failure is
    # fatal here: the patrol must not report a false all-clear.
    PER_PAGE=100
    MAX_PAGES=10
    # The burst cutoff (the console #25668 canonical fix, ported): a
    # run created before the repository Actions policy that allows
    # `pull_request_target` existed cannot evidence a current failure
    # and must not count toward a burst. The 2026-12-10 re-filing was
    # exactly this shape: this repository's slot filed fresh tracker
    # #1276 with 20 runs created 06:41-11:29Z Dec 9, before policy
    # 28093 existed at 15:38Z, and the owner closed it as detector
    # replay with the "ignore runs older than the policy's activation"
    # ruling (the same ruling, applied org-wide to policies
    # 28092-28097 within seven seconds). Pre-fix history was being
    # counted as current failure. Resolution order (see
    # policy_cutoff_epoch_ms above): the policy API's earliest active
    # enabling created_at; then POLICY_CUTOFF; then the recorded
    # activation instant. Resolved BEFORE the walk so the policy reads
    # do not interleave with the run pages. Every burst step
    # downstream is gated on run_count != '0', so filtering the runs
    # in the loop below makes "at least one post-policy
    # startup_failure before filing" hold by construction - a window
    # of only pre-policy runs reads as a clean window.
    # The malformed-POLICY_CUTOFF exit inside the helper cannot cross
    # the command substitution, so the helper prints the literal
    # "invalid" marker for that case and the caller fails the mode.
    cutoff_epoch="$(policy_cutoff_epoch_ms "$gh_bin" "$REPOSITORY")"
    if [ "$cutoff_epoch" = "invalid" ]; then
      exit 1
    fi
    since_iso="$(date -u -d "${lookback_hours} hours ago" '+%Y-%m-%dT%H:%M:%SZ')"
    runs_json=""
    page=1
    window_total=""
    fetched_total=0
    while [ "$page" -le "$MAX_PAGES" ]; do
      page_json=""
      # The page emits its own bookkeeping before the run lines:
      # `# page_runs <n>` (this page's RAW run count, all
      # startup_failure runs the API returned BEFORE the
      # pull_request_target filter, so the stop condition compares
      # like with like - during the 2026-12-04/05/06 burst,
      # mixed-event pages (startup_failure runs triggered by
      # schedule/push alongside the pull_request_target ones) are the
      # expected case, and filtering first and comparing against
      # per_page reads any such full page as partial and stops
      # pagination early, silently re-truncating the window) and,
      # when the API response carries it, `# window_total <n>` (the
      # server-computed total_count for the SAME window query, read
      # by the cap check after the walk; the tap #905 marker shape).
      # Both are stripped from the page before the runs are appended.
      if ! page_json="$("$gh_bin" api \
        "repos/${REPOSITORY}/actions/runs?status=startup_failure&created=${since_iso}..*&per_page=${PER_PAGE}&page=${page}" \
        --jq '(if .total_count then "# window_total " + (.total_count | tostring) else empty end),
              (.workflow_runs
              | (. | length | "# page_runs " + tostring),
                (map(select(.event == "pull_request_target"))
                | map([(.id | tostring), .name, .created_at, .head_branch // ""] | @tsv)
                | .[]))' 2>&1)"; then
        echo "startup_failure_patrol.sh: list-runs: gh api failed for repo=${REPOSITORY} page=${page}: ${page_json}" >&2
        exit 1
      fi
      # Marker lines are pagination bookkeeping, not runs: read them,
      # then strip them from the page before appending.
      page_runs="$(printf '%s\n' "$page_json" | sed -n 's/^# page_runs //p')"
      page_window_total="$(printf '%s\n' "$page_json" | sed -n 's/^# window_total //p')"
      if [ -n "$page_window_total" ]; then
        # Once captured, never unset: a later page that omits the
        # total (a stub, or an API variant) must not lose the first
        # page's value - the comparison below reads one stable number
        # (the tap #905 idempotence rule).
        window_total="$page_window_total"
      fi
      # Raw runs collected so far, summed per page (page_runs is the
      # current page's raw count): this is the number the cap check
      # compares against the API's total_count, so it must count
      # every fetched page exactly once.
      fetched_total=$(( fetched_total + ${page_runs:-0} ))
      runs_json="${runs_json}$(printf '%s\n' "$page_json" | grep -v '^# \(page_runs\|window_total\) ')
"
      # A page that came back short is the last page: the API has no
      # more matching runs. The raw page count (all startup_failure
      # runs the API returned, before the event filter) is compared
      # against PER_PAGE so a mixed-event full page still pages on.
      if [ "${page_runs:-0}" -lt "$PER_PAGE" ]; then
        break
      fi
      page=$((page + 1))
    done
    # The cap must not truncate silently (issue #1248, the
    # homebrew-tap #905 / kubestellar-mcp #1515 contract): when the
    # walk consumed MAX_PAGES full pages without a partial one, the
    # window may hold more runs than were fetched. The API's
    # total_count (the same server-computed field the walk carries as
    # the `# window_total` marker) is the exact in-window total, so
    # when it exceeds the fetched total the mode fails loudly with
    # both numbers instead of reporting a truncated window as
    # complete - the burst body's counts, the workflow's run_count
    # and the issue's run table would all otherwise carry a ceiling
    # as if it were the window. A stub or API variant that omits
    # total_count cannot be checked this way; the walk is then
    # reported unverified rather than assumed complete, so no silent
    # path remains either way.
    if [ "$page" -gt "$MAX_PAGES" ]; then
      # A non-numeric total_count marker (corrupt response, stub
      # drift) must not crash the comparison: treat it as absent so
      # the unverified-capped branch below reports it rather than a
      # bash arithmetic error mid-diagnostic.
      case "$window_total" in
        ''|*[!0-9]*) window_total="" ;;
      esac
      if [ -n "$window_total" ] && [ "$window_total" -gt "$fetched_total" ]; then
        echo "startup_failure_patrol.sh: list-runs: page cap truncated the window for repo=${REPOSITORY}: the API reports ${window_total} startup_failure runs since ${since_iso} but the ${MAX_PAGES}-page walk fetched only ${fetched_total}; raise MAX_PAGES (currently ${MAX_PAGES} pages x ${PER_PAGE} runs) so the patrol reports the whole window - the burst class's oldest runs, which establish burst duration, are the ones a cap drops first (#1248, the homebrew-tap #905 / kubestellar-mcp #1515 contract ported)" >&2
        exit 1
      fi
      if [ -z "$window_total" ]; then
        echo "startup_failure_patrol.sh: list-runs: page cap reached for repo=${REPOSITORY} and the API response carried no total_count to verify the window against: fetched ${fetched_total} runs in ${MAX_PAGES} full pages; raise MAX_PAGES (currently ${MAX_PAGES} pages x ${PER_PAGE} runs) or verify the window total by hand - a capped walk must not report a truncated window as complete (#1248, the homebrew-tap #905 / kubestellar-mcp #1515 contract ported)" >&2
        exit 1
      fi
    fi
    # Filter to the lookback window in a second pass rather than relying
    # on the server-side `created=` filter alone: LOOKBACK_HOURS must
    # stay overridable by tests without their fixtures caring about it,
    # the window math is easier to audit as one datediff loop than as a
    # jq expression, and the client-side filter is defense-in-depth
    # against any clock skew between the runner and the API's created
    # timestamps.
    since_epoch="$(date -u -d "${lookback_hours} hours ago" +%s)"
    while IFS="$(printf '\t')" read -r run_id wf_name created_at branch; do
      [ -n "$run_id" ] || continue
      created_epoch="$(date -u -d "$created_at" +%s 2>/dev/null)" || continue
      if [ "$created_epoch" -ge "$since_epoch" ] && \
         [ "$created_epoch" -ge "$cutoff_epoch" ]; then
        printf '%s\t%s\t%s\t%s\n' "$run_id" "$wf_name" "$created_at" "$branch"
      fi
    done <<EOF2
$runs_json
EOF2
    ;;
  patrol-body)
    require REPOSITORY
    printf '## pull_request_target startup_failure burst\n\n'
    printf 'The scheduled Actions-API patrol found `pull_request_target` workflow runs that concluded `startup_failure` in the last %s hours.\n\n' "$lookback_hours"
    printf '| Detail | Value |\n'
    printf '|--------|-------|\n'
    printf '| **Repository** | `%s` |\n' "$REPOSITORY"
    printf '| **Detected** | %s |\n' "$now"
    if [ -n "${PATROL_RUN_URL:-}" ]; then
      printf '| **Patrol run** | %s |\n' "$PATROL_RUN_URL"
    fi
    printf '\n'
    run_count=0
    branch_summary=""
    while IFS="$(printf '\t')" read -r run_id wf_name created_at branch; do
      [ -n "$run_id" ] || continue
      if [ "$run_count" -eq 0 ]; then
        printf '| Run | Workflow | Created | Branch |\n'
        printf '|-----|----------|---------|--------|\n'
      fi
      # wf_name and branch are escaped: both can carry markdown
      # metacharacters, and branch is attacker-chosen via a PR source
      # branch. run_id and created_at come from the API and are inert.
      printf '| [%s](https://github.com/%s/actions/runs/%s) | %s | %s | `%s` |\n' \
        "$run_id" "$REPOSITORY" "$run_id" "$(md_escape_field "$wf_name")" \
        "$created_at" "$(md_escape_field "$branch")"
      run_count=$((run_count + 1))
      if ! printf '%s\n' "$branch_summary" | grep -qxF "$branch"; then
        branch_summary="${branch_summary}${branch}
"
      fi
    done
    branch_count="$(printf '%s' "$branch_summary" | grep -c .)"
    printf '\n**%s run(s) across %s branch(es).**\n\n' \
      "$run_count" "$branch_count"
    printf 'Follow the [incident-class section of the Scheduled Scan Alert Gap runbook](https://github.com/%s/blob/main/runbooks/scheduled-scan-alert-gap/incident-class.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows): verify the burst signature, corroborate against sibling repositories before assuming a repo-local cause, and do not change any `.github/workflows/` file in response to a sibling-correlated burst.\n\n' "$REPOSITORY"
    printf -- '---\n'
    printf '*This issue was automatically created by the startup-failure patrol workflow.*\n'
    ;;
  check-liveness)
    # The never-started-class leg (issue #1169). The watch table is
    # workflow-file:display-name:period_hours:grace_hours, one
    # scheduled workflow per line.
    # Periods are the cron intervals of the eight scheduled workflows
    # (verified on main at the time this landed: stale 00:00,
    # auto-qa 06:00, registry-drift 07:00, render-smoke 08:00, patrol
    # 08:13 daily; fuzz Mon 03:00, codeql Mon 04:00, scorecard Mon
    # 06:00 weekly). The grace (36h on a 24h period, 36h on a 168h
    # period, the kubestellar-mcp#1432 constants) absorbs a single
    # missed, delayed or skipped run: a daily workflow pages only once
    # its newest run is >60h old, a weekly one once >204h old.
    # Workflows triggered only by push/pull_request (Python Unit
    # Tests, TypeScript Unit Tests, the validators) are deliberately
    # absent: they have no cron period to be late against.
    # NOTE: this patrol watches ITSELF here. A workflow_run arm could
    # never do that for itself (the #970/#981 self-reference lesson),
    # but a scheduled query against the Actions API has no such
    # constraint - if the patrol stops running, its own entry in this
    # table goes late from whatever run DOES execute (the liveness job
    # rides the same workflow, so this row is the belt to that job's
    # braces; the runbook names the manual command as the final
    # fallback).
    require REPOSITORY
    gh_bin="${GH:-gh}"
    # The watch table is workflow-file:display-name:period:grace. The
    # runs API's workflow endpoint takes a workflow ID or FILE NAME,
    # not the display name (a name-based path 404s, verified live), so
    # the file is the key and the display name is what the output
    # shows a human - the name is what the Actions tab, the watch
    # lists and the runbook all use.
    WATCHED_SCHED='stale.yml:Stale Issues:24:36
marketplace-auto-qa.yml:Marketplace Auto-QA:24:36
console-registry-drift.yml:Console Registry Drift Check:24:36
console-render-smoke.yml:Console Render Smoke Test:24:36
startup-failure-patrol.yml:Startup Failure Patrol:24:36
fuzz.yml:JSON Fuzzing:168:36
codeql.yml:CodeQL Analysis:168:36
scorecard.yml:OpenSSF Scorecard:168:36'
    now_epoch="$(date -u -d "${NOW:-$(date -u '+%Y-%m-%dT%H:%M:%SZ')}" +%s 2>/dev/null)" \
      || now_epoch="$(date -u +%s)"
    late_count=0
    while IFS=':' read -r wf_file wf_name period_h grace_h; do
      [ -n "$wf_file" ] || continue
      # One query per watched workflow, newest-first, one run needed:
      # the newest run's created_at is the liveness signal. A failed
      # query is fatal (exit 1) for the same reason list-runs treats
      # it as fatal: a dead patrol must never report a false
      # all-clear, and here the all-clear IS the output.
      if ! newest_json="$("$gh_bin" api \
        "repos/${REPOSITORY}/actions/workflows/${wf_file}/runs?per_page=1" \
        --jq '.workflow_runs[0].created_at // empty' 2>&1)"; then
        echo "startup_failure_patrol.sh: check-liveness: gh api failed for workflow=${wf_file}: ${newest_json}" >&2
        exit 1
      fi
      # A workflow with zero runs ever is late by definition: it has
      # never executed, so nothing about it is live (the patrol itself
      # sat in this state between its landing and its first cron).
      if [ -z "$newest_json" ]; then
        if [ "$late_count" -eq 0 ]; then
          print_liveness_header
        fi
        printf -- '- `%s` (`%s`): **no runs found** (never executed; expected only between its landing and its first cron)\n' "$wf_name" "$wf_file"
        late_count=$((late_count + 1))
        continue
      fi
      newest_epoch="$(date -u -d "$newest_json" +%s 2>/dev/null)" || continue
      age_h=$(( (now_epoch - newest_epoch) / 3600 ))
      limit_h=$(( period_h + grace_h ))
      if [ "$age_h" -ge "$limit_h" ]; then
        if [ "$late_count" -eq 0 ]; then
          print_liveness_header
        fi
        printf -- '- `%s` (`%s`): newest run %s is %sh old (limit %sh = %sh period + %sh grace)\n' \
          "$wf_name" "$wf_file" "$newest_json" "$age_h" "$limit_h" "$period_h" "$grace_h"
        late_count=$((late_count + 1))
      fi
    done <<EOF3
$WATCHED_SCHED
EOF3
    ;;
  check-issue-urls)
    # The stale-tracker leg (issue #1202). Selects the help-wanted
    # entries from registry.json (the entries whose Contribute button
    # the console UI renders - MarketplaceCard.tsx:171 and
    # MarketplaceRow.tsx:78 open item.issueUrl directly) and queries
    # each entry's issueUrl target state. Registry parsing uses
    # python3 (the runner image the patrol workflow uses ships it;
    # the repo's own validator and unit tests are python3) because
    # JSON in bash is error-prone and the registry is the data of
    # record: an unparsable registry is fatal (exit 1), never a
    # silent zero-entry pass. The status filter is the #1121 ruling:
    # "available" entries with closed issueUrls are documented
    # history, only "help-wanted" entries promise live work.
    require REPOSITORY
    gh_bin="${GH:-gh}"
    registry_path="${REGISTRY_PATH:-$REPO_ROOT_DIR/registry.json}"
    if [ ! -f "$registry_path" ]; then
      echo "startup_failure_patrol.sh: check-issue-urls: registry not found at $registry_path" >&2
      exit 1
    fi
    # One TSV line per help-wanted entry: id<TAB>issueUrl. Emitted
    # via python3's json module so the selection is exactly the
    # registry's own status field, not a regex over pretty-printed
    # JSON.
    if ! hw_entries="$(python3 - "$registry_path" <<'PYREG'
import json, sys
with open(sys.argv[1]) as f:
    registry = json.load(f)
entries = registry.get("presets", []) + registry.get("items", [])
for entry in entries:
    if entry.get("status") == "help-wanted" and entry.get("issueUrl"):
        print(entry['id'] + chr(9) + entry['issueUrl'])
PYREG
)"; then
      echo "startup_failure_patrol.sh: check-issue-urls: registry parse failed for $registry_path" >&2
      exit 1
    fi
    stale_count=0
    while IFS="$(printf '\t')" read -r entry_id issue_url; do
      [ -n "$entry_id" ] || continue
      # The issueUrl shape is pinned by
      # tests/test_registry_optional_field_invariants.py:
      # https://github.com/kubestellar/<repo>/issues/<n>. Extract
      # <repo>/<n> and query that issue's state.
      api_path="$(printf '%s' "$issue_url" | sed -n 's|^https://github.com/kubestellar/\([^/]*\)/issues/\([0-9][0-9]*\)$|repos/kubestellar/\1/issues/\2|p')"
      if [ -z "$api_path" ]; then
        echo "startup_failure_patrol.sh: check-issue-urls: entry ${entry_id} issueUrl is not the pinned kubestellar issues/<n> shape: ${issue_url}" >&2
        exit 1
      fi
      # One query per help-wanted entry. A failed query is fatal
      # (exit 1) for the same reason every other mode treats it as
      # fatal: a dead check must never report a false all-clear.
      if ! issue_state="$("$gh_bin" api "$api_path" --jq '.state' 2>&1)"; then
        echo "startup_failure_patrol.sh: check-issue-urls: gh api failed for ${entry_id} (${api_path}): ${issue_state}" >&2
        exit 1
      fi
      if [ "$issue_state" != "open" ]; then
        if [ "$stale_count" -eq 0 ]; then
          print_tracker_header
        fi
        # entry_id is escaped: the registry is a PR-editable file and this
        # mode itself asserts no id charset (the validator's _SAFE_ID_RE
        # runs in a different workflow), so a hostile id must render as
        # literal characters, not break out of the inline-code span or
        # plant live link syntax in the auto-filed issue - the same
        # md_escape_field rule patrol-body's workflow-name and branch
        # cells already apply. issue_url is shape-pinned to
        # kubestellar/<repo>/issues/<n> above (off-shape exits 1), and
        # issue_state is the API's fixed open/closed vocabulary, so
        # neither needs escaping.
        printf -- '- registry entry `%s` points at %s, which is **%s** - the Contribute button for this entry dead-ends at a closed tracker\n' \
          "$(md_escape_field "$entry_id")" "$issue_url" "$issue_state"
        stale_count=$((stale_count + 1))
      fi
    done <<EOF4
$hw_entries
EOF4
    ;;
  select-tracker)
    # The dedup-selection leg (issue #1245): the search-then-reduce
    # block the four alerting workflow sites each pasted inline (this
    # workflow's burst + liveness jobs, workflow-failure-issue.yml's
    # open-issue + close-on-recovery jobs), extracted once so the
    # copies cannot drift again - they already did, between the two
    # commits of the same PR (#1244): the patrol variants' warning
    # cited the runbook on tracker flaps, the monitor variants' did
    # not. The tap's #577/#912 lineage proved this exact shape
    # (centralize the dedup into one tested script mode; a later
    # one-mode hardening becomes a one-line change instead of a
    # four-site hunt).
    require REPOSITORY
    require SEARCH_TITLE
    gh_bin="${GH:-gh}"
    label="${LABEL:-workflow-failure}"
    # The reduce-to-one contract (#1243, the 2026-12-08 #1192/#1238
    # flap lesson): the selection is ONE number (the lowest, i.e. the
    # oldest open tracker), because a same-titled pair reaching a
    # comment/close step breaks its single-issue assumption. A
    # multi-match is an observable state, not a dedup error, so the
    # jq emits a [number, warning] pair and the warning lands in the
    # run log (stderr) naming every match and pointing at the runbook
    # section on tracker flaps. 2>&1 inside the command substitution
    # captures a failed query's error text; a failure is fatal (exit
    # 1) - a dead dedup must never read as no-open-issue.
    if ! matches="$("$gh_bin" issue list \
      --repo "$REPOSITORY" \
      --state open \
      --label "$label" \
      --search "in:title \"${SEARCH_TITLE}\"" \
      --json number,title \
      --jq '[.[] | select(.title == env.SEARCH_TITLE) | .number] | if length > 1 then [ (sort | .[0]), ("::warning::title dedup matched " + (length | tostring) + " open issues (" + (sort | map(tostring) | join(", ")) + "); acting on the oldest only - see runbooks/scheduled-scan-alert-gap/README.md on tracker flaps") ] elif length == 1 then [ .[0] ] else [] end' 2>&1)"; then
      echo "startup_failure_patrol.sh: select-tracker: gh issue list failed for repo=${REPOSITORY} title=\"${SEARCH_TITLE}\": ${matches}" >&2
      exit 1
    fi
    # Split the [number, warning] pair: the warning goes to stderr
    # (the run log), only the number to stdout, so the caller's
    # single-number assumption cannot be broken by output mixing.
    existing="$(printf '%s\n' "$matches" | jq -r 'if type == "array" then (if length == 2 then .[1], (.[0] | tostring) elif length == 1 then (.[0] | tostring) else empty end) else . end' || true)"
    if grep -q '^::warning::' <<< "$existing"; then
      printf '%s\n' "$existing" | sed -n 's/^::warning:://p' >&2
      existing="$(printf '%s\n' "$existing" | grep -v '^::warning::')"
    fi
    if [ -n "$existing" ]; then
      printf '%s\n' "$existing"
    fi
    ;;
  clean-window-body)
    # The resolution half of the burst tracker's close condition (the
    # console-kb spec 8 port): every burst step above is gated on
    # run_count != '0', so on a clean window the open tracker would
    # otherwise wait forever for the all-clear its own close condition
    # names. The heading must stay byte-identical to
    # CLEAN_WINDOW_HEADING: it is the only evidence the close audit
    # below accepts. The mode deliberately does not close the issue -
    # ending an incident stays a human act, so a maintainer closes the
    # tracker with this comment as the evidence.
    require REPOSITORY
    printf '%s\n' "$CLEAN_WINDOW_HEADING"
    printf '\n'
    printf 'The scheduled Actions-API patrol found **zero** `pull_request_target` workflow runs that concluded `startup_failure` in the last %s hours.\n\n' "$lookback_hours"
    printf '| Detail | Value |\n'
    printf '|--------|-------|\n'
    printf '| **Repository** | `%s` |\n' "$REPOSITORY"
    printf '| **Clean window reported** | %s |\n' "$now"
    if [ -n "${PATROL_RUN_URL:-}" ]; then
      printf '| **Patrol run** | %s |\n' "$PATROL_RUN_URL"
    fi
    printf '\n'
    printf 'This is the close condition this issue was waiting on: the tracker stays open until the burst clears **and** a patrol window reports a clean pass, and this run'"'"'s %s-hour lookback found no in-class run. Both halves now hold.\n\n' "$lookback_hours"
    printf 'A maintainer can close this issue with this comment as the evidence (the patrol deliberately does not close it itself, so ending an incident stays a human act). If the burst recurs, the patrol files or comments on this issue again within its next %s-hour window.\n\n' "$lookback_hours"
    printf 'Follow the [incident-class section of the Scheduled Scan Alert Gap runbook](https://github.com/%s/blob/main/runbooks/scheduled-scan-alert-gap/incident-class.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows) for the full close discipline.\n\n' "$REPOSITORY"
    printf -- '---\n'
    printf '*This comment was automatically created by the startup-failure patrol workflow.*\n'
    ;;
  patrol-summary)
    # The structured outcome record (the console-kb spec 8 port), keyed
    # on PATROL_STATUS not the count alone: the count cannot
    # distinguish a clean window from a dead query, and keying on the
    # count is exactly how a failed query reads as clean. The record is
    # emitted first (so a failure is still grep-able), then the exit
    # status carries it to the job conclusion for an if: always() step.
    require REPOSITORY
    require PATROL_STATUS
    require RUN_COUNT
    status="${PATROL_STATUS}"
    case "$status" in
      pass|burst) level='info' ;;
      query_error) level='error' ;;
      *) level='error'; status='query_error' ;;
    esac
    # The stuck window's legs (issue #1317, the console #25736 class):
    # one patrol run measures TWO windows, so the record must describe
    # both. Absent means the literal "unknown", never "clean"/"0": a
    # future workflow edit that drops the stuck env bindings must not
    # silently convert every patrol run into an all-clear for the stuck
    # class (the absent-measurement rule the console sibling landed).
    # A bound value outside the vocabulary is query_error, never pass -
    # the same arm the burst status takes above.
    stuck_status="${STUCK_STATUS:-unknown}"
    case "$stuck_status" in
      clean|stuck) ;;
      query_error) level='error' ;;
      unknown) ;;
      *) stuck_status='query_error'; level='error' ;;
    esac
    if [ "$stuck_status" = "query_error" ]; then
      level='error'
    fi
    stuck_run_count="${STUCK_RUN_COUNT:-unknown}"
    # The stuck arm's action leg (issue #1335, the console #25766
    # class): the burst arm's PATROL_ACTION cannot speak for the stuck
    # arm, whose steps write no action, so a run that detected a
    # zombie and filed or commented on the stuck tracker recorded
    # action "none" one second after doing it - the run's own filing
    # invisible in the one grep-able outcome line. STUCK_ACTION names
    # what the stuck arm's own branch did. Unset or empty means no
    # stuck action was bound in this run's wiring and the record
    # carries "unknown" - never "none" - so an absent binding cannot
    # read as a measured did-nothing (the same absent-measurement
    # polarity the other stuck legs carry). A bound value outside the
    # vocabulary is query_error, the same refusal arm every status leg
    # carries: a typo'd workflow binding fails the step instead of
    # emitting a record nothing can interpret.
    stuck_action="${STUCK_ACTION:-unknown}"
    case "$stuck_action" in
      none|issue|comment|unknown) ;;
      *) stuck_action='query_error'; level='error' ;;
    esac
    if [ "$stuck_action" = "query_error" ]; then
      level='error'
    fi
    # The status/action pair coherence (issue #1335's option-A gate,
    # the mcp #1595 shape): a measured stuck_status pins what its
    # arm's action leg may say, because the workflow writes
    # stuck_action on the exit path its measurement selected - a
    # clean window only reaches the branch that filed nothing
    # (none), and a stuck window always reaches a filing branch
    # (never none: the arm that measured a stuck window and did
    # nothing about it is the invisible-action shape this record
    # exists to prevent). An unknown status keeps any action (the
    # unbound-measurement case the fallback arms deliver), the same
    # one-sided rule every fallback leg carries. A query_error
    # status (the dead-query arm the workflow's outcome mapping
    # produces) pairs with unknown or query_error, never with a
    # measured action: the dead query cannot have filed. The refusal
    # lands after the record is emitted (the same emit-first contract
    # the other refusal arms carry), so the rejected pair stays
    # grep-able.
    # The run-wide action leg's vocabulary guard (the fold on #1375,
    # the kb #4238 class port): the burst arm's steps write
    # none/comment/issue/clean_window, and a bound value outside that
    # set is a typo'd workflow binding - query_error, level error, exit
    # 1 after the record is emitted (the same refusal arm every status
    # leg carries). Unset stays unknown, never a refusal.
    action="$(validate_action_leg PATROL_ACTION "$PATROL_ACTION_VOCABULARY")"
    if [ "$action" = "query_error" ]; then
      level='error'
    fi
    printf 'STARTUP_FAILURE_PATROL_SUMMARY: {"level":"%s","status":"%s","run_count":"%s","stuck_status":"%s","stuck_run_count":"%s","stuck_action":"%s","lookback_hours":"%s","action":"%s","repository":"%s"}\n' \
      "$level" "$status" "$(json_escape "$RUN_COUNT")" \
      "$(json_escape "$stuck_status")" "$(json_escape "$stuck_run_count")" \
      "$(json_escape "$stuck_action")" \
      "$(json_escape "$lookback_hours")" "$(json_escape "$action")" \
      "$(json_escape "$REPOSITORY")"
    summary_table="## Startup Failure Patrol

| Metric | Value |
|--------|-------|
| Status | ${status} |
| Runs in window | ${RUN_COUNT} |
| Stuck-queued status | ${stuck_status} |
| Runs stuck queued | ${stuck_run_count} |
| Stuck arm action | ${stuck_action} |
| Lookback (h) | ${lookback_hours} |
| Action | ${action} |"
    write_step_summary "$summary_table"
    # The pair-coherence refusals (the arms the comment block above
    # the record describes): each fires only when its measurement leg
    # is bound, so an unknown status or action never trips one. They
    # run before the bare status/action query_error exits so the
    # refusal message names the broken pair, not only the dead leg.
    if [ "$stuck_status" = "clean" ] && [ "$stuck_action" != "unknown" ] && [ "$stuck_action" != "none" ]; then
      echo "startup_failure_patrol.sh: patrol-summary: a clean STUCK_STATUS requires STUCK_ACTION none or unknown (got '${stuck_action}')" >&2
      exit 1
    fi
    if [ "$stuck_status" = "stuck" ] && [ "$stuck_action" = "none" ]; then
      echo "startup_failure_patrol.sh: patrol-summary: a stuck STUCK_STATUS requires a filing STUCK_ACTION, not none (got '${stuck_action}')" >&2
      exit 1
    fi
    if [ "$stuck_status" = "query_error" ] && [ "$stuck_action" != "unknown" ] && [ "$stuck_action" != "query_error" ]; then
      echo "startup_failure_patrol.sh: patrol-summary: a query_error STUCK_STATUS requires STUCK_ACTION unknown or query_error, never a measured action (got '${stuck_action}')" >&2
      exit 1
    fi
    # The run-wide status/action pair coherence (the fold on #1375,
    # the kb #4238 class port, keyed on the burst arm's own step
    # gating the same way the stuck pairs above key on the stuck
    # step's): a clean window only reaches the two clean-window
    # branches (clean_window when an open tracker was resolved, none
    # when no tracker was open), a burst window only reaches the
    # filing branches (comment on the existing tracker, issue for a
    # new one - there is no third branch, so a burst recorded as none
    # is the invisible-filing shape #1335 filed), and a dead list
    # query cannot have filed. An unknown action keeps every status -
    # the one-sided rule the stuck pairs carry, so a by-hand run that
    # binds nothing is never refused.
    if [ "$status" = "pass" ] && [ "$action" != "unknown" ] && [ "$action" != "none" ] && [ "$action" != "clean_window" ]; then
      echo "startup_failure_patrol.sh: patrol-summary: a pass status requires PATROL_ACTION none, clean_window or unknown (got '${action}')" >&2
      exit 1
    fi
    if [ "$status" = "burst" ] && [ "$action" = "none" ]; then
      echo "startup_failure_patrol.sh: patrol-summary: a burst status requires a filing PATROL_ACTION, not none (got '${action}')" >&2
      exit 1
    fi
    if [ "$status" = "query_error" ] && [ "$action" != "unknown" ] && [ "$action" != "query_error" ]; then
      echo "startup_failure_patrol.sh: patrol-summary: a query_error status requires PATROL_ACTION unknown or query_error, never a measured action (got '${action}')" >&2
      exit 1
    fi
    if [ "$status" != "pass" ] && [ "$status" != "burst" ]; then
      exit 1
    fi
    if [ "$stuck_status" = "query_error" ]; then
      exit 1
    fi
    if [ "$stuck_action" = "query_error" ]; then
      exit 1
    fi
    if [ "$action" = "query_error" ]; then
      exit 1
    fi
    ;;
  liveness-summary)
    # The structured outcome record for the liveness job (issue
    # #1281), keyed on LIVENESS_STATUS not the late count alone: the
    # count cannot distinguish a clean window from a dead query, and
    # keying on the count is exactly how a failed query reads as
    # clean. The record is emitted first (so a failure is still
    # grep-able), then the exit status carries it to the job
    # conclusion for an if: always() step - the same contract
    # patrol-summary holds for the patrol job. "late" exits 0: a late
    # workflow is the mode's detected state (the alarm branch belongs
    # to the workflow's issue/comment steps), not a liveness-job
    # failure, the same way a burst marks the incident in
    # patrol-summary rather than redding the patrol.
    require REPOSITORY
    require LIVENESS_STATUS
    require LATE_COUNT
    status="${LIVENESS_STATUS}"
    case "$status" in
      pass|late) level='info' ;;
      query_error) level='error' ;;
      *) level='error'; status='query_error' ;;
    esac
    # The action leg's vocabulary guard (the fold on #1375, the kb
    # #4238 class port): the liveness job's steps write
    # none/comment/issue, and a bound value outside that set is a
    # typo'd workflow binding - query_error, level error, exit 1
    # after the record is emitted. Unset stays unknown.
    action="$(validate_action_leg LIVENESS_ACTION "$LIVENESS_ACTION_VOCABULARY")"
    if [ "$action" = "query_error" ]; then
      level='error'
    fi
    printf 'SCHEDULED_LIVENESS_SUMMARY: {"level":"%s","status":"%s","late_count":"%s","action":"%s","repository":"%s"}\n' \
      "$level" "$status" "$(json_escape "$LATE_COUNT")" \
      "$(json_escape "$action")" "$(json_escape "$REPOSITORY")"
    summary_table="## Scheduled Workflow Liveness

| Metric | Value |
|--------|-------|
| Status | ${status} |
| Late workflows | ${LATE_COUNT} |
| Action | ${action} |"
    write_step_summary "$summary_table"
    # The status/action pair coherence (the fold on #1375), keyed on
    # the liveness job's own step gating: the clean branch writes
    # LIVENESS_ACTION=none, only a late window reaches the two filing
    # branches (comment on the existing tracker, issue for a new one),
    # and the dead query cannot have filed. An unknown action keeps
    # every status (the one-sided rule; by-hand runs never refused).
    # The refusals run before the bare status exits so each names its
    # pair, the same emit-first contract patrol-summary's carry.
    if [ "$status" = "pass" ] && [ "$action" != "unknown" ] && [ "$action" != "none" ]; then
      echo "startup_failure_patrol.sh: liveness-summary: a pass LIVENESS_STATUS requires LIVENESS_ACTION none or unknown (got '${action}')" >&2
      exit 1
    fi
    if [ "$status" = "late" ] && [ "$action" = "none" ]; then
      echo "startup_failure_patrol.sh: liveness-summary: a late LIVENESS_STATUS requires a filing LIVENESS_ACTION, not none (got '${action}')" >&2
      exit 1
    fi
    if [ "$status" = "query_error" ] && [ "$action" != "unknown" ] && [ "$action" != "query_error" ]; then
      echo "startup_failure_patrol.sh: liveness-summary: a query_error LIVENESS_STATUS requires LIVENESS_ACTION unknown or query_error, never a measured action (got '${action}')" >&2
      exit 1
    fi
    if [ "$status" != "pass" ] && [ "$status" != "late" ]; then
      exit 1
    fi
    if [ "$action" = "query_error" ]; then
      exit 1
    fi
    ;;
  funnel-summary)
    # The structured outcome record for the funnel job (issue #1287's
    # script half, the liveness-summary shape), keyed on FUNNEL_STATUS
    # not the stale count alone: the count cannot distinguish a clean
    # window from a dead query, and keying on the count is exactly how
    # a failed query reads as clean. The record is emitted first (so a
    # failure is still grep-able), then the exit status carries it to
    # the job conclusion for an if: always() step - the same contract
    # patrol-summary holds for the patrol job and liveness-summary for
    # the liveness job. "stale" exits 0: a stale help-wanted tracker is
    # the mode's detected state (the alarm branch belongs to the
    # workflow's issue/comment steps, the same distinction
    # patrol-summary draws for burst and liveness-summary for late),
    # not a funnel-job failure.
    require REPOSITORY
    require FUNNEL_STATUS
    require STALE_COUNT
    status="${FUNNEL_STATUS}"
    case "$status" in
      pass|stale) level='info' ;;
      query_error) level='error' ;;
      *) level='error'; status='query_error' ;;
    esac
    # The action leg's vocabulary guard (the fold on #1375, the kb
    # #4238 class port): the funnel job's filing steps write
    # comment/issue, and `none` is the clean-branch write whose
    # workflow half is spec'd on #1375 for a workflows-capable lane -
    # the vocabulary ships it ahead of the write, so the day the
    # FUNNEL_ACTION=none line lands the guard already accepts it. A
    # bound value outside the set is a typo'd binding: query_error,
    # level error, exit 1 after the record is emitted. Unset stays
    # unknown - which is the funnel leg's LIVE clean-window reading
    # until the workflow half lands (the check step's stale=false
    # branch writes no action), so the coherence rule below accepts
    # pass+unknown rather than refusing the honest absent-measurement
    # reading.
    action="$(validate_action_leg FUNNEL_ACTION "$FUNNEL_ACTION_VOCABULARY")"
    if [ "$action" = "query_error" ]; then
      level='error'
    fi
    printf 'FUNNEL_SUMMARY: {"level":"%s","status":"%s","stale_count":"%s","action":"%s","repository":"%s"}\n' \
      "$level" "$status" "$(json_escape "$STALE_COUNT")" \
      "$(json_escape "$action")" "$(json_escape "$REPOSITORY")"
    summary_table="## Marketplace Contribute Funnel

| Metric | Value |
|--------|-------|
| Status | ${status} |
| Stale trackers | ${STALE_COUNT} |
| Action | ${action} |"
    write_step_summary "$summary_table"
    # The status/action pair coherence (the fold on #1375), keyed on
    # the funnel job's own step gating: only a stale window reaches
    # the two filing branches (comment on the existing tracker, issue
    # for a new one), and the dead query cannot have filed. A pass
    # window accepts none (the spec'd clean-branch write) AND unknown
    # (the live wiring state until the workflow half lands) - both
    # honest readings for a measured-clean window. An unknown action
    # keeps every status (the one-sided rule).
    if [ "$status" = "pass" ] && [ "$action" != "unknown" ] && [ "$action" != "none" ]; then
      echo "startup_failure_patrol.sh: funnel-summary: a pass FUNNEL_STATUS requires FUNNEL_ACTION none or unknown (got '${action}')" >&2
      exit 1
    fi
    if [ "$status" = "stale" ] && [ "$action" = "none" ]; then
      echo "startup_failure_patrol.sh: funnel-summary: a stale FUNNEL_STATUS requires a filing FUNNEL_ACTION, not none (got '${action}')" >&2
      exit 1
    fi
    if [ "$status" = "query_error" ] && [ "$action" != "unknown" ] && [ "$action" != "query_error" ]; then
      echo "startup_failure_patrol.sh: funnel-summary: a query_error FUNNEL_STATUS requires FUNNEL_ACTION unknown or query_error, never a measured action (got '${action}')" >&2
      exit 1
    fi
    if [ "$status" != "pass" ] && [ "$status" != "stale" ]; then
      exit 1
    fi
    if [ "$action" = "query_error" ]; then
      exit 1
    fi
    ;;
  audit-tracker-closes)
    # The post-hoc observer of the tracker's close contract (the
    # console-kb spec 9 port): a closed burst-tracking issue is
    # compliant only when its comment timeline carries the
    # clean-window all-clear. The listing is walked to its end with a
    # loud page cap (the #1248 polarity rule: a truncated read must
    # never read as a complete, clean audit), and a per-tracker
    # comment page that comes back full is refused the same way
    # (console-kb #4118/#4119: a possibly-truncated timeline is never
    # judged). Historical violations are reported and exit 0 -
    # recorded facts, not gate regressions; only a failed query (or a
    # possibly-truncated read) exits 1.
    require REPOSITORY
    gh_bin="${GH:-gh}"
    LISTING_PAGE_SIZE=100
    LISTING_PAGE_CAP=50
    # Per-tracker comment read page size (console-kb #4118's contract,
    # applied to this port): a page that comes back exactly full can
    # hold more comments past page 1, and the all-clear the
    # classification keys on can be among them, so a possibly
    # truncated timeline is never judged - it fails loudly below
    # instead, the same truncation-polarity rule the listing walk's
    # cap carries. Measured 2026-12-08 on this repository's closed
    # tracker chain: 13/6/17 comments, far below the page size.
    COMMENTS_PAGE_SIZE=100
    trackers_found=0
    violations=0
    page=1
    audit_records=""
    while [ "$page" -le "$LISTING_PAGE_CAP" ]; do
      # Server-side projection (#1248's shape applied to the audit's
      # own read): the raw closed-issue listing page is over 1 MiB for
      # 100 items, so only the fields the audit consumes cross the
      # pipe. closed_by.type is the evidence-class discriminator below
      # (the #1262 finding): the burst can end with the tracker ALREADY
      # closed by a human's root-cause fix (owner policy 28093 closed
      # #1238 at 15:40:07Z on 2026-12-09, 16 hours before the first
      # clean patrol window could possibly report), and such a close
      # has no all-clear comment to find - the all-clear the workflow
      # renders only after the close. 2>&1 inside the substitution
      # captures the error text; a failed query is fatal so a dead
      # query can never read as a clean audit.
      if ! page_json="$("$gh_bin" api \
        "repos/${REPOSITORY}/issues?state=closed&per_page=${LISTING_PAGE_SIZE}&page=${page}" \
        --jq 'map({number, title, closed_at, state, closer: (.closed_by.type // "unknown")})' 2>&1)"; then
        echo "startup_failure_patrol.sh: audit-tracker-closes: gh api failed for repo=${REPOSITORY} page=${page}: ${page_json}" >&2
        exit 1
      fi
      # Select this page's closed burst trackers by the exact title
      # (the same dedup key select-tracker searches for). A failed
      # parse of the projected JSON is fatal for the same reason as a
      # failed query.
      # The listing query already filters state=closed, so the
      # projection needs only the fields the classification reads;
      # carrying .state through here made shellcheck flag the read
      # variable as unused (SC2034, the standalone-scripts lint that
      # landed with the shellcheck gate proposal on this class).
      page_trackers="$(printf '%s\n' "$page_json" | jq -r --arg title "$BURST_TRACKER_TITLE" \
        '.[] | select(.title == $title) | [.number, (.closed_at // ""), (.closer // "unknown")] | @tsv' 2>&1)" || {
        echo "startup_failure_patrol.sh: audit-tracker-closes: listing parse failed for page=${page}: ${page_trackers}" >&2
        exit 1
      }
      while IFS="$(printf '\t')" read -r tracker_number closed_at tracker_closer; do
        [ -n "$tracker_number" ] || continue
        trackers_found=$((trackers_found + 1))
        # The tracker's comment timeline, projected to body+created_at
        # (the two fields the classification reads).
        if ! comments_json="$("$gh_bin" api \
          "repos/${REPOSITORY}/issues/${tracker_number}/comments?per_page=${COMMENTS_PAGE_SIZE}" \
          --jq 'map({body, created_at})' 2>&1)"; then
          echo "startup_failure_patrol.sh: audit-tracker-closes: gh api failed for issue=${tracker_number}: ${comments_json}" >&2
          exit 1
        fi
        # The full-page refusal the console-kb source landed as #4119
        # over its #4118 finding: a comment page that returns exactly
        # COMMENTS_PAGE_SIZE items may hold the all-clear past page 1,
        # so the audit refuses to judge it rather than reporting a
        # compliant close as a VIOLATION (or vice versa) on a read it
        # cannot see the end of. A short page audits as below.
        comments_count="$(printf '%s\n' "$comments_json" | jq 'length' 2>&1)" || {
          echo "startup_failure_patrol.sh: audit-tracker-closes: comments count parse failed for issue=${tracker_number}: ${comments_count}" >&2
          exit 1
        }
        if [ "$comments_count" -ge "$COMMENTS_PAGE_SIZE" ]; then
          echo "startup_failure_patrol.sh: audit-tracker-closes: comment timeline for #${tracker_number} possibly truncated: the page returned exactly ${COMMENTS_PAGE_SIZE} comments, so the timeline may hold more past page 1 and the all-clear can be among them; walk the timeline by hand (or raise COMMENTS_PAGE_SIZE) before judging this close (#4118's contract, the console-kb #4119 shape)" >&2
          exit 1
        fi
        # Classification, two evidence classes. The all-clear class
        # (bot-closed trackers): only a comment whose body STARTS with
        # the clean-window heading (after leading whitespace) counts
        # as the all-clear - prose describing the close condition, the
        # shape every collateral close's reopen comment took, does
        # not. The all-clear is not time-ordered against the close:
        # the contract is "closed WITH that comment as the evidence",
        # so an all-clear present on the timeline is the evidence
        # regardless of which second each event landed in. Leading
        # whitespace is trimmed with the same regex console-kb's
        # replace(/^\\s+/) trim uses, so a re-pasted all-clear body
        # still counts without letting other prefixes through.
        # The human-close class (#1262): a tracker closed by a User
        # needs no all-clear - the patrol deliberately never closes
        # the tracker itself ("ending an incident stays a human act"),
        # so a human close IS the contract's evidence, the same trust
        # the all-clear grants the bot close. Without this arm the
        # audit flagged #1238's owner-close (the repo's first
        # root-cause-fix close, verified by run 48338932490) as a
        # VIOLATION forever: the all-clear it waited for can only
        # arrive on the first clean patrol window AFTER the close,
        # which the closed tracker's select-tracker search (open
        # issues only) then can no longer find. Bot closes keep the
        # all-clear requirement unchanged: every collateral close in
        # the #1171/#1185/#1192 chain was a bot close, and that is
        # the class the audit exists to catch.
        if [ "$tracker_closer" = "User" ]; then
          audit_records="${audit_records}burst-tracker close audit: #${tracker_number} closed ${closed_at}: OK - closed by a human (the patrol never closes the tracker itself, so a human close is its own evidence; the all-clear requirement applies to bot closes)
"
        elif ! compliant="$(printf '%s\n' "$comments_json" | jq -r --arg heading "$CLEAN_WINDOW_HEADING" \
          '[.[] | select(((.body // "") | sub("^\\s+"; "") | startswith($heading)))] | if any then "true" else "false" end' 2>&1)"; then
          echo "startup_failure_patrol.sh: audit-tracker-closes: comments parse failed for issue=${tracker_number}: ${compliant}" >&2
          exit 1
        elif [ "$compliant" = "true" ]; then
          audit_records="${audit_records}burst-tracker close audit: #${tracker_number} closed ${closed_at}: OK - clean-window all-clear present on the timeline
"
        else
          violations=$((violations + 1))
          audit_records="${audit_records}burst-tracker close audit: #${tracker_number} closed ${closed_at}: VIOLATION - closed by ${tracker_closer} with no clean-window all-clear comment on its timeline (the patrol's clean-window-body mode is the only evidence a bot close can offer; a human close needs none)
"
        fi
      done <<EOF5
$page_trackers
EOF5
      # A short page is the listing's end; a full page at the cap is a
      # truncated read and must fail loudly, never audit as clean.
      # An unparsable page count is fatal for the same reason as a
      # failed query: reading it as a short page would audit a
      # truncated listing as complete.
      if ! page_count="$(printf '%s\n' "$page_json" | jq 'length' 2>&1)"; then
        echo "startup_failure_patrol.sh: audit-tracker-closes: page count parse failed for page=${page}: ${page_count}" >&2
        exit 1
      fi
      if [ "$page_count" -lt "$LISTING_PAGE_SIZE" ]; then
        break
      fi
      if [ "$page" -ge "$LISTING_PAGE_CAP" ]; then
        echo "startup_failure_patrol.sh: audit-tracker-closes: closed-issue listing for ${REPOSITORY} still full at page ${page} (> $(( (LISTING_PAGE_CAP - 1) * LISTING_PAGE_SIZE )) items); refusing to audit a truncated read" >&2
        exit 1
      fi
      page=$((page + 1))
    done
    if [ "$trackers_found" -eq 0 ]; then
      printf 'burst-tracker close audit: no closed %s issues found\n' "$BURST_TRACKER_TITLE"
    fi
    printf '%s' "$audit_records"
    # The breach leg (issue #1365, the #1334 badge-ratchet shape): the
    # two standing violations are settled war debt - finally-closed
    # bot closes whose all-clear can never arrive - so a bare count
    # cannot distinguish the recorded debt from a NEW collateral
    # close, the one event the mode exists to catch. The committed
    # baseline carries the settled census; the breach is the excess
    # over it. The verdict lines above are unchanged (every close
    # stays a recorded fact); only the summary record and the table
    # learn the baseline/breach split. An unparsable baseline is the
    # malformed-BADGE_RATCHET_BASELINE refusal shape: a broken
    # comparison must not read as an at-baseline pass.
    audit_baseline="${AUDIT_BASELINE_VIOLATIONS:-$AUDIT_BASELINE_VIOLATIONS_DEFAULT}"
    case "$audit_baseline" in
      ''|*[!0-9]*)
        echo "startup_failure_patrol.sh: audit-tracker-closes: AUDIT_BASELINE_VIOLATIONS must be a non-negative integer (got '${audit_baseline}')" >&2
        exit 1
        ;;
    esac
    if [ "$violations" -gt "$audit_baseline" ]; then
      audit_breach=$((violations - audit_baseline))
    else
      audit_breach=0
    fi
    if [ "$violations" -gt 0 ]; then
      audit_status='violations'
    else
      audit_status='pass'
    fi
    # A fresh breach is the detected state, not a job failure (the
    # audit's exit-0-on-violations contract, the tap's #897 ruling
    # kept by this port), but it carries the error level so the one
    # structured line every patrol run leaves can never read the war
    # debt and a new collateral close as the same signal.
    if [ "$audit_breach" -gt 0 ]; then
      audit_level='error'
    elif [ "$violations" -gt 0 ]; then
      audit_level='warn'
    else
      audit_level='info'
    fi
    printf 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"%s","status":"%s","trackers":%s,"violations":%s,"baseline":%s,"breach":%s}\n' \
      "$audit_level" "$audit_status" "$trackers_found" "$violations" "$audit_baseline" "$audit_breach"
    audit_table="## Burst Tracker Close Audit

| Metric | Value |
|--------|-------|
| Status | ${audit_status} |
| Closed trackers audited | ${trackers_found} |
| Contract violations | ${violations} |
| Settled-violation baseline | ${audit_baseline} |
| New violations (breach) | ${audit_breach} |"
    write_step_summary "$audit_table"
    ;;
  stuck-queued-count)
    # The stuck-run observer (issue #1308, the run-that-never-starts
    # class, the port of kubestellar/homebrew-tap PR #973 and
    # kubestellar-mcp PR #1552): counts this repository's workflow
    # runs that are STILL `queued` older than STUCK_THRESHOLD_HOURS.
    # No existing detector can see this class - the monitor and
    # watcher fire on completed events, list-runs reads runs that
    # CONCLUDED startup_failure, and check-liveness reads each watched
    # workflow's newest run's created_at, which a zombie queued run
    # UPDATES - so a run that never starts has no conclusion, no jobs
    # and no events anywhere a detector reads. The threshold window
    # is stated once, server-side, in the `created=*..<before>`
    # parameter (the same single-source-of-truth shape list-runs
    # uses), so a young run legitimately waiting in queue is excluded
    # by the API, not by a client-side filter that could drift from
    # the query.
    require REPOSITORY
    # A non-numeric STUCK_THRESHOLD_HOURS would make `date -u -d`
    # fail, the API would answer the empty window with
    # total_count: 0, and the mode would report a clean queue it
    # never checked - the exact false all-clear the exit-1 contract
    # exists to prevent (the malformed-POLICY_CUTOFF refusal, applied
    # here the same way).
    stuck_threshold_hours="${STUCK_THRESHOLD_HOURS:-6}"
    case "$stuck_threshold_hours" in
      ''|*[!0-9]*)
        echo "startup_failure_patrol.sh: STUCK_THRESHOLD_HOURS must be a positive integer (got '${stuck_threshold_hours}')" >&2
        exit 1
        ;;
    esac
    gh_bin="${GH:-gh}"
    stuck_before="$(date -u -d "${stuck_threshold_hours} hours ago" '+%Y-%m-%dT%H:%M:%SZ')"
    # A failed query is fatal: a dead query must never read as a
    # clean queue. gh's stderr goes to a scratch file, NOT into the
    # captured count, because gh can exit 0 while warning on stderr
    # and merging the streams would make the captured value
    # multi-line. The scratch file also keeps the failure diagnostic
    # exact: it shows gh's own error text.
    gh_stderr="$(mktemp)"
    trap 'rm -f "$gh_stderr"' EXIT
    if ! stuck_runs="$("$gh_bin" api \
      "repos/${REPOSITORY}/actions/runs?status=queued&created=*..${stuck_before}&per_page=1" \
      --jq '.total_count' 2>"$gh_stderr")"; then
      echo "startup_failure_patrol.sh: stuck-queued-count: gh api failed for repo=${REPOSITORY} status=queued window=*..${stuck_before}: $(cat "$gh_stderr")" >&2
      exit 1
    fi
    # gh warned but succeeded: keep the warning visible in the job log
    # while the stdout contract stays one clean line.
    if [ -s "$gh_stderr" ]; then
      cat "$gh_stderr" >&2
    fi
    # An unparsable response must not print as a count: total_count is
    # a JSON number, so anything non-numeric is a corrupt or
    # stub-drifted response and fails loudly rather than reading as a
    # clean queue.
    case "$stuck_runs" in
      ''|*[!0-9]*)
        echo "startup_failure_patrol.sh: stuck-queued-count: unparsable total_count for repo=${REPOSITORY} status=queued (got '${stuck_runs}')" >&2
        exit 1
        ;;
    esac
    printf 'run_count=%s\n' "$stuck_runs"
    ;;
  badge-ratchet)
    # The retired-workflow badge ratchet (issue #1334, the owner
    # ruling "approve as a ratchet: record the baseline now, fail only
    # on increases, warning-only for one release then enforce"). The
    # retired `Unit Tests` workflow's badge is pinned to its NEWEST
    # run's conclusion, so it is red exactly while the newest run
    # failed; the red-run census the mode counts is the durable form
    # of that state (#766's closing step never ran, and the badge has
    # been red since 2026-05-30). The ruling's ratchet shape: the
    # baseline is recorded in the committed constant, a count at or
    # below it is the recorded state, and only an INCREASE - a new
    # failing run of a retired workflow, the one event that could
    # leave the badge red after a maintainer clears it - fails (or,
    # while the grace period holds, warns).
    require REPOSITORY
    badge_baseline="${BADGE_RATCHET_BASELINE:-$BADGE_RATCHET_BASELINE_DEFAULT}"
    badge_warning_only="${BADGE_RATCHET_WARNING_ONLY:-$BADGE_RATCHET_WARNING_ONLY_DEFAULT}"
    # A non-numeric baseline is the malformed-STUCK_THRESHOLD_HOURS
    # refusal shape: a broken comparison must not read as an
    # at-baseline pass.
    case "$badge_baseline" in
      ''|*[!0-9]*)
        echo "startup_failure_patrol.sh: badge-ratchet: BADGE_RATCHET_BASELINE must be a non-negative integer (got '${badge_baseline}')" >&2
        exit 1
        ;;
    esac
    gh_bin="${GH:-gh}"
    # A failed query is fatal: a dead query must never read as an
    # at-baseline pass (the same exit-1 contract every query mode
    # carries). gh's stderr goes to a scratch file, NOT into the
    # captured count, because gh can exit 0 while warning on stderr.
    # per_page=1 reads the API's server-computed total_count, so a
    # census larger than any client page still counts exactly (the
    # #846 page-ceiling class, closed by construction - the same
    # shape stuck-queued-count uses).
    gh_stderr="$(mktemp)"
    trap 'rm -f "$gh_stderr"' EXIT
    if ! red_runs="$("$gh_bin" api \
      "repos/${REPOSITORY}/actions/workflows/${BADGE_RATCHET_WORKFLOW_FILE}/runs?status=failure&per_page=1" \
      --jq '.total_count' 2>"$gh_stderr")"; then
      echo "startup_failure_patrol.sh: badge-ratchet: gh api failed for repo=${REPOSITORY} workflow=${BADGE_RATCHET_WORKFLOW_FILE} status=failure: $(cat "$gh_stderr")" >&2
      exit 1
    fi
    # gh warned but succeeded: keep the warning visible in the job log
    # while the stdout contract stays one clean line.
    if [ -s "$gh_stderr" ]; then
      cat "$gh_stderr" >&2
    fi
    # An unparsable response must not print as a count: total_count is
    # a JSON number, so anything non-numeric is a corrupt or
    # stub-drifted response and fails loudly rather than reading as an
    # at-baseline pass.
    case "$red_runs" in
      ''|*[!0-9]*)
        echo "startup_failure_patrol.sh: badge-ratchet: unparsable total_count for repo=${REPOSITORY} workflow=${BADGE_RATCHET_WORKFLOW_FILE} status=failure (got '${red_runs}')" >&2
        exit 1
        ;;
    esac
    printf 'red_runs=%s\n' "$red_runs"
    # The ratchet decision, split from the I/O so it is assertable on
    # its own: at-or-below is the recorded state (the debt the
    # baseline carries), an increase is a new failing run of a
    # retired workflow - the event the ruling's gate exists to catch.
    if [ "$red_runs" -gt "$badge_baseline" ]; then
      if [ "$badge_warning_only" = "true" ]; then
        printf 'BADGE_RATCHET_SUMMARY: {"level":"warning","red_runs":"%s","baseline":"%s","workflow":"%s","repository":"%s","warning_only":"true"}\n' \
          "$red_runs" "$badge_baseline" "$(json_escape "$BADGE_RATCHET_WORKFLOW_FILE")" "$(json_escape "$REPOSITORY")"
        echo "::warning::badge-ratchet: the retired Unit Tests workflow's red-run count increased: ${red_runs} > baseline ${badge_baseline} (a new failing run of a retired workflow; issue #1334's ratchet, warning-only for one release per the ruling). A maintainer dispatch (gh workflow run ${BADGE_RATCHET_WORKFLOW_FILE} --repo ${REPOSITORY}) records a passing run and clears the badge, then lower BADGE_RATCHET_BASELINE in the same change."
      else
        printf 'BADGE_RATCHET_SUMMARY: {"level":"error","red_runs":"%s","baseline":"%s","workflow":"%s","repository":"%s","warning_only":"false"}\n' \
          "$red_runs" "$badge_baseline" "$(json_escape "$BADGE_RATCHET_WORKFLOW_FILE")" "$(json_escape "$REPOSITORY")"
        echo "startup_failure_patrol.sh: badge-ratchet: the retired Unit Tests workflow's red-run count increased: ${red_runs} > baseline ${badge_baseline} (a new failing run of a retired workflow; issue #1334's ratchet). A maintainer dispatch (gh workflow run ${BADGE_RATCHET_WORKFLOW_FILE} --repo ${REPOSITORY}) records a passing run and clears the badge, then lower BADGE_RATCHET_BASELINE in the same change." >&2
        exit 1
      fi
    else
      printf 'BADGE_RATCHET_SUMMARY: {"level":"info","red_runs":"%s","baseline":"%s","workflow":"%s","repository":"%s","warning_only":"%s"}\n' \
        "$red_runs" "$badge_baseline" "$(json_escape "$BADGE_RATCHET_WORKFLOW_FILE")" "$(json_escape "$REPOSITORY")" "$(json_escape "$badge_warning_only")"
    fi
    ;;
  merged-fork-unvalidated-count)
    # The merged-without-validation observer (the fold on #1109, the
    # port of kubestellar/docs#7929 and kubestellar/console-kb#4199):
    # counts this repository's `pull_request` runs concluded `failure`
    # whose jobs endpoint reports zero jobs - the record a fork PR
    # leaves when tide merges it while its workflows were never
    # approved to start. No other mode or workflow in this repository
    # can observe the class (list-runs queries `startup_failure`,
    # stuck-queued-count queries runs still `queued`, check-liveness
    # reads the newest run's age, and the monitor/watcher fire on
    # `workflow_run` completed events - a run that never starts never
    # completes), the same argument that forced the patrol shape for
    # the burst class.
    require REPOSITORY
    # A non-numeric UNVALIDATED_WINDOW_HOURS would make `date -u -d`
    # fail, the API would answer the empty window with total_count: 0,
    # and the mode would report a clean window it never checked - the
    # exact false all-clear the exit-1 contract exists to prevent (the
    # malformed-STUCK_THRESHOLD_HOURS refusal, applied here the same
    # way).
    unvalidated_window_hours="${UNVALIDATED_WINDOW_HOURS:-26}"
    case "$unvalidated_window_hours" in
      ''|*[!0-9]*)
        echo "startup_failure_patrol.sh: UNVALIDATED_WINDOW_HOURS must be a positive integer (got '${unvalidated_window_hours}')" >&2
        exit 1
        ;;
    esac
    gh_bin="${GH:-gh}"
    unvalidated_since="$(date -u -d "${unvalidated_window_hours} hours ago" '+%Y-%m-%dT%H:%M:%SZ')"
    # Stage 1: the candidates page - `pull_request` runs concluded
    # `failure` created inside the window, projected to
    # `id<TAB>head_branch<TAB>head_repo<TAB>head_sha` TSV lines (the
    # head columns are issue #1361's classifier inputs: the class is
    # defined on the runs at the PR's head, so each candidate row
    # must carry the sha it ran at and the head repository the fork
    # recovery needs). The window is bounded server-side
    # (`created=<since>..*`) so a young failure cannot enter it
    # client-side. A failed query is fatal: a dead query must never
    # read as a clean window. gh's stderr goes to a scratch file,
    # NOT into the captured rows, because gh can exit 0 while warning
    # on stderr and merging the streams would make the captured value
    # multi-line.
    gh_stderr="$(mktemp)"
    trap 'rm -f "$gh_stderr"' EXIT
    candidate_rows=""
    page=1
    while [ "$page" -le 10 ]; do
      page_ids=""
      if ! page_ids="$("$gh_bin" api \
        "repos/${REPOSITORY}/actions/runs?status=failure&event=pull_request&created=${unvalidated_since}..*&per_page=100&page=${page}" \
        --jq '.workflow_runs[] | [(.id | tostring), (.head_branch // ""), (.head_repository.full_name // ""), (.head_sha // "")] | @tsv' 2>"$gh_stderr")"; then
        echo "startup_failure_patrol.sh: merged-fork-unvalidated-count: gh api failed for repo=${REPOSITORY} status=failure event=pull_request window=${unvalidated_since}..* (page ${page}): $(cat "$gh_stderr")" >&2
        exit 1
      fi
      # gh warned but succeeded: keep the warning visible in the job log
      # while the id list stays clean.
      if [ -s "$gh_stderr" ]; then
        cat "$gh_stderr" >&2
      fi
      page_count="$(printf '%s\n' "$page_ids" | grep -c . || true)"
      if [ -z "$page_ids" ]; then
        page_count=0
      fi
      candidate_rows="${candidate_rows}${page_ids}"$'\n'
      # A short page is the listing's end; a full page at the cap is a
      # truncated walk and must fail loudly, never count as a partial
      # detection (a partial count reads as a smaller detection or,
      # worse, as clean).
      if [ "$page_count" -lt 100 ]; then
        break
      fi
      if [ "$page" -ge 10 ]; then
        echo "startup_failure_patrol.sh: merged-fork-unvalidated-count: candidate page cap (10) exhausted for repo=${REPOSITORY} window=${unvalidated_since}..*; refusing to report a partial count" >&2
        exit 1
      fi
      page=$((page + 1))
    done
    # Stage 2: classify each candidate by its jobs count - the zero-job
    # signature. One jobs query per candidate (per_page=1,
    # total_count projection): the candidate page is bounded by the
    # window's failure count, and a healthy window's candidates are
    # few (an ordinary failing PR produces runs WITH jobs, which the
    # classifier discards; the zero-job shape this mode hunts only
    # appears at a fork merge). A dead or unparsable jobs query on ANY
    # candidate is fatal: one corrupt row must never silently
    # undercount the class.
    #
    # Stage 3 (issue #1361, the docs #7953 / console-kb #4213 head
    # comparison): each ZERO-JOB run resolves its PR before counting,
    # because the class is defined on the runs at the PR's final
    # head. Two resolution queries, both read through the same
    # scratch-stderr shape the earlier stages use:
    #   1. `repos/<repo>/commits/<sha>/pulls` - the PR(s) whose head
    #      is exactly the run's head. Answers for same-repo heads;
    #      returns an EMPTY array for fork-PR head commits (the
    #      documented blind spot the docs sibling verified live on
    #      docs#7954 - and fork PRs are the entire class this mode
    #      targets), so an empty answer falls through to stage 2,
    #      never "no PR exists".
    #   2. `repos/<repo>/pulls?head=<owner>:<branch>&state=all` - the
    #      one PR whose head ref is exactly that pair, merged or not.
    #      This is how a fork PR resolves.
    # Both projections emit `number<TAB>head.sha<TAB>merged_at` rows
    # (merged_at, not the boolean merged, is the merged/closed
    # discriminator: non-empty on a PR that merged, the empty string
    # on one that closed unmerged). A DEAD query on either stage is
    # NOT fatal here - the polarity contract counts the run
    # (unresolved): a dead PR resolution must never read as an
    # exclusion, the same one-sided rule every other stage of this
    # mode inverts (there a dead query is fatal because it could hide
    # the whole window; here it could only hide one exclusion, and
    # the class's detection polarity is to count).
    unvalidated_count=0
    while IFS=$'\t' read -r run_id run_head_branch run_head_repo run_head_sha; do
      [ -z "$run_id" ] && continue
      jobs_count=""
      if ! jobs_count="$("$gh_bin" api \
        "repos/${REPOSITORY}/actions/runs/${run_id}/jobs?per_page=1" \
        --jq '.total_count' 2>"$gh_stderr")"; then
        echo "startup_failure_patrol.sh: merged-fork-unvalidated-count: gh api failed for repo=${REPOSITORY} run=${run_id} jobs count: $(cat "$gh_stderr")" >&2
        exit 1
      fi
      if [ -s "$gh_stderr" ]; then
        cat "$gh_stderr" >&2
      fi
      case "$jobs_count" in
        ''|*[!0-9]*)
          echo "startup_failure_patrol.sh: merged-fork-unvalidated-count: unparsable total_count for repo=${REPOSITORY} run=${run_id} jobs (got '${jobs_count}')" >&2
          exit 1
          ;;
      esac
      if [ "$jobs_count" -ne 0 ]; then
        continue
      fi
      # Zero jobs: resolve the PR and classify by head (issue #1361).
      # A run with an empty head sha (a malformed candidate row - the
      # projection guarantees the column) has no basis to exclude the
      # run, so it counts.
      if [ -z "$run_head_sha" ]; then
        unvalidated_count=$((unvalidated_count + 1))
        continue
      fi
      pull_rows=""
      resolution_failed=0
      if ! pull_rows="$("$gh_bin" api \
        "repos/${REPOSITORY}/commits/${run_head_sha}/pulls?per_page=10" \
        --jq 'map([( .number | tostring), (.head.sha // ""), (.merged_at // "")] | @tsv) | .[]' 2>"$gh_stderr")"; then
        resolution_failed=1
        # A dead commits-association query is not fatal here (the
        # recovery below retries), but its stderr must reach the log
        # before the retry's own 2>"$gh_stderr" truncates the scratch
        # file - otherwise a transiently dead first query leaves zero
        # trace, unlike every fatal stage of this mode. The verdict is
        # unchanged either way: the recovered rows decide, and the
        # polarity contract still counts an unresolved run.
        if [ -s "$gh_stderr" ]; then
          cat "$gh_stderr" >&2
        fi
      elif [ -s "$gh_stderr" ]; then
        cat "$gh_stderr" >&2
      fi
      if [ "$resolution_failed" -eq 1 ] || [ -z "$pull_rows" ]; then
        # The fork recovery (stage 2 of the resolution): the
        # commits-association endpoint answers empty for fork-PR head
        # commits, and a dead first query retries here before the
        # polarity rule counts the run.
        head_owner="$(printf '%s' "$run_head_repo" | cut -d/ -f1)"
        if [ -z "$head_owner" ]; then
          head_owner="$(printf '%s' "$REPOSITORY" | cut -d/ -f1)"
        fi
        # The head value is percent-encoded for a QUERY PARAMETER, not
        # just a path segment: `&`, `=`, `;`, `#`, `+` and `%` are all
        # legal in git ref names, and an unencoded one would split or
        # steer the query (GitHub applies last-wins to repeated keys,
        # so a branch named `foo&head=<other>:<ref>` would resolve the
        # OTHER owner/ref's PR and let a fork-PR author choose which PR
        # classifies this run - a false negative on the exact class
        # this mode counts). The %26-encoded form answers empty and
        # falls through to the unresolved verdict, the polarity the
        # contract already keeps. Both segments come from the Actions
        # API's head_repository/head_branch columns, i.e. from the PR
        # author, so neither may be trusted as pre-encoded.
        encoded_head="$(printf '%s:%s' "$head_owner" "$run_head_branch" | sed 's/%/%25/g; s/:/%3A/g; s/\//%2F/g; s/&/%26/g; s/=/%3D/g; s/;/%3B/g; s/#/%23/g; s/+/%2B/g')"
        if ! pull_rows="$("$gh_bin" api \
          "repos/${REPOSITORY}/pulls?head=${encoded_head}&state=all&per_page=10" \
          --jq 'map([( .number | tostring), (.head.sha // ""), (.merged_at // "")] | @tsv) | .[]' 2>"$gh_stderr")"; then
          pull_rows=""
          # The recovery's stderr reaches the log on its own failure
          # arm too (the shared scratch file is not reused after this
          # point, but the dead-query trace belongs in the log whatever
          # the verdict).
          if [ -s "$gh_stderr" ]; then
            cat "$gh_stderr" >&2
          fi
        elif [ -s "$gh_stderr" ]; then
          cat "$gh_stderr" >&2
        fi
      fi
      verdict=""
      if [ -z "$pull_rows" ]; then
        # Neither resolution query answered a usable row: the polarity
        # contract counts the run (a dead lookup never reads as an
        # exclusion).
        verdict="unresolved"
      else
        # Each TSV row must reach the classifier as ONE argument
        # (a row's tabs would otherwise word-split into three args,
        # the first of which - the bare PR number - reads as an
        # empty merged_at and mis-classifies as closed_unmerged), so
        # the rows are collected into an array line-by-line and
        # expanded quoted.
        pull_row_args=()
        while IFS= read -r pull_row; do
          [ -z "$pull_row" ] && continue
          pull_row_args+=("$pull_row")
        done <<EOF7
$pull_rows
EOF7
        verdict="$(classify_unvalidated_candidate "$run_head_sha" "${pull_row_args[@]}")"
      fi
      case "$verdict" in
        superseded_head|closed_unmerged)
          # The approved-mid-flight shape or a PR that never landed:
          # not this class (issue #1361's classifier).
          ;;
        *)
          unvalidated_count=$((unvalidated_count + 1))
          ;;
      esac
    done <<EOF6
$candidate_rows
EOF6
    # A non-zero count is the DETECTED state and still exits 0: the
    # alarm branch (filing the unvalidated-merge issue, exiting 1 to
    # red the caller) belongs to the caller - the same polarity
    # stuck-queued-count carries for its window.
    printf 'run_count=%s\n' "$unvalidated_count"
    if [ "$unvalidated_count" -gt 0 ]; then
      printf 'status=detected\n'
    else
      printf 'status=clean\n'
    fi
    ;;
  *)
    echo "startup_failure_patrol.sh: unknown mode '$mode' (expected list-runs|patrol-body|check-liveness|check-issue-urls|select-tracker|clean-window-body|patrol-summary|liveness-summary|funnel-summary|audit-tracker-closes|stuck-queued-count|badge-ratchet|merged-fork-unvalidated-count)" >&2
    exit 1
    ;;
esac

