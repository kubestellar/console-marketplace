#!/usr/bin/env bash
# test_startup_failure_patrol.sh - regression tests for
# scripts/startup_failure_patrol.sh, the tested half of
# .github/workflows/startup-failure-patrol.yml.
#
# The patrol is the detector the Scheduled Workflow Failure Runbook's
# response step 4 proposes for the correlated `pull_request_target`
# `startup_failure` burst class (a `workflow_run` arm can never observe a
# `startup_failure` source run - kubestellar/console-kb#3980 - so the
# scheduled Actions-API patrol is the only viable detector). The query,
# the lookback filter and the issue/comment body rendering must not
# regress silently, because the patrol is the only alerting layer for
# that class: a silent formatting or filtering regression would file a
# wrong or empty burst report with nothing else to catch it.
#
# Guards:
#   list-runs:
#     1. calls `gh api repos/<REPOSITORY>/actions/runs?status=startup_failure&created=<since>..*`
#        with a jq filter that selects `.event == "pull_request_target"`
#        - dropping either the status filter or the event filter would
#        widen or narrow the burst class the patrol reports;
#     2. filters results to the LOOKBACK_HOURS window (old runs are
#        dropped, fresh runs are kept) both server-side (created=..*)
#        and in the second-pass loop;
#     2b. paginates past the 100-run page cap (issue #1153, the
#        homebrew-tap#846 class): a burst larger than one page must be
#        reported in full, and a short page stops pagination. The stop
#        condition must compare the page's RAW run count (emitted as a
#        leading `# page_runs <n>` line by the jq projection, then
#        stripped from stdout) against per_page, not the
#        event-filtered line count: a full page mixing schedule/push
#        startup_failure runs with the burst class must still page on,
#        and the marker line must never reach the workflow's TSV.
#     3. prints one TSV line per run: id, workflow name, created_at,
#        head_branch;
#     4. an empty window prints nothing and exits 0 (a clean window is
#        not a failure);
#     4b. (issue #1284, the console #25668 port) the burst cutoff
#         drops runs created before the repository Actions policy
#         allowing pull_request_target existed (earliest active
#         enabling created_at from the policies API), keeping
#         post-policy runs - the 2026-12-10 re-filing (fresh tracker
#         #1276 over pre-policy runs, ruled detector replay by the
#         owner) was pre-policy history counted as current failure;
#         The scenario's stub policy instant is distinct from the
#         recorded default and a run sits between the two, so the
#         assertion discriminates a LIVE primary arm from a fallback
#         that merely agrees with it (the PR #1285 review finding:
#         a dead policy arm passed every original assertion);
#     4c. (issue #1284) a window holding ONLY pre-policy runs reads as
#         a clean window (empty stdout, exit 0) - the exact live shape
#         of the re-filing;
#     4d. (issue #1284) a policy that does not allow the event sets no
#         cutoff from the API and the fallback is loud;
#     4e. (issue #1284) an unreadable policies endpoint (the 403 shape
#         the repository token gets live) falls back loudly to
#         POLICY_CUTOFF, and the recorded default cutoff drops settled
#         history with no env set;
#     4f. (issue #1284) a malformed POLICY_CUTOFF exits 1 instead of
#         widening the window (the LOOKBACK_HOURS refusal contract);
#     5. a failed `gh` query exits 1 with a diagnostic on stderr, so a
#        dead patrol fails the job instead of reporting a false
#        all-clear;
#     6. missing REPOSITORY exits 1 with the required-env-var message.
#   patrol-body:
#     7. renders the detail table with the repository and the detected
#        timestamp, the optional patrol-run URL, one row per input TSV
#        line with a link to the run, the run/branch counts, and the
#        runbook incident-class link - the context an on-call reader
#        needs;
#     8. empty input renders the counts as zero rather than a broken
#        table;
#     9. missing REPOSITORY exits 1 with the required-env-var message;
#    10. workflow-name and branch cells are escaped for markdown
#        (see md_escape_field): a branch name carrying backtick, pipe, brackets, & or
#        angle brackets renders as literal characters (entities / \|)
#        and cannot break out of the inline-code span, split the table
#        row, or plant live link syntax in the auto-filed issue; a
#        benign branch name renders unchanged.
#   check-liveness (issue #1169, the never-started class):
#    11. queries the runs API by workflow FILE name, not the display
#        name (a name-based path 404s - verified live - so dropping the
#        file column or keying by name breaks every query), once per
#        watched scheduled workflow with per_page=1;
#    12. a fresh daily workflow (newest run well inside 24h + 36h
#        grace) and a fresh weekly workflow (inside 168h + 36h) print
#        nothing and exit 0 - a clean window is not a failure, and a
#        single missed or delayed run must not page;
#    13. a daily workflow whose newest run is past 60h prints one
#        late line carrying the workflow display name, the file, the
#        newest run timestamp, the measured age and the limit math
#        (period + grace), and exits 0 - late is the mode's OUTPUT,
#        not its failure;
#    14. a weekly workflow past 204h is late the same way, so the
#        weekly limit is not silently read as the daily one;
#    15. a watched workflow with zero runs ever prints the
#        no-runs-found line (never executed is late by definition);
#    16. a failed `gh` query exits 1 with a diagnostic naming the
#        workflow, so a dead check never reports a false all-clear;
#    17. missing REPOSITORY exits 1 with the required-env-var message;
#    18. the liveness output, when any workflow is late, opens with
#        the header block (heading, never-started-class explanation,
#        detail table with repository and detected timestamp).
#   select-tracker (issue #1245, the dedup-selection leg):
#    19. calls `gh issue list` with the label filter, the exact-title
#        search and the reduce-to-one jq (a bare projection emits one
#        line per match and breaks the single-tracker assumption);
#    20. a multi-match reduces to the OLDEST number on stdout, emits
#        the ::warning:: line (naming every match and the runbook) on
#        STDERR ONLY, and exits 0;
#    21. a single match prints the number, no warning;
#    22. an empty match prints nothing and exits 0 (no-open-issue is
#        an output, not a failure);
#    23. a failed query exits 1 with a diagnostic naming the repo and
#        title, so a dead dedup never reads as no-open-issue;
#    24. missing SEARCH_TITLE exits 1 with the required-env-var
#        message;
#    25. LABEL defaults to workflow-failure and is overridable (the
#        argv pin).
#   stuck-queued-count (issue #1308, the run-that-never-starts class,
#     the port of kubestellar/homebrew-tap PR #973 and
#     kubestellar-mcp PR #1552):
#    s1. calls `gh api repos/<REPOSITORY>/actions/runs?status=queued`
#        with a server-side closed `created=*..<before>` window (the
#        STUCK_THRESHOLD_HOURS threshold, default 6h) and `per_page=1`
#        reading the API's server-computed total_count - dropping the
#        status filter would count every old completed run, and a
#        client-side age filter could drift from the query;
#    s2. prints exactly one `run_count=<N>` line on stdout (gh stderr
#        stays out of the count: a gh that succeeds while warning must
#        not read as an unparsable multi-line total);
#    s3. a non-zero count (the live instance's shape) is the detected
#        state, not a failure: exit 0, the alarm branch belongs to the
#        caller;
#    s4. a zero count is a clean queue: exit 0;
#    s5. a failed query is fatal (exit 1), prints NO count line, and
#        the diagnostic names the repo and the window;
#    s6. an unparsable total_count (null, non-numeric) is fatal, never
#        a count;
#    s7. a non-numeric STUCK_THRESHOLD_HOURS fails loudly (the
#        malformed-POLICY_CUTOFF refusal shape): a broken window
#        computation must not read as a clean queue;
#    s8. missing REPOSITORY is the required-env-var refusal;
#    s9. the threshold override reaches the query: STUCK_THRESHOLD_HOURS=48
#        moves the created= window earlier than the 6h default;
#   s10. a gh that succeeds while warning on stderr keeps the
#        single-line stdout contract (stdout alone is exactly the
#        count line) and the warning passes through to stderr.
#   badge-ratchet (issue #1334, the retired-workflow badge ratchet the
#     owner ruled on: record the baseline, fail only on increases,
#     warning-only for one release then enforce):
#    b1. a count AT the committed baseline (1, the 2026-05-30 failure)
#        is the recorded state, not a failure: exit 0, one red_runs=<N>
#        line plus the BADGE_RATCHET_SUMMARY record naming the
#        baseline and the watched workflow file;
#    b2. the query keys on the retired workflow's runs endpoint with
#        the failure status filter and per_page=1 reading the API's
#        server-computed total_count (the stuck-queued-count shape);
#    b3. a count BELOW the baseline (the post-dispatch state) exits 0 -
#        the ratchet never fails on decreases;
#    b4. an INCREASE with the grace period open (the default) warns
#        (::warning:: naming issue #1334 and the maintainer dispatch
#        that clears the badge) and exits 0, with the record carrying
#        warning_only:"true";
#    b5. the same increase with BADGE_RATCHET_WARNING_ONLY=false exits
#        1 with the error-level record (the enforcement flip is one
#        line and these cases hold on both sides of it);
#    b6. a failed query is fatal (exit 1), prints NO count line, and
#        the diagnostic names the repo, the workflow and the status
#        filter;
#    b7. an unparsable total_count is fatal, never a count;
#    b8. a non-numeric BADGE_RATCHET_BASELINE fails loudly (the
#        malformed-threshold refusal shape);
#    b9. missing REPOSITORY is the required-env-var refusal;
#   b10. the baseline override reaches the comparison (the carried
#        baseline 2 passes the census the default baseline warns on).
#   merged-fork-unvalidated-count (the fold on #1109, the
#     merged-without-validation class, the port of docs #7929 /
#     console-kb #4199):
#    u1. the candidates query keys on status=failure, event=
#        pull_request and a server-side created=<since>..* window (the
#        UNVALIDATED_WINDOW_HOURS default 26), walking full pages
#        until a partial one;
#    u2. each candidate is classified by ONE jobs query
#        (runs/<id>/jobs?per_page=1 reading .total_count) - the
#        zero-job `failure` signature is the class's defining
#        evidence;
#    u3. a non-zero count (the live instance's shape: 13 zero-job runs
#        at PR #1305's merge) is the detected state, not a failure:
#        exit 0, run_count plus status=detected lines;
#   u12. the head comparison (issue #1361, the docs #7953 / kb #4213
#        port): a zero-job run at the PR's FINAL head counts (the
#        classifier's final_head_zero_jobs verdict);
#   u13. a zero-job run at a SUPERSEDED head (the PR's current head
#        differs) does NOT count - the approved-mid-flight shape;
#   u14. a zero-job run whose PR closed unmerged (empty merged_at)
#        does NOT count - the content never landed;
#   u15. a zero-job run whose commits-association query answers
#        EMPTY resolves through the pulls?head=<owner>:<branch>&state=all
#        fork recovery (the fork-PR blind spot), and the recovered
#        PR's head decides;
#   u16. a zero-job run whose BOTH resolution queries die still
#        counts (the unresolved verdict - a dead lookup never reads
#        as an exclusion);
#   u17. the fork-recovery head value is percent-encoded for a QUERY
#        PARAMETER (`&`, `=`, `;`, `#`, `+`, `%` escaped, not just
#        `%`, `:`, `/`): a branch name carrying `&head=` cannot inject
#        a second head= key (GitHub's last-wins) and steer the
#        classifier to another PR - the built URL carries %26 and the
#        run still counts, and the fixture's injected-target arm is
#        itself probed live in both directions (an under-encoded URL
#        routes through it, the encoded one does not - a quoted case
#        pattern would kill the arm silently); and a DEAD first
#        resolution query's stderr reaches the log before the retry's
#        redirect truncates the shared scratch file (the recovery's
#        own failure arm too);
#    u4. a zero count is a clean window: exit 0, status=clean;
#    u5. a failed candidates query is fatal (exit 1), prints NO count
#        line, and the diagnostic names the repo, the status filter
#        and the window;
#    u6. a failed per-run jobs query on ANY candidate is fatal (exit
#        1) - one corrupt row must never silently undercount the
#        class;
#    u7. an unparsable per-run total_count is fatal, never a count;
#    u8. a non-numeric UNVALIDATED_WINDOW_HOURS fails loudly (the
#        malformed-threshold refusal shape);
#    u9. missing REPOSITORY is the required-env-var refusal;
#   u10. the window override reaches the query: UNVALIDATED_WINDOW_HOURS=168
#        moves the created= window earlier than the 26h default;
#   u11. a candidates page that is still full at the page cap is
#        fatal (exit 1, refusing to report a partial count), never a
#        truncated detection.
#   error contract:
#    26. an unknown or missing mode exits 1 with the expected message
#        (which names check-liveness among the modes).
#
# Usage: scripts/test_startup_failure_patrol.sh
# Exit status: 0 if all assertions pass, 1 otherwise.

# shellcheck disable=SC2016  # literal backtick/markdown strings in single quotes, not variable expansion
set -uo pipefail

# Self-contained pass/fail scaffolding, matching this repo's other shell
# test scripts (scripts/test_check-card-test-coverage.sh): no shared
# test_lib.sh exists here, so each test file carries its own accumulator.
PASS=0
FAIL=0
FAILURES=()

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$REPO_ROOT/scripts/startup_failure_patrol.sh"

if [ ! -f "$SCRIPT" ]; then
  echo "FAIL: $SCRIPT not found" >&2
  exit 1
fi

record_pass() { PASS=$((PASS + 1)); echo "  ok $1"; }
record_fail() { FAIL=$((FAIL + 1)); FAILURES+=("$1: $2"); echo "  FAIL $1 - $2" >&2; }

# needle-first argument order: (name, needle, haystack)
assert_contains() {
  local name="$1" needle="$2" hay="$3"
  if printf '%s' "$hay" | grep -qF -- "$needle"; then
    record_pass "$name"
  else
    record_fail "$name" "missing '$needle' in output: $hay"
  fi
}

assert_not_contains() {
  local name="$1" needle="$2" hay="$3"
  if ! printf '%s' "$hay" | grep -qF -- "$needle"; then
    record_pass "$name"
  else
    record_fail "$name" "unexpected '$needle' in output"
  fi
}

assert_exit_code() {
  local name="$1" expected="$2" actual="$3" message="${4:-exit code}"
  if [ "$expected" -eq "$actual" ]; then
    record_pass "$name"
  else
    record_fail "$name" "$message: expected $expected, got $actual"
  fi
}

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

# make_stub_gh <dir> <tsv_or_empty> <exit_code>
# Writes a fake `gh` on PATH that records its argv to $dir/gh.argv,
# prints <tsv_or_empty> on stdout and exits <exit_code>. Only a `gh api`
# invocation is expected; anything else is an error so a regression that
# starts calling `gh` from an unexpected code path is caught here.
# The policies endpoint answers the 403 shape the repository token
# gets live (list-runs resolves its burst cutoff there first and falls
# back loudly); serving the run TSV for it would make the helper parse
# run rows as policies.
make_stub_gh() {
  local dir="$1" tsv="$2" exit_code="$3"
  mkdir -p "$dir"
  cat > "$dir/gh" <<STUB
#!/usr/bin/env bash
printf '%s\n' "\$*" > "$dir/gh.argv"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
for arg in "\$@"; do
  case "\$arg" in
    repos/*/actions/policies*)
      echo "gh: Resource not accessible by integration (HTTP 403)" >&2
      exit 1 ;;
  esac
done
printf '%s' "$tsv"
exit $exit_code
STUB
  chmod +x "$dir/gh"
}

# --- list-runs: query shape ---
stub_query="$work_dir/stub_query"
# Two fresh runs (relative to any date the test runs at, via a very
# large lookback) and one old run (lookback 0 excludes everything).
# The leading `# page_runs 3` line mirrors the first line the real
# `gh api --jq` emits (the page's raw run count, before the
# pull_request_target filter): list-runs must consume it for its stop
# condition and strip it from stdout, where the workflow greps for the
# run count.
make_stub_gh "$stub_query" "# page_runs 3
111	PR Verifier	2026-12-05T02:01:12Z	branch-a
112	Greetings	2026-12-05T02:01:11Z	branch-a
113	AI Fix with Copilot	2026-10-01T00:00:00Z	branch-old
" 0
output=$(GH="$stub_query/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs base exit" 0 "$code"
assert_contains "list-runs fresh run kept" $'111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a' "$output"
assert_contains "list-runs second run kept" $'112\tGreetings\t2026-12-05T02:01:11Z\tbranch-a' "$output"
assert_not_contains "list-runs strips page-count marker" "# page_runs" "$output"

argv="$(cat "$stub_query/gh.argv")"
# The endpoint must keep the status filter and the page size; the
# created= window parameter and page numbering are asserted by the
# pagination cases below (issue #1153).
assert_contains "list-runs argv api endpoint" "repos/kubestellar/console-marketplace/actions/runs?status=startup_failure&created=" "$argv"
assert_contains "list-runs argv keeps page size" "per_page=100" "$argv"
assert_contains "list-runs argv event filter" 'select(.event == "pull_request_target")' "$argv"
assert_contains "list-runs argv tsv projection" '@tsv' "$argv"
assert_contains "list-runs argv emits page run count" '# page_runs' "$argv"

# --- list-runs: lookback filter drops old runs ---
output=$(GH="$stub_query/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=0 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs lookback-0 exit" 0 "$code"
assert_not_contains "list-runs lookback-0 drops old" "branch-old" "$output"

# --- 4b. the burst cutoff drops settled pre-policy history ---
# --- (issue #1284, the console #25668 canonical fix ported): a run  ---
# --- created before the repository Actions policy allowing           ---
# --- pull_request_target existed cannot evidence a current failure.  ---
# --- The 2026-12-10 re-filing was exactly this shape: the 08:13 slot ---
# --- filed fresh tracker #1276 over 20 runs created 06:41-11:29Z     ---
# --- Dec-9, before policy 28093 existed at 15:38Z, and the owner     ---
# --- closed it as detector replay with the "ignore runs older than   ---
# --- the policy's activation" ruling.                                ---
# --- The stub's policy created_at (15:00:00Z) is deliberately        ---
# --- DISTINCT from the recorded default fallback instant             ---
# --- (2026-12-09T15:27:20Z), and run 112 (15:10Z) sits between the   ---
# --- two: it survives only when the cutoff actually resolves from    ---
# --- the policy API (the primary arm). When the primary arm is dead  ---
# --- (the PR #1285 review finding: a jq projection that does not     ---
# --- compile, its error swallowed by 2>/dev/null || true), the       ---
# --- fallback instant drops run 112 too, so the keeps-112 assertion  ---
# --- fails red - the arm is discriminated, not just reached.         ---
make_policy_stub_gh() {
  # make_policy_stub_gh <dir> <runs_tsv> <policy_created> <allow_event>
  # Serves the policies list and detail endpoints from fixed JSON and
  # the runs query from <runs_tsv>, so the cutoff's primary resolution
  # arm (the policy API) can be exercised. The detail JSON carries a
  # restrict_action_events rule whose allowed_events names
  # <allow_event>; passing a different event name yields a policy that
  # does not enable pull_request_target (the 4d arm).
  # The stub EVALUATES the --jq argument the way real `gh` does (pipe
  # the fixed JSON through `jq -r <expr>`) rather than printing it
  # verbatim: a projection that does not compile must fail the stub
  # (exit non-zero, empty stdout), never silently pass the raw JSON
  # through, because the patrol parses the projection's TSV fields.
  # This is the gap the 2026-12-11 review of PR #1285 found in the
  # first cut: the script's detail projection had 7 opening parens
  # against 6 closing (jq compile error, swallowed by 2>/dev/null ||
  # true in the script), every 4b-4d assertion still passed because
  # the stub printed raw JSON and the fallback arms carried the
  # window - a jq regression could not turn the suite red. Every
  # assertion below that names "the policy API" now holds only if the
  # projection actually runs.
  local dir="$1" runs_tsv="$2" policy_created="$3" allow_event="$4"
  mkdir -p "$dir"
  cat > "$dir/gh" <<STUB
#!/usr/bin/env bash
url=""
jqexpr=""
prev=""
for a in "\$@"; do
  case "\$a" in
    repos/*) url="\$a" ;;
  esac
  if [ "\$prev" = "--jq" ]; then jqexpr="\$a"; fi
  prev="\$a"
done
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
run_jq() {
  # run_jq <json> - apply the captured --jq expression to <json> the
  # way real gh does (jq -r over the response body). A compile error
  # is the stub's failure, not a silent passthrough.
  if [ -z "\$jqexpr" ]; then
    printf '%s' "\$1"
    return 0
  fi
  if ! printf '%s' "\$1" | jq -r "\$jqexpr"; then
    echo "stub gh: --jq expression failed to compile: \$jqexpr" >&2
    exit 98
  fi
}
case "\$url" in
  repos/kubestellar/console-marketplace/actions/policies)
    run_jq '{"total_count":1,"policies":[{"id":28093,"created_at":"$policy_created","enforcement":"active"}]}'
    exit 0 ;;
  repos/kubestellar/console-marketplace/actions/policies/28093)
    run_jq '{"id":28093,"created_at":"$policy_created","enforcement":"active","rules":[{"type":"restrict_action_events","parameters":{"allowed_events":["issues","$allow_event","workflow_dispatch"]}}]}'
    exit 0 ;;
  *"actions/runs"*)
    printf '%s' "$runs_tsv"
    exit 0 ;;
esac
echo "unexpected gh invocation: \$*" >&2
exit 99
STUB
  chmod +x "$dir/gh"
}

stub_cutoff="$work_dir/stub_cutoff"
make_policy_stub_gh "$stub_cutoff" \
"# window_total 3
# page_runs 3
111	PR Verifier	2026-12-09T14:55:24Z	br-old
112	Greetings	2026-12-09T15:10:00Z	br-mid
222	Copilot PR Automation	2026-12-09T16:00:00Z	br-new
" "2026-12-09T15:00:00Z" "pull_request_target"
output=$(GH="$stub_cutoff/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs cutoff exit" 0 "$code"
assert_not_contains "list-runs cutoff drops pre-policy run" \
  $'111\tPR Verifier\t2026-12-09T14:55:24Z\tbr-old' "$output"
# The between-the-instants run is the primary-arm discriminator: the
# policy API's 15:00:00Z cutoff keeps it, the recorded-default
# fallback (15:27:20Z) drops it. A dead primary arm fails here.
assert_contains "list-runs cutoff keeps policy-instant run (primary arm)" \
  $'112\tGreetings\t2026-12-09T15:10:00Z\tbr-mid' "$output"
assert_not_contains "list-runs cutoff primary arm is silent (no fallback line)" \
  "no active policy allows pull_request_target" "$output"
assert_contains "list-runs cutoff keeps post-policy run" \
  $'222\tCopilot PR Automation\t2026-12-09T16:00:00Z\tbr-new' "$output"

# --- 4c. a window holding ONLY pre-policy runs reads as clean (the ---
# --- re-filing bug's exact live shape: the 2026-12-10 patrol filed  ---
# --- the fresh tracker over runs created 06:41-11:29Z Dec-9 against ---
# --- policy 28093 created 15:38Z; every burst step is gated on      ---
# --- run_count != '0', so an empty read resolves instead of filing) ---
stub_allpre="$work_dir/stub_allpre"
make_policy_stub_gh "$stub_allpre" \
"# window_total 2
# page_runs 2
111	PR Verifier	2026-12-09T06:41:11Z	ops/dec9
112	Copilot PR Automation	2026-12-09T11:29:16Z	scanner/fix
" "2026-12-09T15:27:20Z" "pull_request_target"
output=$(GH="$stub_allpre/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs all-pre-policy exit" 0 "$code"
assert_not_contains "list-runs all-pre-policy window reads clean" $'111\t' "$output"
assert_not_contains "list-runs all-pre-policy no second run either" $'112\t' "$output"

# --- 4d. a DISALLOWING policy sets no cutoff from the API (the event ---
# --- must be in the policy's allowed_events allow-list; a policy      ---
# --- without it contributes nothing and the fallbacks carry the       ---
# --- window)                                                           ---
stub_disallow="$work_dir/stub_disallow"
make_policy_stub_gh "$stub_disallow" \
"# window_total 1
# page_runs 1
111	PR Verifier	2026-12-09T15:01:24Z	br-old
" "2026-12-09T15:27:20Z" "issues"
output=$(GH="$stub_disallow/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=2026-12-09T15:27:20Z "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs disallowing-policy exit" 0 "$code"
assert_not_contains "list-runs disallowing policy falls back to POLICY_CUTOFF" \
  $'111\tPR Verifier' "$output"
assert_contains "list-runs disallowing policy fallback is loud" \
  "no active policy allows pull_request_target" "$output"

# --- 4e. an unreadable policies endpoint (the 403 shape the repository ---
# --- token gets live) falls back to POLICY_CUTOFF loudly, and the       ---
# --- default cutoff drops settled history with no env set               ---
stub_403="$work_dir/stub_403"
make_stub_gh "$stub_403" \
"# window_total 1
# page_runs 1
111	PR Verifier	2026-12-09T15:01:24Z	br-old
" 0
output=$(GH="$stub_403/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=2026-12-09T15:27:20Z "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs 403-fallback exit" 0 "$code"
assert_not_contains "list-runs 403 fallback still drops settled history" \
  $'111\tPR Verifier' "$output"
assert_contains "list-runs 403 fallback is loud" "policy lookup failed" "$output"
output=$(GH="$stub_403/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs default-cutoff exit" 0 "$code"
assert_not_contains "list-runs default cutoff drops settled history" \
  $'111\tPR Verifier' "$output"
assert_contains "list-runs default cutoff names the recorded instant" \
  "using the recorded activation instant 2026-12-09T15:27:20Z" "$output"

# --- 4f. a malformed POLICY_CUTOFF exits 1 instead of widening the ---
# --- window (the same refusal contract LOOKBACK_HOURS carries)      ---
output=$(GH="$stub_403/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF="not-a-date" "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs malformed-cutoff exit" 1 "$code"
assert_contains "list-runs malformed-cutoff diagnostic" \
  "invalid POLICY_CUTOFF 'not-a-date'" "$output"

# --- list-runs: clean window is exit 0 with empty stdout ---
stub_empty="$work_dir/stub_empty"
make_stub_gh "$stub_empty" "" 0
output=$(GH="$stub_empty/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs clean-window exit" 0 "$code"
assert_not_contains "list-runs clean-window empty stdout" $'\t' "$output"

# --- list-runs: malformed created_at line is skipped, not fatal ---
stub_bad_date="$work_dir/stub_bad_date"
make_stub_gh "$stub_bad_date" "# page_runs 2
111	PR Verifier	not-a-date	branch-a
222	Greetings	2026-12-05T02:01:11Z	branch-b
" 0
output=$(GH="$stub_bad_date/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs bad-date exit" 0 "$code"
assert_not_contains "list-runs bad-date skipped" "not-a-date" "$output"
assert_contains "list-runs bad-date keeps parseable" $'222\tGreetings\t2026-12-05T02:01:11Z\tbranch-b' "$output"

# --- list-runs: pagination concatenates pages past the 100-run cap ---
# Issue #1153 (the homebrew-tap#846 class): the org-wide burst put more
# than 100 in-window pull_request_target startup_failure runs in a
# sibling repository, and this repository's own burst produced 160 runs
# over Dec 4-6; a single per_page=100 page silently truncated the
# window. A stubbed gh serving two pages (a full page of 100, then a
# partial page of 7) must yield all 107 runs: the burst report's count
# and its oldest runs (which establish burst duration) both come from
# the tail of the window.
make_page_stub_gh() {
  # make_page_stub_gh <dir> <page1_tsv_file> [<page2_tsv_file> ...]
  # Serves <page1_tsv_file> for the first gh api call, <page2_tsv_file>
  # for the second (page=2), and so on for each further page file
  # given, recording each argv to $dir/gh.argv.<n>. Calls beyond the
  # last page file fail the stub so a runaway loop is caught rather
  # than silently served empty pages.
  local dir="$1"
  shift
  mkdir -p "$dir"
  {
    printf '#!/usr/bin/env bash\n'
    # dir and the page list are the only generated parts; the quoted
    # heredoc below needs no escaping because it reads them at run
    # time rather than expanding them at generation time.
    printf "dir='%s'\n" "$dir"
    printf 'pages=('
    printf " '%s'" "$@"
    printf ')\n'
    cat <<'STUB'
# The policies endpoint answers the 403 shape the repository token
# gets live and does NOT consume a numbered page slot (list-runs
# resolves its burst cutoff there first; the walk's page numbering
# must stay keyed on run-page requests only, so this arm exits before
# the argv recording line below).
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/policies*)
      echo "gh: Resource not accessible by integration (HTTP 403)" >&2
      exit 1 ;;
  esac
done
printf '%s\n' "$*" > "$dir/gh.argv.$(ls "$dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
calls=$(ls "$dir" | grep -c '^gh\.argv\.' || true)
if [ "$calls" -ge 1 ] && [ "$calls" -le "${#pages[@]}" ]; then
  cat "${pages[$((calls - 1))]}"
  exit 0
fi
echo "unexpected extra gh api call #${calls}: $*" >&2
exit 99
STUB
  } > "$dir/gh"
  chmod +x "$dir/gh"
}

stub_pages="$work_dir/stub_pages"
mkdir -p "$stub_pages"
# 100 runs on page 1 (ids 1..100), 7 on page 2 (ids 101..107), all
# fresh relative to the huge lookback the test passes. Each page's
# leading `# page_runs <n>` marker carries the page's raw run count
# (what the real --jq emits first), so page 1 reads as full and page 2
# as partial.
{
  printf '# page_runs 100\n'
  for i in $(seq 1 100); do
    printf '%s\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-a\n' "$i"
  done
} > "$stub_pages/page1.tsv"
{
  printf '# page_runs 7\n'
  for i in $(seq 101 107); do
    printf '%s\tGreetings\t2026-12-04T13:00:00Z\tbranch-b\n' "$i"
  done
} > "$stub_pages/page2.tsv"
make_page_stub_gh "$stub_pages" "$stub_pages/page1.tsv" "$stub_pages/page2.tsv"
output=$(GH="$stub_pages/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs pagination exit" 0 "$code"
assert_contains "list-runs pagination keeps page-1 tail" $'100\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-a' "$output"
assert_contains "list-runs pagination keeps page-2 head" $'101\tGreetings\t2026-12-04T13:00:00Z\tbranch-b' "$output"
assert_contains "list-runs pagination keeps page-2 tail" $'107\tGreetings\t2026-12-04T13:00:00Z\tbranch-b' "$output"
assert_not_contains "list-runs pagination strips marker" "# page_runs" "$output"
# Count TSV run lines, not every output line: the loud
# policy-lookup fallback warning is part of the contract now (the
# policies endpoint answers the 403 shape live), and it must not
# read as an extra run.
run_total="$(printf '%s\n' "$output" | grep -c "$(printf '\t')" || true)"
if [ "$run_total" -ne 107 ]; then
  record_fail "list-runs pagination total count" \
    "expected 107 runs across both pages, got $run_total (the patrol is capped at one page of 100 - issue #1153)"
else
  record_pass "list-runs pagination total count"
fi

# page=2 must have been requested (the pagination contract itself)
second_argv="$(cat "$stub_pages/gh.argv.2")"
assert_contains "list-runs pagination requests page 2" "page=2" "$second_argv"
# the first page request must carry the server-side window filter so
# page 1 is bounded to the lookback by the API rather than by luck of
# newest-first ordering (issue #1153): a created=<timestamp>..* parameter.
first_argv="$(cat "$stub_pages/gh.argv.1")"
assert_contains "list-runs first page carries created filter" "created=" "$first_argv"
assert_contains "list-runs created filter is open-ended" "..*" "$first_argv"

# --- list-runs: a partial first page stops pagination (no page=2) ---
stub_partial="$work_dir/stub_partial"
mkdir -p "$stub_partial"
printf '# page_runs 1\n111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a\n' > "$stub_partial/page1.tsv"
: > "$stub_partial/page2.tsv"
make_page_stub_gh "$stub_partial" "$stub_partial/page1.tsv" "$stub_partial/page2.tsv"
output=$(GH="$stub_partial/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs partial-page exit" 0 "$code"
assert_contains "list-runs partial-page keeps run" $'111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a' "$output"
if [ -e "$stub_partial/gh.argv.2" ]; then
  record_fail "list-runs partial-page stops paginating" \
    "a page with fewer than per_page results is the last page; a second gh api call was made anyway"
else
  record_pass "list-runs partial-page stops paginating"
fi

# --- list-runs: a mixed-event full page keeps paginating ---
# The stop condition must compare the page's RAW run count (all
# startup_failure runs the API returned, before the pull_request_target
# filter) against per_page, not the filtered TSV line count: a full
# page whose 100 raw runs include non-PR-triggered ones (schedule,
# push) drops below 100 after the jq event filter, and comparing the
# filtered count reads it as partial and silently re-truncates the
# window the pagination opened up, oldest runs first. During the
# org-wide burst, mixed-event pages are the expected case. The stub
# serves two full raw pages (100 raw runs each, 80 pull_request_target
# each) and a genuinely partial third page: the patrol must reach page
# 3 and report all 167 in-window runs.
stub_mixed="$work_dir/stub_mixed"
mkdir -p "$stub_mixed"
{
  printf '# page_runs 100\n'
  for i in $(seq 1 80); do
    printf '%s\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-a\n' "$i"
  done
} > "$stub_mixed/page1.tsv"
{
  printf '# page_runs 100\n'
  for i in $(seq 81 160); do
    printf '%s\tPR Verifier\t2026-12-05T01:30:00Z\tbranch-c\n' "$i"
  done
} > "$stub_mixed/page2.tsv"
{
  printf '# page_runs 20\n'
  for i in $(seq 161 167); do
    printf '%s\tGreetings\t2026-12-04T13:00:00Z\tbranch-b\n' "$i"
  done
} > "$stub_mixed/page3.tsv"
# Three pages, so the two mixed-event full pages do not exhaust the
# stub before the partial one: a stub that only served two pages
# cannot distinguish "kept paginating" from "ran out of stub".
make_page_stub_gh "$stub_mixed" "$stub_mixed/page1.tsv" \
  "$stub_mixed/page2.tsv" "$stub_mixed/page3.tsv"
output=$(GH="$stub_mixed/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs mixed-event exit" 0 "$code"
assert_contains "list-runs mixed-event keeps page-1 tail" $'80\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-a' "$output"
assert_contains "list-runs mixed-event keeps page-2 head" $'81\tPR Verifier\t2026-12-05T01:30:00Z\tbranch-c' "$output"
assert_contains "list-runs mixed-event keeps page-2 tail" $'160\tPR Verifier\t2026-12-05T01:30:00Z\tbranch-c' "$output"
assert_contains "list-runs mixed-event keeps page-3 run" $'167\tGreetings\t2026-12-04T13:00:00Z\tbranch-b' "$output"
# Tab lines only, same reason as run_total above: the loud cutoff
# fallback line is not a run row.
mixed_total="$(printf '%s\n' "$output" | grep -c "$(printf '\t')" || true)"
if [ "$mixed_total" -ne 167 ]; then
  record_fail "list-runs mixed-event total count" \
    "expected 167 runs across three pages, got $mixed_total (a mixed-event full page reads as partial and stops pagination early - the issue #1153 regression)"
else
  record_pass "list-runs mixed-event total count"
fi
# page=3 must have been requested: the mixed-event full pages must not
# stop pagination at page 1 or 2.
if [ ! -e "$stub_mixed/gh.argv.3" ]; then
  record_fail "list-runs mixed-event requests page 3" \
    "a full page whose raw count is per_page must page on even when its event-filtered count is below per_page; page 3 was never requested"
else
  record_pass "list-runs mixed-event requests page 3"
fi
third_argv="$(cat "$stub_mixed/gh.argv.3")"
assert_contains "list-runs mixed-event page-3 argv" "page=3" "$third_argv"

# --- list-runs: a window the page cap cannot cover is exit 1, never a ---
# --- silent truncated report (issue #1248, the tap #905 / mcp #1516  ---
# --- contract)                                                       ---
# MAX_PAGES is 10 pages x PER_PAGE=100 raw runs. Before this guard,
# such a window stopped at 10 full pages with exit 0 and no signal
# anywhere: the workflow's run_count, the burst body's counts and the
# issue's run table all carried 1000 (a ceiling) as if it were the
# window, and the dropped runs were the oldest ones - the half that
# establishes burst duration. The stub serves 10 full raw pages (100
# runs each) with the API's own total_count for the window (1200)
# carried on every page as the `# window_total` marker: the mode must
# fail loudly with both numbers instead of reporting 1000 of 1200.
make_capped_stub_gh() {
  # make_capped_stub_gh <dir> <window_total_or_empty>
  # Serves MAX_PAGES full pages of 100 raw runs each, recording each
  # argv. When <window_total_or_empty> is non-empty, every page also
  # carries the `# window_total <n>` marker the real --jq projection
  # emits from the API response's total_count field; when empty, the
  # pages carry no total to verify against (the unverified-capped
  # case below).
  local dir="$1" window_total="$2"
  mkdir -p "$dir"
  {
    printf '#!/usr/bin/env bash\n'
    printf "dir='%s'\n" "$dir"
    printf "window_total='%s'\n" "$window_total"
    cat <<'STUB'
# The policies endpoint answers the 403 shape the repository token
# gets live and does NOT consume a numbered page slot (list-runs
# resolves its burst cutoff there first; the walk's page numbering
# must stay keyed on run-page requests only, so this arm exits before
# the argv recording line below).
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/policies*)
      echo "gh: Resource not accessible by integration (HTTP 403)" >&2
      exit 1 ;;
  esac
done
printf '%s\n' "$*" > "$dir/gh.argv.$(ls "$dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
calls=$(ls "$dir" | grep -c '^gh\.argv\.' || true)
if [ -n "$window_total" ]; then
  printf '# window_total %s\n' "$window_total"
fi
printf '# page_runs 100\n'
start=$(( (calls - 1) * 100 + 1 ))
end=$(( calls * 100 ))
for i in $(seq "$start" "$end"); do
  printf '%s\tPR Verifier\t2026-12-05T02:00:00Z\tbranch-cap\n' "$i"
done
STUB
  } > "$dir/gh"
  chmod +x "$dir/gh"
}

stub_capped="$work_dir/stub_capped"
make_capped_stub_gh "$stub_capped" "1200"
output=$(GH="$stub_capped/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs capped-window exit" 1 "$code"
assert_contains "list-runs capped-window diagnostic" \
  "page cap truncated the window" "$output"
assert_contains "list-runs capped-window names API total" \
  "the API reports 1200 startup_failure runs" "$output"
assert_contains "list-runs capped-window names fetched total" \
  "fetched only 1000" "$output"
assert_contains "list-runs capped-window names the remedy" \
  "raise MAX_PAGES" "$output"
# The run lines themselves stay off the report: the failure is the
# diagnostic on stderr, not a partial TSV an operator could mistake
# for the whole window (2>&1 in the harness merges the streams, so
# assert no run row leaks past the failure).
if [ "$(printf '%s\n' "$output" | grep -c 'branch-cap')" -ne 0 ]; then
  record_fail "list-runs capped-window emits no partial report" \
    "the capped window must fail with the diagnostic alone, not emit the 1000 fetched runs as a report"
else
  record_pass "list-runs capped-window emits no partial report"
fi

# --- list-runs: a capped window fully covered by the fetched pages ---
# --- stays exit 0 (the cap check must not false-alarm)             ---
# total_count equal to the fetched total means the window held
# exactly the runs the walk collected: the report is complete and the
# mode must not fail. This is the boundary case between "capped and
# truncated" and "capped and complete"; a guard that only keyed on
# page-count would fail here and red a healthy patrol every day the
# window happens to land on exactly MAX_PAGES x PER_PAGE runs.
stub_exact="$work_dir/stub_exact"
make_capped_stub_gh "$stub_exact" "1000"
output=$(GH="$stub_exact/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs capped-exact exit" 0 "$code"
exact_total="$(printf '%s\n' "$output" | grep -c 'branch-cap' || true)"
if [ "$exact_total" -eq 1000 ]; then
  record_pass "list-runs capped-exact total count"
else
  record_fail "list-runs capped-exact total count" \
    "expected the complete 1000-run window on stdout, got $exact_total (a fully covered capped window must report in full, not fail or truncate)"
fi

# --- list-runs: a capped window with no total_count to verify  ---
# --- against is exit 1 (unverified, not assumed complete)      ---
# The total_count cross-check needs the API response to carry the
# field. A stub (or an API variant) that omits it cannot be verified
# either way; the walk must say so and fail rather than treat the
# silence as "the window was complete" - that assumption is exactly
# the silent truncation this guard exists to close.
stub_nototal="$work_dir/stub_nototal"
make_capped_stub_gh "$stub_nototal" ""
output=$(GH="$stub_nototal/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs capped-nototal exit" 1 "$code"
assert_contains "list-runs capped-nototal diagnostic" \
  "carried no total_count to verify the window against" "$output"

# --- list-runs: a non-numeric window_total marker reads as absent ---
# A corrupt marker (`NaN`, empty digits) must not crash the -gt
# comparison mid-diagnostic: the guard treats it as absent and falls
# into the unverified-capped branch, so the failure mode stays the
# documented one instead of a bash arithmetic error whose exit status
# (0) leaks a truncated window as success.
stub_badtotal="$work_dir/stub_badtotal"
make_capped_stub_gh "$stub_badtotal" "NaN"
output=$(GH="$stub_badtotal/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs capped-badtotal exit" 1 "$code"
assert_contains "list-runs capped-badtotal diagnostic" \
  "carried no total_count to verify the window against" "$output"

# --- list-runs: the window_total marker is stripped from stdout ---
# (the TSV contract to patrol-body and the workflow's run_count must
# not see either pagination marker; the existing suite pins
# `# page_runs`, this pins its new sibling).
stub_query_wt="$work_dir/stub_query_wt"
mkdir -p "$stub_query_wt"
printf '# window_total 2\n# page_runs 2\n111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a\n112\tGreetings\t2026-12-05T02:01:11Z\tbranch-b\n' > "$stub_query_wt/page.tsv"
make_page_stub_gh "$stub_query_wt" "$stub_query_wt/page.tsv"
output=$(GH="$stub_query_wt/gh" REPOSITORY="kubestellar/console-marketplace" \
  LOOKBACK_HOURS=20000 POLICY_CUTOFF=1970-01-01T00:00:00Z \
    "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs window-total-marker exit" 0 "$code"
assert_not_contains "list-runs window-total marker stripped" "# window_total" "$output"
assert_contains "list-runs window-total keeps runs" \
  $'111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a' "$output"

# --- list-runs: failed query is exit 1, never a false all-clear ---
stub_fail="$work_dir/stub_fail"
make_stub_gh "$stub_fail" "" 1
output=$(GH="$stub_fail/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs failed-query exit" 1 "$code"
assert_contains "list-runs failed-query diagnostic" "gh api failed for repo=kubestellar/console-marketplace" "$output"

# --- list-runs: missing REPOSITORY ---
output=$("$SCRIPT" list-runs 2>&1)
code=$?
assert_exit_code "list-runs missing env exit" 1 "$code"
assert_contains "list-runs missing env message" 'missing required env var REPOSITORY' "$output"

# --- patrol-body: base case with runs and a patrol URL ---
input=$'111\tPR Verifier\t2026-12-05T02:01:12Z\tbranch-a\n112\tGreetings\t2026-12-05T02:01:11Z\tbranch-a\n113\tAI Fix with Copilot\t2026-12-05T01:30:58Z\tbranch-b\n'
output=$(printf '%s\n' "$input" | NOW="2026-12-05 04:00 UTC" \
  LOOKBACK_HOURS=26 REPOSITORY="kubestellar/console-marketplace" \
  PATROL_RUN_URL="https://github.com/kubestellar/console-marketplace/actions/runs/999" \
  "$SCRIPT" patrol-body 2>&1)
code=$?
assert_exit_code "patrol-body base exit" 0 "$code"
assert_contains "patrol-body heading" '## pull_request_target startup_failure burst' "$output"
assert_contains "patrol-body lookback line" 'in the last 26 hours' "$output"
assert_contains "patrol-body repository row" '| **Repository** | `kubestellar/console-marketplace` |' "$output"
assert_contains "patrol-body detected row" '| **Detected** | 2026-12-05 04:00 UTC |' "$output"
assert_contains "patrol-body patrol-run row" '| **Patrol run** | https://github.com/kubestellar/console-marketplace/actions/runs/999 |' "$output"
assert_contains "patrol-body run link" '[111](https://github.com/kubestellar/console-marketplace/actions/runs/111)' "$output"
assert_contains "patrol-body run row branch" '`branch-a`' "$output"
assert_contains "patrol-body counts" '**3 run(s) across 2 branch(es).**' "$output"
assert_contains "patrol-body runbook link" 'runbooks/scheduled-scan-alert-gap/incident-class.md#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows' "$output"
assert_contains "patrol-body footer" 'automatically created by the startup-failure patrol workflow' "$output"

# --- patrol-body: empty input renders zero counts, no broken table ---
output=$(printf '' | NOW="2026-12-05 04:00 UTC" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" patrol-body 2>&1)
code=$?
assert_exit_code "patrol-body empty exit" 0 "$code"
assert_contains "patrol-body empty counts" '**0 run(s) across 0 branch(es).**' "$output"
assert_not_contains "patrol-body empty no table header" '| Run | Workflow |' "$output"

# --- patrol-body: hostile branch/workflow fields are escaped ---
# head_branch comes from a PR's source branch, chosen freely by an
# outside PR author; the workflow name is repo-maintained but
# untrusted. Unescaped, either would break the inline-code span, split
# the table row and plant live link syntax in the auto-filed issue.
hostile_input=$'111\tPR Verifier\t2026-12-05T02:01:12Z\tev`il|[b](https://evil.example/x)&<i>\n112\tGr`eetings | [x](y)\t2026-12-05T02:01:11Z\tplain-branch\n'
output=$(printf '%s' "$hostile_input" | NOW="2026-12-05 04:00 UTC" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" patrol-body 2>&1)
code=$?
assert_exit_code "patrol-body hostile exit" 0 "$code"
# the branch cell stays inside one inline-code span, one table row
assert_contains "patrol-body hostile branch escaped" '`ev&#96;il\|&#91;b&#93;(https://evil.example/x)&amp;&lt;i&gt;`' "$output"
# the workflow-name cell is escaped too
assert_contains "patrol-body hostile workflow escaped" '| Gr&#96;eetings \| &#91;x&#93;(y) |' "$output"
# benign branch names render byte-identically
assert_contains "patrol-body benign branch unchanged" '`plain-branch`' "$output"
# no live markdown link syntax survives outside the patrol's own links:
# the escaped row must not contain an unescaped [b]( run link
assert_not_contains "patrol-body hostile no live link" '[b](https://evil.example/x)' "$output"
# the pipe in the branch name cannot split the row: the escaped form
# keeps the row's trailing backtick-delimited cell
assert_not_contains "patrol-body hostile no raw pipe in code span" '`ev`il' "$output"

# --- patrol-body: missing REPOSITORY ---
output=$(printf '' | "$SCRIPT" patrol-body 2>&1)
code=$?
assert_exit_code "patrol-body missing env exit" 1 "$code"
assert_contains "patrol-body missing env message" 'missing required env var REPOSITORY' "$output"

# --- check-liveness: stub shape ---
# make_liveness_gh <dir> <answers_file>
# Writes a fake `gh` that serves the newest-run created_at for each
# workflow FILE from <answers_file>: one `file<TAB>created_at` line
# per workflow (an empty created_at means zero runs ever). Each call's
# argv is recorded to $dir/gh.argv.<n> so the query shape (file key,
# per_page=1) is assertable. Anything but `gh api` is an error, same
# contract as make_stub_gh.
make_liveness_gh() {
  local dir="$1" answers="$2"
  mkdir -p "$dir"
  {
    printf '#!/usr/bin/env bash\n'
    printf "dir='%s'\n" "$dir"
    cat <<'STUB'
n=$(ls "$dir" 2>/dev/null | grep -c '^gh\.argv\.' || true)
n=$((n + 1))
printf '%s\n' "$*" > "$dir/gh.argv.$n"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
key="$(printf '%s\n' "$*" | sed -n 's|.*/actions/workflows/\([^/]*\)/runs.*|\1|p')"
answer="$(awk -F '\t' -v k="$key" '$1 == k { print $2 }' "$dir/answers.tsv")"
if [ "$(printf '%s\n' "$*" | grep -c 'actions/workflows/')" -eq 0 ] || [ -z "$key" ]; then
  echo "unexpected gh api path (not a per-workflow runs query): $*" >&2
  exit 99
fi
printf '%s' "$answer"
exit 0
STUB
  } > "$dir/gh"
  chmod +x "$dir/gh"
  cp "$answers" "$dir/answers.tsv"
}

# A fixed "now" so the age math is deterministic: everything below is
# measured against 2026-12-07 06:00 UTC. Fresh daily = 5h old; late
# daily = 72h old (limit 60h); fresh weekly = 100h old; late weekly =
# 250h old (limit 204h); the patrol entry has zero runs (the state it
# sat in between its landing and its first cron).
LIVENESS_NOW="2026-12-07 06:00 UTC"

# --- check-liveness: clean window (fresh dailies and weeklies) ---
stub_fresh="$work_dir/stub_fresh"
cat > "$work_dir/answers_fresh.tsv" <<'ANSWERS'
stale.yml	2026-12-07T01:00:00Z
marketplace-auto-qa.yml	2026-12-06T06:16:38Z
console-registry-drift.yml	2026-12-06T07:05:09Z
console-render-smoke.yml	2026-12-07T01:44:16Z
startup-failure-patrol.yml	2026-12-07T05:50:00Z
fuzz.yml	2026-12-03T03:00:00Z
codeql.yml	2026-12-03T04:00:00Z
scorecard.yml	2026-12-03T06:00:00Z
ANSWERS
make_liveness_gh "$stub_fresh" "$work_dir/answers_fresh.tsv"
output=$(GH="$stub_fresh/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="$LIVENESS_NOW" "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness clean exit" 0 "$code"
assert_not_contains "check-liveness clean no late line" "is " "$output"
if [ -n "$(printf '%s\n' "$output" | grep -v '^\s*$')" ]; then
  record_fail "check-liveness clean empty stdout" "a clean window must print nothing, got: $output"
else
  record_pass "check-liveness clean empty stdout"
fi
# exactly one query per watched workflow, eight of them
query_count=0
for f in "$stub_fresh"/gh.argv.*; do
  [ -e "$f" ] && query_count=$((query_count + 1))
done
if [ "$query_count" -ne 8 ]; then
  record_fail "check-liveness queries every watched workflow" \
    "expected 8 per-workflow queries (one per watch-table row), got $query_count"
else
  record_pass "check-liveness queries every watched workflow"
fi
# the query shape: keyed by workflow FILE (a display-name path 404s,
# verified live when this landed) and per_page=1 (only the newest run
# is the signal)
first_liveness_argv="$(cat "$stub_fresh/gh.argv.1")"
assert_contains "check-liveness argv workflow-file key" "actions/workflows/stale.yml/runs" "$first_liveness_argv"
assert_contains "check-liveness argv per_page=1" "per_page=1" "$first_liveness_argv"
assert_contains "check-liveness argv newest-run projection" '.workflow_runs[0].created_at' "$first_liveness_argv"

# --- check-liveness: late daily, late weekly, and zero-runs patrol ---
stub_late="$work_dir/stub_late"
cat > "$work_dir/answers_late.tsv" <<'ANSWERS'
stale.yml	2026-12-07T01:00:00Z
marketplace-auto-qa.yml	2026-12-04T06:16:38Z
console-registry-drift.yml	2026-12-06T07:05:09Z
console-render-smoke.yml	2026-12-07T01:44:16Z
startup-failure-patrol.yml
fuzz.yml	2026-12-03T03:00:00Z
codeql.yml	2026-11-27T04:00:00Z
scorecard.yml	2026-12-03T06:00:00Z
ANSWERS
make_liveness_gh "$stub_late" "$work_dir/answers_late.tsv"
output=$(GH="$stub_late/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="$LIVENESS_NOW" PATROL_RUN_URL="https://github.com/kubestellar/console-marketplace/actions/runs/999" \
  "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness late exit" 0 "$code"
# the header block opens the output (a reader landing on the auto-filed
# issue needs the class explanation, not just the alarm)
assert_contains "check-liveness heading" '## Scheduled workflow not running (liveness)' "$output"
assert_contains "check-liveness header repository row" '| **Repository** | `kubestellar/console-marketplace` |' "$output"
assert_contains "check-liveness header detected row" '| **Detected** | 2026-12-07 06:00 UTC |' "$output"
assert_contains "check-liveness header patrol-run row" '| **Patrol run** | https://github.com/kubestellar/console-marketplace/actions/runs/999 |' "$output"
# the late daily: Marketplace Auto-QA's newest run 2026-12-04T06:16:38Z
# is 71h old at 2026-12-07 06:00 UTC, past the 60h (24h + 36h) limit
assert_contains "check-liveness late daily line" '- `Marketplace Auto-QA` (`marketplace-auto-qa.yml`): newest run 2026-12-04T06:16:38Z is 71h old (limit 60h = 24h period + 36h grace)' "$output"
# the late weekly: CodeQL's newest run 2026-11-27T04:00:00Z is 242h
# old, past the 204h (168h + 36h) limit - the weekly limit must not be
# read as the daily one
assert_contains "check-liveness late weekly line" '- `CodeQL Analysis` (`codeql.yml`): newest run 2026-11-27T04:00:00Z is 242h old (limit 204h = 168h period + 36h grace)' "$output"
# the zero-runs workflow reads as never-executed, not as a parse error
assert_contains "check-liveness zero-runs line" '- `Startup Failure Patrol` (`startup-failure-patrol.yml`): **no runs found** (never executed; expected only between its landing and its first cron)' "$output"
# a fresh daily and a fresh weekly stay silent
assert_not_contains "check-liveness fresh daily silent" '`Stale Issues`' "$output"
assert_not_contains "check-liveness fresh weekly silent" '`JSON Fuzzing`' "$output"
# exactly three late lines (the auto-qa, codeql and patrol entries)
late_lines="$(printf '%s\n' "$output" | grep -c '^- ' || true)"
if [ "$late_lines" -ne 3 ]; then
  record_fail "check-liveness late line count" \
    "expected exactly 3 late lines (auto-qa, codeql, patrol), got $late_lines"
else
  record_pass "check-liveness late line count"
fi

# --- check-liveness: a boundary run exactly at the limit is late ---
# The limit is inclusive (>=): a workflow whose newest run is exactly
# period + grace old has already missed its next scheduled slot, which
# is the definition of late. 60h-old daily at the fixed now.
stub_boundary="$work_dir/stub_boundary"
cat > "$work_dir/answers_boundary.tsv" <<'ANSWERS'
stale.yml	2026-12-04T18:00:00Z
marketplace-auto-qa.yml	2026-12-07T05:00:00Z
console-registry-drift.yml	2026-12-07T05:00:00Z
console-render-smoke.yml	2026-12-07T05:00:00Z
startup-failure-patrol.yml	2026-12-07T05:50:00Z
fuzz.yml	2026-12-07T05:00:00Z
codeql.yml	2026-12-07T05:00:00Z
scorecard.yml	2026-12-07T05:00:00Z
ANSWERS
make_liveness_gh "$stub_boundary" "$work_dir/answers_boundary.tsv"
output=$(GH="$stub_boundary/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="$LIVENESS_NOW" "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness boundary exit" 0 "$code"
assert_contains "check-liveness boundary line is late" '- `Stale Issues` (`stale.yml`): newest run 2026-12-04T18:00:00Z is 60h old (limit 60h = 24h period + 36h grace)' "$output"

# --- check-liveness: a failed query is exit 1, never a false all-clear ---
stub_liveness_fail="$work_dir/stub_liveness_fail"
cat > "$work_dir/answers_fail.tsv" <<'ANSWERS'
stale.yml	2026-12-07T01:00:00Z
ANSWERS
make_liveness_gh "$stub_liveness_fail" "$work_dir/answers_fail.tsv"
# rewrite the stub's gh to always fail after recording argv
cat > "$stub_liveness_fail/gh" <<'FAILSTUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_liveness_fail_dir_placeholder/gh.argv.1"
echo "gh: Not Found (HTTP 404)" >&2
exit 1
FAILSTUB
sed -i "s|stub_liveness_fail_dir_placeholder|$stub_liveness_fail|" "$stub_liveness_fail/gh"
chmod +x "$stub_liveness_fail/gh"
output=$(GH="$stub_liveness_fail/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="$LIVENESS_NOW" "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness failed-query exit" 1 "$code"
assert_contains "check-liveness failed-query diagnostic" "gh api failed for workflow=stale.yml" "$output"

# --- check-liveness: missing REPOSITORY ---
output=$(GH="$stub_fresh/gh" NOW="$LIVENESS_NOW" "$SCRIPT" check-liveness 2>&1)
code=$?
assert_exit_code "check-liveness missing env exit" 1 "$code"
assert_contains "check-liveness missing env message" 'missing required env var REPOSITORY' "$output"

# --- stuck-queued-count (issue #1308, the run-that-never-starts class) ---
# The tap/mcp sibling shape (PR #973 / #1552): the mode counts runs
# still `queued` older than the threshold over a server-side closed
# window, reading the API's own total_count so no page cap can
# undercount it. The stub gh records argv to gh.argv so the query
# shape is assertable; the TSV parameter it prints is the raw count
# the mode must parse (a number, or garbage for the unparsable cases).
stub_stuck="$work_dir/stub_stuck"
make_stub_gh "$stub_stuck" "28" 0
output=$(GH="$stub_stuck/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1)
code=$?
# s3: the live instance's shape - a non-zero count is the detected
# state, not a failure.
assert_exit_code "stuck-queued non-zero count is not a failure" 0 "$code"
assert_contains "stuck-queued non-zero count line" "run_count=28" "$output"

argv="$(cat "$stub_stuck/gh.argv")"
# s1: the endpoint must keep the status filter, the closed window and
# the server-computed total_count shape (per_page=1 is the ceiling
# bypass: the API counts what the client never fetches).
assert_contains "stuck-queued argv api endpoint" "repos/kubestellar/console-marketplace/actions/runs?status=queued&created=*.." "$argv"
assert_contains "stuck-queued argv page size" "per_page=1" "$argv"
assert_contains "stuck-queued argv reads total_count" '.total_count' "$argv"

# s2: stdout alone is exactly the count line (single-line contract);
# the combined-capture check below pins that gh's stderr cannot enter
# the count (the multi-line-total trap).
stub_stuck_lines="$work_dir/stub_stuck_lines"
make_stub_gh "$stub_stuck_lines" "7" 0
raw_stdout=$(GH="$stub_stuck_lines/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>/dev/null)
stuck_line_count="$(printf '%s' "$raw_stdout" | grep -c . || true)"
if [ "$stuck_line_count" -eq 1 ]; then
  record_pass "stuck-queued single-line contract"
else
  record_fail "stuck-queued single-line contract" "expected exactly one stdout line, got $stuck_line_count: $raw_stdout"
fi

# s4: a zero count is a clean queue: exit 0.
stub_stuck_clean="$work_dir/stub_stuck_clean"
make_stub_gh "$stub_stuck_clean" "0" 0
output=$(GH="$stub_stuck_clean/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued zero-count exit" 0 "$code"
assert_contains "stuck-queued zero-count line" "run_count=0" "$output"

# s5: a failed query is fatal, prints NO count line, and the
# diagnostic names the repo, the status filter and the window.
stub_stuck_dead="$work_dir/stub_stuck_dead"
make_stub_gh "$stub_stuck_dead" "gh: authentication failed" 1
output=$(GH="$stub_stuck_dead/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued failed-query exit" 1 "$code"
assert_contains "stuck-queued failed-query diagnostic names the repo" "repo=kubestellar/console-marketplace" "$output"
assert_contains "stuck-queued failed-query diagnostic names the status filter" "status=queued" "$output"
assert_contains "stuck-queued failed-query diagnostic names the window" "window=*.." "$output"
assert_not_contains "stuck-queued failed-query prints no count line" "run_count=" "$output"

# s6: an unparsable total_count (the null a broken --jq returns, or a
# stub-drifted string) is fatal, never a count.
stub_stuck_badjson="$work_dir/stub_stuck_badjson"
make_stub_gh "$stub_stuck_badjson" "null" 0
output=$(GH="$stub_stuck_badjson/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued unparsable-total exit" 1 "$code"
assert_contains "stuck-queued unparsable-total diagnostic" "unparsable total_count" "$output"
assert_not_contains "stuck-queued unparsable-total prints no count line" "run_count=" "$output"

# s7: a non-numeric STUCK_THRESHOLD_HOURS refuses loudly instead of
# letting `date -u -d` fail into an empty-window false all-clear.
output=$(GH="$stub_stuck/gh" REPOSITORY="kubestellar/console-marketplace" \
  STUCK_THRESHOLD_HOURS="six" "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued non-numeric-threshold exit" 1 "$code"
assert_contains "stuck-queued non-numeric-threshold message" "STUCK_THRESHOLD_HOURS must be a positive integer" "$output"
assert_not_contains "stuck-queued non-numeric-threshold prints no count line" "run_count=" "$output"

# s8: missing REPOSITORY is the required-env-var refusal.
output=$(GH="$stub_stuck/gh" "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued missing-env exit" 1 "$code"
assert_contains "stuck-queued missing-env message" "missing required env var REPOSITORY" "$output"

# s9: the threshold override reaches the query - the window moves
# earlier than the 6h default (the same discrimination the LOOKBACK
# cases apply to list-runs).
stub_stuck_win="$work_dir/stub_stuck_win"
make_stub_gh "$stub_stuck_win" "0" 0
output=$(GH="$stub_stuck_win/gh" REPOSITORY="kubestellar/console-marketplace" \
  STUCK_THRESHOLD_HOURS=48 "$SCRIPT" stuck-queued-count 2>&1)
code=$?
assert_exit_code "stuck-queued threshold-override exit" 0 "$code"
assert_contains "stuck-queued threshold override reaches the query" \
  "created=*.." "$(cat "$stub_stuck_win/gh.argv")"
win_default="$(sed -n 's/.*created=\*\.\.\([^ ]*\).*/\1/p' "$stub_stuck/gh.argv")"
win_overridden="$(sed -n 's/.*created=\*\.\.\([^ ]*\).*/\1/p' "$stub_stuck_win/gh.argv")"
if [ -n "$win_default" ] && [ -n "$win_overridden" ] && [ "$win_overridden" != "$win_default" ]; then
  record_pass "stuck-queued threshold override changes the window"
else
  record_fail "stuck-queued threshold override changes the window" \
    "expected distinct windows, got default='$win_default' overridden='$win_overridden'"
fi

# s10: a gh that succeeds while warning on stderr keeps stdout exactly
# the count line and passes the warning through to stderr (the s2
# trap, discriminated: the stub prints a warning line to stderr and
# the count to stdout).
stub_stuck_warn="$work_dir/stub_stuck_warn"
mkdir -p "$stub_stuck_warn"
cat > "$stub_stuck_warn/gh" <<STUB
#!/usr/bin/env bash
printf '%s\n' "\$*" > "$stub_stuck_warn/gh.argv"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
echo "gh: warning: rate limit advice" >&2
printf '3'
exit 0
STUB
chmod +x "$stub_stuck_warn/gh"
stuck_stdout=$(GH="$stub_stuck_warn/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>/dev/null)
stuck_stderr=$(GH="$stub_stuck_warn/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" stuck-queued-count 2>&1 >/dev/null)
if [ "$stuck_stdout" = "run_count=3" ]; then
  record_pass "stuck-queued warn-on-stderr keeps stdout exactly the count line"
else
  record_fail "stuck-queued warn-on-stderr keeps stdout exactly the count line" "stdout was '$stuck_stdout'"
fi
assert_contains "stuck-queued warn-on-stderr passes the warning through" \
  "rate limit advice" "$stuck_stderr"

# --- badge-ratchet (issue #1334, the retired-workflow badge ratchet) ---
# The owner ruling's shape ("record the baseline now, fail only on
# increases, warning-only for one release then enforce"): the mode
# counts the retired Unit Tests workflow's failure-conclusion runs
# (the red-run census the badge summarizes) and compares it against
# the committed baseline. The stub gh records argv to gh.argv so the
# query shape is assertable; the TSV parameter it prints is the raw
# total_count the mode must parse.
stub_badge="$work_dir/stub_badge"
make_stub_gh "$stub_badge" "1" 0
output=$(GH="$stub_badge/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
# b1/b2: the recorded state passes - a count AT the baseline is the
# debt the ratchet carries (the jscpd-baseline shape), and the record
# line names both halves of the comparison.
assert_exit_code "badge-ratchet at-baseline exit" 0 "$code"
assert_contains "badge-ratchet at-baseline count line" "red_runs=1" "$output"
assert_contains "badge-ratchet at-baseline summary record" "BADGE_RATCHET_SUMMARY:" "$output"
assert_contains "badge-ratchet at-baseline record names the baseline" '"baseline":"1"' "$output"
assert_contains "badge-ratchet at-baseline record names the workflow" '"workflow":"unit-tests.yml"' "$output"

argv="$(cat "$stub_badge/gh.argv")"
# b3: the query must key on the retired workflow's runs endpoint with
# the failure status filter and the server-computed total_count shape
# (per_page=1 is the ceiling bypass, the stuck-queued-count shape).
assert_contains "badge-ratchet argv api endpoint" "repos/kubestellar/console-marketplace/actions/workflows/unit-tests.yml/runs?status=failure" "$argv"
assert_contains "badge-ratchet argv page size" "per_page=1" "$argv"
assert_contains "badge-ratchet argv reads total_count" '.total_count' "$argv"

# b4: a count BELOW the baseline (the post-dispatch state: a passing
# run recorded, zero failures left) is a ratchet-down notice, exit 0 -
# the ratchet never fails on decreases.
stub_badge_below="$work_dir/stub_badge_below"
make_stub_gh "$stub_badge_below" "0" 0
output=$(GH="$stub_badge_below/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet below-baseline exit" 0 "$code"
assert_contains "badge-ratchet below-baseline count line" "red_runs=0" "$output"
assert_contains "badge-ratchet below-baseline info record" '"level":"info"' "$output"

# b5: an INCREASE with the grace period open (the default,
# BADGE_RATCHET_WARNING_ONLY=true) warns and exits 0 - the ruling's
# one-release warning-only window, the #1200 WARNING_ONLY shape.
stub_badge_up="$work_dir/stub_badge_up"
make_stub_gh "$stub_badge_up" "2" 0
output=$(GH="$stub_badge_up/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet increase warning-only exit" 0 "$code"
assert_contains "badge-ratchet increase warning-only count line" "red_runs=2" "$output"
assert_contains "badge-ratchet increase warning-only emits the workflow warning" "::warning::badge-ratchet" "$output"
assert_contains "badge-ratchet increase warning-only names the ratchet" "issue #1334" "$output"
assert_contains "badge-ratchet increase warning-only record carries the grace state" '"warning_only":"true"' "$output"
assert_contains "badge-ratchet increase warning-only record is warning level" '"level":"warning"' "$output"
assert_contains "badge-ratchet increase warning-only names the maintainer dispatch" "gh workflow run unit-tests.yml" "$output"

# b6: the enforcement flip - the same increase with
# BADGE_RATCHET_WARNING_ONLY=false exits 1 (the flip is one line, and
# these same cases must hold on both sides of it).
output=$(GH="$stub_badge_up/gh" REPOSITORY="kubestellar/console-marketplace" \
  BADGE_RATCHET_WARNING_ONLY=false "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet increase enforced exit" 1 "$code"
assert_contains "badge-ratchet increase enforced diagnostic" "increased: 2 > baseline 1" "$output"
assert_contains "badge-ratchet increase enforced record is error level" '"level":"error"' "$output"
assert_contains "badge-ratchet increase enforced record carries the flipped state" '"warning_only":"false"' "$output"

# b7: a failed query is fatal, prints NO count line, and the
# diagnostic names the repo, the workflow and the status filter.
stub_badge_dead="$work_dir/stub_badge_dead"
make_stub_gh "$stub_badge_dead" "gh: authentication failed" 1
output=$(GH="$stub_badge_dead/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet failed-query exit" 1 "$code"
assert_contains "badge-ratchet failed-query diagnostic names the repo" "repo=kubestellar/console-marketplace" "$output"
assert_contains "badge-ratchet failed-query diagnostic names the workflow" "workflow=unit-tests.yml" "$output"
assert_contains "badge-ratchet failed-query diagnostic names the status filter" "status=failure" "$output"
assert_not_contains "badge-ratchet failed-query prints no count line" "red_runs=" "$output"

# b8: an unparsable total_count (null, non-numeric) is fatal, never a
# count - a corrupt response must not read as an at-baseline pass.
stub_badge_badjson="$work_dir/stub_badge_badjson"
make_stub_gh "$stub_badge_badjson" "null" 0
output=$(GH="$stub_badge_badjson/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet unparsable-total exit" 1 "$code"
assert_contains "badge-ratchet unparsable-total diagnostic" "unparsable total_count" "$output"
assert_not_contains "badge-ratchet unparsable-total prints no count line" "red_runs=" "$output"

# b9: a non-numeric BADGE_RATCHET_BASELINE refuses loudly instead of
# letting the integer comparison fail into a false verdict (the
# malformed-STUCK_THRESHOLD_HOURS refusal shape).
output=$(GH="$stub_badge/gh" REPOSITORY="kubestellar/console-marketplace" \
  BADGE_RATCHET_BASELINE="one" "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet non-numeric-baseline exit" 1 "$code"
assert_contains "badge-ratchet non-numeric-baseline message" "BADGE_RATCHET_BASELINE must be a non-negative integer" "$output"
assert_not_contains "badge-ratchet non-numeric-baseline prints no count line" "red_runs=" "$output"

# b10: missing REPOSITORY is the required-env-var refusal.
output=$(GH="$stub_badge/gh" "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet missing-env exit" 1 "$code"
assert_contains "badge-ratchet missing-env message" "missing required env var REPOSITORY" "$output"

# b11: the baseline override reaches the comparison - the same stub
# census (2) that warns at the default baseline 1 passes when the
# baseline is carried to 2, proving the env var is read and the
# comparison is against the carried value, not the default.
output=$(GH="$stub_badge_up/gh" REPOSITORY="kubestellar/console-marketplace" \
  BADGE_RATCHET_BASELINE=2 "$SCRIPT" badge-ratchet 2>&1)
code=$?
assert_exit_code "badge-ratchet baseline-override exit" 0 "$code"
assert_contains "badge-ratchet baseline override reaches the comparison" \
  '"baseline":"2"' "$output"

# --- error contract: unknown mode and no mode ---
output=$("$SCRIPT" bogus-mode 2>&1)
code=$?
assert_exit_code "unknown mode exit" 1 "$code"
assert_contains "unknown mode message" "unknown mode 'bogus-mode'" "$output"
assert_contains "unknown mode names check-liveness" "check-liveness" "$output"
assert_contains "unknown mode names stuck-queued-count" "stuck-queued-count" "$output"
assert_contains "unknown mode names badge-ratchet" "badge-ratchet" "$output"
assert_contains "unknown mode names merged-fork-unvalidated-count" "merged-fork-unvalidated-count" "$output"

output=$("$SCRIPT" 2>&1)
code=$?
assert_exit_code "no mode exit" 1 "$code"
assert_contains "no mode message" "unknown mode ''" "$output"
assert_contains "unknown mode names check-issue-urls" "check-issue-urls" "$output"

# --- select-tracker (issue #1245, the dedup-selection leg) ---
# The four alerting workflow sites each pasted the search-then-reduce
# block inline and it drifted between the two commits of #1244; the
# mode is the extracted copy, so these cases pin its contract the way
# the workflow sites' behavior was pinned, plus the stderr/stdout
# split the inline copies could not guarantee.
#
# make_stub_gh_issue_list <dir> <post_jq_output> <exit_code>
# Writes a fake gh that answers ONLY a `gh issue list` invocation
# (argv recorded to $dir/gh.argv), printing <post_jq_output> - the
# output gh itself produces AFTER applying its --jq filter, so the
# fixture pins the reduce-to-one jq's RESULT (the [number, warning]
# pair, a bare number array, or []) rather than re-implementing gh's
# filter application - and exiting <exit_code>; anything else fails
# the stub so a mode regression that switches to a different gh
# subcommand is caught. The argv recording still carries the REAL jq
# text, so the query-shape pins below hold.
make_stub_gh_issue_list() {
  local dir="$1" json="$2" exit_code="$3"
  mkdir -p "$dir"
  # The fixture body is single-quoted inside the generated stub
  # (json fixtures carry double quotes and parens the shell would
  # otherwise parse), with the single quotes inside the fixture
  # escaped the '\'' way.
  local quoted_json
  quoted_json="$(printf "%s" "$json" | sed "s/'/'\\\\''/g")"
  cat > "$dir/gh" <<STUB
#!/usr/bin/env bash
printf '%s\n' "\$*" > "$dir/gh.argv"
if [ "\$1" != "issue" ] || [ "\$2" != "list" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
printf '%s' '${quoted_json}'
exit $exit_code
STUB
  chmod +x "$dir/gh"
}

# The multi-match fixture: the reduce-to-one jq's output for two open
# issues under the exact dedup title (the 2026-12-08 #1192/#1238 flap
# state the contract exists for): the oldest number paired with the
# ::warning:: line that names every match and cites the runbook.
stub_multi="$work_dir/stub_select_multi"
make_stub_gh_issue_list "$stub_multi" '[1192,"::warning::title dedup matched 2 open issues (1192, 1238); acting on the oldest only - see runbooks/scheduled-scan-alert-gap/README.md on tracker flaps"]' 0
stdout_only=$(GH="$stub_multi/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>/dev/null)
code=$?
stderr_only=$(GH="$stub_multi/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>&1 >/dev/null)
assert_exit_code "select-tracker multi-match exit" 0 "$code"
assert_contains "select-tracker multi-match reduces to oldest" "1192" "$stdout_only"
assert_not_contains "select-tracker multi-match stdout is one number only" $'1238' "$(printf '%s' "$stdout_only" | tail -n +2)"
assert_contains "select-tracker multi-match warns on stderr" "title dedup matched 2 open issues (1192, 1238); acting on the oldest only" "$stderr_only"
assert_contains "select-tracker warning cites the runbook" "see runbooks/scheduled-scan-alert-gap/README.md on tracker flaps" "$stderr_only"
assert_not_contains "select-tracker warning never on stdout" "::warning::" "$stdout_only"
argv="$(cat "$stub_multi/gh.argv")"
assert_contains "select-tracker argv issue list" "issue list" "$argv"
assert_contains "select-tracker argv repo" "--repo kubestellar/console-marketplace" "$argv"
assert_contains "select-tracker argv state" "--state open" "$argv"
assert_contains "select-tracker argv default label" "--label workflow-failure" "$argv"
assert_contains "select-tracker argv title search" "in:title" "$argv"
assert_contains "select-tracker argv json fields" "--json number,title" "$argv"
assert_contains "select-tracker argv reduce jq" "select(.title == env.SEARCH_TITLE)" "$argv"
assert_contains "select-tracker argv oldest-only jq" "sort | .[0]" "$argv"

# LABEL is overridable (a future caller filtering on another label
# must not be forced through the default).
stub_label="$work_dir/stub_select_label"
make_stub_gh_issue_list "$stub_label" '[7]' 0
output=$(GH="$stub_label/gh" REPOSITORY="kubestellar/console-marketplace" \
  LABEL="other-label" SEARCH_TITLE="T" "$SCRIPT" select-tracker 2>/dev/null)
code=$?
assert_exit_code "select-tracker label override exit" 0 "$code"
assert_contains "select-tracker label override argv" "--label other-label" "$(cat "$stub_label/gh.argv")"
assert_contains "select-tracker label override passes number" "7" "$output"

# The single-match fixture: the jq's output for one open issue - a
# bare number array, no warning anywhere.
stub_single="$work_dir/stub_select_single"
make_stub_gh_issue_list "$stub_single" '[41]' 0
stdout_only=$(GH="$stub_single/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>/dev/null)
code=$?
stderr_only=$(GH="$stub_single/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>&1 >/dev/null)
assert_exit_code "select-tracker single-match exit" 0 "$code"
assert_contains "select-tracker single-match prints the number" "41" "$stdout_only"
assert_not_contains "select-tracker single-match no warning" "::warning::" "$stderr_only"

# The empty-match fixture: no open issue carries the title - empty
# stdout, exit 0 (no-open-issue is an output, not a failure).
stub_none="$work_dir/stub_select_none"
make_stub_gh_issue_list "$stub_none" '[]' 0
output=$(GH="$stub_none/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="No such title" "$SCRIPT" select-tracker 2>/dev/null)
code=$?
assert_exit_code "select-tracker empty-match exit" 0 "$code"
assert_not_contains "select-tracker empty-match prints nothing" "1" "$output"
if [ -z "$(printf '%s' "$output" | tr -d '[:space:]')" ]; then
  record_pass "select-tracker empty-match stdout empty"
else
  record_fail "select-tracker empty-match stdout empty" "expected no stdout, got: $output"
fi

# A failed query is fatal: exit 1 with a diagnostic naming the repo
# and the title, so a dead dedup never reads as no-open-issue (the
# same exit contract every querying mode carries).
stub_dead="$work_dir/stub_select_dead"
make_stub_gh_issue_list "$stub_dead" 'gh: HTTP 403' 1
output=$(GH="$stub_dead/gh" REPOSITORY="kubestellar/console-marketplace" \
  SEARCH_TITLE="Workflow failure: pull_request_target startup_failure burst" \
  "$SCRIPT" select-tracker 2>&1)
code=$?
assert_exit_code "select-tracker failed-query exit" 1 "$code"
assert_contains "select-tracker failed-query diagnostic" "gh issue list failed for repo=kubestellar/console-marketplace" "$output"
assert_contains "select-tracker failed-query names the title" 'title="Workflow failure: pull_request_target startup_failure burst"' "$output"

# Missing SEARCH_TITLE exits 1 with the required-env-var message
# (the default search would silently dedup against the wrong title).
# REPOSITORY is provided so the SEARCH_TITLE check is the one that
# fires; a stub is used to prove the guard fires before any gh call.
stub_nosearch="$work_dir/stub_select_nosearch"
make_stub_gh_issue_list "$stub_nosearch" '[1]' 0
output=$(GH="$stub_nosearch/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" select-tracker 2>&1)
code=$?
assert_exit_code "select-tracker missing env exit" 1 "$code"
assert_contains "select-tracker missing env message" "missing required env var SEARCH_TITLE" "$output"
if [ -e "$stub_nosearch/gh.argv" ]; then
  record_fail "select-tracker missing env no query" "the guard must fire before any gh call; a gh argv was recorded anyway"
else
  record_pass "select-tracker missing env no query"
fi

# --- check-issue-urls (issue #1202, the stale-tracker class) ---
# The funnel class has been hand-fixed twice (#1121: 30 help-wanted
# entries at closed issues; #1194: the remaining 4 repointed at fresh
# trackers #1195-#1198) and this mode is the guard. The unit-testable
# core: given a registry fixture and a stubbed issue-state map, the
# mode reports exactly the closed-target help-wanted entries and no
# others.

# make_issue_url_gh <dir> <answers_file>
# Writes a fake `gh` that serves the state for each issues/<n> query
# from <answers_file>: one `api-path<TAB>state` line per issue (the
# api path is repos/kubestellar/<repo>/issues/<n>, exactly what the
# mode derives from the issueUrl). Each call's argv is recorded to
# $dir/gh.argv.<n> so the query shape is assertable. Anything but
# `gh api` is an error, same contract as make_liveness_gh.
make_issue_url_gh() {
  local dir="$1" answers="$2"
  mkdir -p "$dir"
  {
    printf '#!/usr/bin/env bash\n'
    printf "dir='%s'\n" "$dir"
    cat <<'STUB'
n=$(ls "$dir" 2>/dev/null | grep -c '^gh\.argv\.' || true)
n=$((n + 1))
printf '%s\n' "$*" > "$dir/gh.argv.$n"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
# The mode calls: gh api <api-path> --jq '.state' - the api path is $2.
answer="$(awk -F '\t' -v k="$2" '$1 == k { print $2 }' "$dir/answers.tsv")"
if [ -z "$answer" ]; then
  echo "no stubbed answer for $2" >&2
  exit 98
fi
printf '%s' "$answer"
exit 0
STUB
  } > "$dir/gh"
  chmod +x "$dir/gh"
  cp "$answers" "$dir/answers.tsv"
}

# write_registry_fixture <path> <entries-tsv>
# Writes a minimal registry.json whose presets carry the id/status/
# issueUrl rows from <entries-tsv> (id<TAB>status<TAB>issueUrl per
# line), so the mode's selection logic runs against real JSON.
write_registry_fixture() {
  local path="$1" entries="$2"
  python3 - "$path" "$entries" <<'PYFX'
import json, sys
path, entries_path = sys.argv[1], sys.argv[2]
presets = []
with open(entries_path) as f:
    for line in f:
        line = line.rstrip("\n")
        if not line:
            continue
        entry_id, status, issue_url = line.split("\t")
        presets.append({"id": entry_id, "status": status, "issueUrl": issue_url})
with open(path, "w") as f:
    json.dump({"version": 1, "items": [], "presets": presets}, f, indent=2)
PYFX
}

# Fixture: two help-wanted entries (one open tracker, one closed) and
# one available entry at a closed issue - the #1121 history ruling
# that must NOT be reported (available entries are not the funnel's
# live surface).
issue_fixture_dir="$work_dir/issue_urls"
mkdir -p "$issue_fixture_dir"
cat > "$issue_fixture_dir/entries.tsv" <<'FIXENTRIES'
cncf-open-card	help-wanted	https://github.com/kubestellar/console-marketplace/issues/1195
cncf-stale-card	help-wanted	https://github.com/kubestellar/console-marketplace/issues/41
cncf-history-card	available	https://github.com/kubestellar/console-marketplace/issues/46
FIXENTRIES
write_registry_fixture "$issue_fixture_dir/registry.json" "$issue_fixture_dir/entries.tsv"
# Issue-state answers: 1195 open (the live tracker), 41 closed (the
# stale one), 46 closed (but its entry is available, so never queried
# and never reported).
cat > "$issue_fixture_dir/answers.tsv" <<'FIXANSWERS'
repos/kubestellar/console-marketplace/issues/1195	open
repos/kubestellar/console-marketplace/issues/41	closed
repos/kubestellar/console-marketplace/issues/46	closed
FIXANSWERS
make_issue_url_gh "$issue_fixture_dir/stub" "$issue_fixture_dir/answers.tsv"

# --- check-issue-urls: reports exactly the closed help-wanted tracker ---
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry.json" \
  REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-08 09:00 UTC" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls mixed exit" 0 "$code"
assert_contains "check-issue-urls reports the stale entry" 'registry entry `cncf-stale-card` points at https://github.com/kubestellar/console-marketplace/issues/41, which is **closed**' "$output"
assert_not_contains "check-issue-urls omits the open tracker" 'cncf-open-card' "$output"
assert_not_contains "check-issue-urls omits the available-history entry" 'cncf-history-card' "$output"
# the header opens the report with the class explanation
assert_contains "check-issue-urls header present" '## Marketplace Contribute funnel: stale tracker links' "$output"
assert_contains "check-issue-urls header repository" '| **Repository** | `kubestellar/console-marketplace` |' "$output"
assert_contains "check-issue-urls header detected" '| **Detected** | 2026-12-08 09:00 UTC |' "$output"

# the mode queried exactly the two help-wanted entries, never the
# available one: the #1121 history ruling is a status filter, not a
# query-everything-and-filter-output
queried=0
for f in "$issue_fixture_dir/stub"/gh.argv.*; do
  [ -e "$f" ] && queried=$((queried + 1))
done
if [ "$queried" -eq 2 ]; then
  record_pass "check-issue-urls queries only help-wanted entries"
else
  record_fail "check-issue-urls queries only help-wanted entries" \
    "expected 2 queries (the two help-wanted entries), got $queried"
fi

# --- check-issue-urls: clean window prints nothing, exits 0 ---
cat > "$issue_fixture_dir/entries_clean.tsv" <<'CLEANENTRIES'
cncf-open-card	help-wanted	https://github.com/kubestellar/console-marketplace/issues/1195
cncf-history-card	available	https://github.com/kubestellar/console-marketplace/issues/46
CLEANENTRIES
write_registry_fixture "$issue_fixture_dir/registry_clean.json" "$issue_fixture_dir/entries_clean.tsv"
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_clean.json" \
  REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-08 09:00 UTC" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls clean exit" 0 "$code"
if [ -n "$(printf '%s\n' "$output" | grep -v '^\s*$')" ]; then
  record_fail "check-issue-urls clean empty stdout" "a clean window must print nothing, got: $output"
else
  record_pass "check-issue-urls clean empty stdout"
fi

# --- check-issue-urls: a failed gh query exits 1 (no false all-clear) ---
issue_fail_dir="$work_dir/issue_urls_fail"
mkdir -p "$issue_fail_dir"
cat > "$issue_fail_dir/gh" <<'FAILSTUB2'
#!/usr/bin/env bash
echo "gh: Bad credentials (HTTP 401)" >&2
exit 1
FAILSTUB2
chmod +x "$issue_fail_dir/gh"
output=$(GH="$issue_fail_dir/gh" REGISTRY_PATH="$issue_fixture_dir/registry_clean.json" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls failed-query exit" 1 "$code"
assert_contains "check-issue-urls failed-query diagnostic" "gh api failed for cncf-open-card" "$output"

# --- check-issue-urls: an unparsable registry exits 1 ---
printf 'not json at all' > "$issue_fixture_dir/registry_broken.json"
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_broken.json" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls broken-registry exit" 1 "$code"
assert_contains "check-issue-urls broken-registry diagnostic" "registry parse failed" "$output"

# --- check-issue-urls: a missing registry exits 1 ---
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_missing.json" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls missing-registry exit" 1 "$code"
assert_contains "check-issue-urls missing-registry diagnostic" "registry not found" "$output"

# --- check-issue-urls: missing REPOSITORY exits 1 ---
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_clean.json" \
  "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls missing env exit" 1 "$code"
assert_contains "check-issue-urls missing env message" 'missing required env var REPOSITORY' "$output"

# --- check-issue-urls: an issueUrl off the pinned shape exits 1 ---
cat > "$issue_fixture_dir/entries_badshape.tsv" <<'BADSHAPE'
cncf-badshape-card	help-wanted	https://example.com/not-our-issue
BADSHAPE
write_registry_fixture "$issue_fixture_dir/registry_badshape.json" "$issue_fixture_dir/entries_badshape.tsv"
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_badshape.json" \
  REPOSITORY="kubestellar/console-marketplace" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls bad-shape exit" 1 "$code"
assert_contains "check-issue-urls bad-shape diagnostic" "not the pinned kubestellar issues/<n> shape" "$output"

# --- check-issue-urls: hostile registry ids are escaped (the #1178 class) ---
# The stale-tracker line interpolates the registry entry id into a markdown
# issue body inside an inline-code span. The registry is PR-controlled
# (registry.json is a PR-editable file) and its validator gates only the
# charset of ids used in filesystem paths (`_SAFE_ID_RE` in
# validate_marketplace_lib/checks_schema.py, [A-Za-z0-9_-]+) — but that
# gate runs in marketplace-quality.yml's static mode, while this mode
# runs from the patrol workflow against whatever tree it checks out, and
# the mode itself asserts no charset. patrol-body already escapes its
# workflow-name and branch cells through md_escape_field for exactly this
# reason; the check-issue-urls line must not be the one unescaped render
# boundary left in the auto-filed issue bodies.
cat > "$issue_fixture_dir/entries_hostile.tsv" <<'HOSTILEENTRIES'
ev`il|[b](https://evil.example/x)&<i>	help-wanted	https://github.com/kubestellar/console-marketplace/issues/41
HOSTILEENTRIES
write_registry_fixture "$issue_fixture_dir/registry_hostile.json" "$issue_fixture_dir/entries_hostile.tsv"
output=$(GH="$issue_fixture_dir/stub/gh" REGISTRY_PATH="$issue_fixture_dir/registry_hostile.json" \
  REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-08 09:00 UTC" "$SCRIPT" check-issue-urls 2>&1)
code=$?
assert_exit_code "check-issue-urls hostile-id exit" 0 "$code"
# the id renders entity-encoded inside the code span: backtick, brackets,
# angle brackets and the leading & are all inert, so the raw metacharacters
# cannot break out of the span or plant live link syntax
assert_contains "check-issue-urls hostile id escaped" 'registry entry `ev&#96;il\|&#91;b&#93;(https://evil.example/x)&amp;&lt;i&gt;` points at' "$output"
assert_not_contains "check-issue-urls hostile no live link" '[b](https://evil.example/x)' "$output"
assert_not_contains "check-issue-urls hostile no raw backtick span breakout" '`ev`il' "$output"

# --- clean-window-body (the #1238 folded finding, console-kb spec 8 port) ---
# The burst tracker's close condition is "the burst clears AND a patrol
# window reports a clean pass"; until this mode existed the second half
# had no detector, because every post-list workflow step was gated on
# run_count != '0'. These cases pin the all-clear body the workflow
# posts on the open tracker - and, load-bearing, the heading: it is the
# exact string the audit-tracker-closes mode accepts as the only
# compliant close evidence, so the two modes cannot drift apart.

# The rendered body: heading first, repository, window, timestamp, the
# optional patrol run link, and the human-closes rule. The mode writes
# to stdout only (the workflow step redirects it into $BODY_FILE), so
# unlike the patrol-summary cases below there is no step-summary file
# to point GITHUB_STEP_SUMMARY at.
output=$(REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-09 08:24 UTC" \
  PATROL_RUN_URL="https://github.com/kubestellar/console-marketplace/actions/runs/48200000001" \
  "$SCRIPT" clean-window-body 2>&1)
code=$?
assert_exit_code "clean-window-body exit" 0 "$code"
assert_contains "clean-window-body heading first" "## Clean window: pull_request_target startup_failure burst" "$(printf '%s' "$output" | head -1)"
assert_contains "clean-window-body repo row" '| **Repository** | `kubestellar/console-marketplace` |' "$output"
assert_contains "clean-window-body clean window reported" '| **Clean window reported** | 2026-12-09 08:24 UTC |' "$output"
assert_contains "clean-window-body patrol run link" '| **Patrol run** | https://github.com/kubestellar/console-marketplace/actions/runs/48200000001 |' "$output"
assert_contains "clean-window-body names the lookback" "in the last 26 hours" "$output"
assert_contains "clean-window-body both halves hold" "Both halves now hold" "$output"
assert_contains "clean-window-body human-closes rule" "the patrol deliberately does not close it itself" "$output"
assert_contains "clean-window-body runbook link" "#incident-class-correlated-startup_failure-bursts-across-all-pull_request_target-workflows" "$output"
assert_contains "clean-window-body attribution" "*This comment was automatically created by the startup-failure patrol workflow.*" "$output"

# The default lookback is overridable.
output=$(REPOSITORY="kubestellar/console-marketplace" LOOKBACK_HOURS=48 \
  "$SCRIPT" clean-window-body 2>&1)
code=$?
assert_exit_code "clean-window-body lookback override exit" 0 "$code"
assert_contains "clean-window-body lookback override" "in the last 48 hours" "$output"

# Without PATROL_RUN_URL the body carries no patrol-run row.
output=$(REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" clean-window-body 2>&1)
code=$?
assert_exit_code "clean-window-body no-run-url exit" 0 "$code"
assert_not_contains "clean-window-body no-run-url row" "| **Patrol run** |" "$output"

# Missing REPOSITORY exits 1 with the required-env-var message.
output=$("$SCRIPT" clean-window-body 2>&1)
code=$?
assert_exit_code "clean-window-body missing env exit" 1 "$code"
assert_contains "clean-window-body missing env message" "missing required env var REPOSITORY" "$output"

# --- patrol-summary (the #1238 folded finding, console-kb spec 8 port) ---
# The structured outcome record every patrol run leaves behind: the
# one-line STARTUP_FAILURE_PATROL_SUMMARY JSON record on stdout plus
# the $GITHUB_STEP_SUMMARY table when that variable is set. PATROL_STATUS
# keys the record; a query_error exits 1 AFTER the record is emitted, so
# a dead query can never read as a clean window.

# The pass record: level info, the run count and window echoed, and the
# table written to $GITHUB_STEP_SUMMARY (not stdout).
ps_summary_file="$work_dir/patrol-summary.md"
rm -f "$ps_summary_file"
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" PATROL_ACTION="clean_window" GITHUB_STEP_SUMMARY="$ps_summary_file" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary pass exit" 0 "$code"
assert_contains "patrol-summary pass record" 'STARTUP_FAILURE_PATROL_SUMMARY: {"level":"info","status":"pass","run_count":"0","stuck_status":"unknown","stuck_run_count":"unknown","stuck_action":"unknown","lookback_hours":"26","action":"clean_window","repository":"kubestellar/console-marketplace"}' "$output"
assert_not_contains "patrol-summary pass table not on stdout" "## Startup Failure Patrol" "$output"
assert_contains "patrol-summary table written to step summary" "## Startup Failure Patrol" "$(cat "$ps_summary_file")"
assert_contains "patrol-summary table status row" "| Status | pass |" "$(cat "$ps_summary_file")"
assert_contains "patrol-summary table runs row" "| Runs in window | 0 |" "$(cat "$ps_summary_file")"
assert_contains "patrol-summary table stuck status row" "| Stuck-queued status | unknown |" "$(cat "$ps_summary_file")"
assert_contains "patrol-summary table stuck count row" "| Runs stuck queued | unknown |" "$(cat "$ps_summary_file")"
assert_contains "patrol-summary table action row" "| Action | clean_window |" "$(cat "$ps_summary_file")"

# The burst record: level info, status burst, exit 0 (a detected burst
# marks the incident, not a patrol failure).
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="burst" RUN_COUNT="7" PATROL_ACTION="comment" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary burst exit" 0 "$code"
assert_contains "patrol-summary burst record" '"status":"burst"' "$output"
assert_contains "patrol-summary burst run count" '"run_count":"7"' "$output"
assert_contains "patrol-summary burst action" '"action":"comment"' "$output"

# Without GITHUB_STEP_SUMMARY the table falls back to stdout (the
# step_summary_io.py write_step_summary rule). The Actions runner sets
# the variable for every step, so the test unsets it explicitly - the
# local-run behavior the fallback exists for.
output=$(env -u GITHUB_STEP_SUMMARY REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="burst" RUN_COUNT="7" PATROL_ACTION="issue" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary no-step-summary exit" 0 "$code"
assert_contains "patrol-summary table on stdout without env" "## Startup Failure Patrol" "$output"

# The query_error record: emitted first, then exit 1, with the literal
# unknown run count so the record can never be read as a clean zero.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="query_error" RUN_COUNT="unknown" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary query_error exit" 1 "$code"
assert_contains "patrol-summary query_error record" '"level":"error","status":"query_error"' "$output"
assert_contains "patrol-summary query_error unknown count" '"run_count":"unknown"' "$output"

# An unexpected status value is treated as query_error, never as pass.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="weird" RUN_COUNT="3" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary bad status exit" 1 "$code"
assert_contains "patrol-summary bad status reads as query_error" '"status":"query_error"' "$output"

# PATROL_ACTION defaults to unknown.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" RUN_COUNT="0" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary default action exit" 0 "$code"
assert_contains "patrol-summary default action" '"action":"unknown"' "$output"

# --- the run-wide action leg's vocabulary and coherence arms (the
# fold on #1375, the kb #4238 class port; the stuck arm's #1335 arms
# generalized to the run-wide leg) ---
# A typo'd binding (a value no workflow step writes) maps to
# query_error: the record is emitted with level error and the action
# leg reading query_error, then the step exits 1 naming the pair.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" RUN_COUNT="0" \
  PATROL_ACTION="comet" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary typo action exit" 1 "$code"
assert_contains "patrol-summary typo action record" '"level":"error","status":"pass"' "$output"
assert_contains "patrol-summary typo action maps to query_error" '"action":"query_error"' "$output"
assert_contains "patrol-summary typo action refusal names the pair" \
  "a pass status requires PATROL_ACTION none, clean_window or unknown (got 'query_error')" "$output"

# A pass window refuses the filing actions: the burst arm's clean
# window only reaches the clean_window/none branches, so a filing
# action paired with pass is a crossed pair (a broken hand-off
# between the workflow's branches, not a state any wired run
# produces).
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" RUN_COUNT="0" \
  PATROL_ACTION="issue" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary pass+filing refused exit" 1 "$code"
assert_contains "patrol-summary pass+issue refused" \
  "a pass status requires PATROL_ACTION none, clean_window or unknown (got 'issue')" "$output"
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" RUN_COUNT="0" \
  PATROL_ACTION="comment" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary pass+comment refused exit" 1 "$code"
assert_contains "patrol-summary pass+comment refused" \
  "a pass status requires PATROL_ACTION none, clean_window or unknown (got 'comment')" "$output"

# A burst window refuses none: the arm that measured a burst always
# files (comment on the existing tracker or issue for a new one -
# there is no third branch), so burst+none is the invisible-filing
# shape #1335 filed for the stuck arm, on the run-wide leg.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="burst" RUN_COUNT="3" \
  PATROL_ACTION="none" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary burst+none refused exit" 1 "$code"
assert_contains "patrol-summary burst+none refused" \
  "a burst status requires a filing PATROL_ACTION, not none (got 'none')" "$output"

# A query_error status refuses a measured action: the dead list
# query cannot have filed.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="query_error" RUN_COUNT="unknown" \
  PATROL_ACTION="issue" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary query_error+measured refused exit" 1 "$code"
assert_contains "patrol-summary query_error+measured refused" \
  "a query_error status requires PATROL_ACTION unknown or query_error, never a measured action (got 'issue')" "$output"

# The accepted pairs stay accepted: every pair the burst arm's step
# gating produces exits 0 (pass+none, pass+clean_window, burst+comment,
# burst+issue; unknown keeps every status).
for pair in "pass none" "pass clean_window" "pass unknown" "burst comment" "burst issue" "burst unknown"; do
  set -- $pair
  output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="$1" RUN_COUNT="0" \
    PATROL_ACTION="$2" "$SCRIPT" patrol-summary 2>&1)
  code=$?
  assert_exit_code "patrol-summary accepted pair $1+$2 exit" 0 "$code"
done

# Missing required env vars exit 1 with the required-env-var message.
output=$(REPOSITORY="kubestellar/console-marketplace" RUN_COUNT="0" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary missing status exit" 1 "$code"
assert_contains "patrol-summary missing status message" "missing required env var PATROL_STATUS" "$output"
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary missing count exit" 1 "$code"
assert_contains "patrol-summary missing count message" "missing required env var RUN_COUNT" "$output"

# The two-leg record (issue #1317, the console #25736 class): one patrol
# run measures BOTH windows - the burst window (list-runs) and the
# run-that-never-starts window (the stuck step) - so the record carries
# the stuck legs too, and a detected stuck window can never read as a
# passing patrol in the one grep-able line.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="clean" STUCK_RUN_COUNT="0" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary stuck-clean exit" 0 "$code"
assert_contains "patrol-summary stuck-clean status leg" '"stuck_status":"clean"' "$output"
assert_contains "patrol-summary stuck-clean count leg" '"stuck_run_count":"0"' "$output"
# The stuck legs sit after run_count and before lookback_hours: burst
# window first, stuck window second.
assert_contains "patrol-summary stuck legs ordered after run_count" \
  '"run_count":"0","stuck_status":"clean","stuck_run_count":"0","stuck_action":"unknown","lookback_hours"' "$output"
# The stuck action leg sits inside the same stuck block, after
# stuck_run_count and before lookback_hours: measurement legs first,
# action last, the same order the burst window's status/count/action
# triple carries.
assert_contains "patrol-summary stuck action ordered after the stuck legs" \
  '"stuck_status":"clean","stuck_run_count":"0","stuck_action":"unknown","lookback_hours"' "$output"

# The absent-measurement default: a caller binding no stuck env gets
# unknown/unknown, never clean/0. This is the arm that keeps a future
# workflow edit dropping the stuck bindings from silently reading as an
# all-clear.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" "$SCRIPT" patrol-summary 2>&1)
assert_contains "patrol-summary absent stuck status defaults unknown" '"stuck_status":"unknown"' "$output"
assert_contains "patrol-summary absent stuck count defaults unknown" '"stuck_run_count":"unknown"' "$output"
assert_not_contains "patrol-summary absent stuck env never reads clean" '"stuck_status":"clean"' "$output"

# The additive-only exact field set: a caller binding no stuck env gets
# the previous exact record plus the two unknown defaults - the byte-level
# pin that no other field moved.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" PATROL_ACTION="clean_window" "$SCRIPT" patrol-summary 2>&1)
assert_contains "patrol-summary additive record keeps every previous field" \
  'STARTUP_FAILURE_PATROL_SUMMARY: {"level":"info","status":"pass","run_count":"0","stuck_status":"unknown","stuck_run_count":"unknown","stuck_action":"unknown","lookback_hours":"26","action":"clean_window","repository":"kubestellar/console-marketplace"}' "$output"

# A detected stuck window: status stuck is an info-level incident marker
# that exits 0 - the alarm exit belongs to the stuck step that filed the
# tracker, the same polarity a detected burst carries.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="stuck" STUCK_RUN_COUNT="3" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary detected-stuck exit" 0 "$code"
assert_contains "patrol-summary detected-stuck is info level" '"level":"info"' "$output"
assert_contains "patrol-summary detected-stuck status leg" '"stuck_status":"stuck"' "$output"
assert_contains "patrol-summary detected-stuck count leg" '"stuck_run_count":"3"' "$output"

# A stuck query_error: the record level goes error and the mode exits 1,
# so the if: always() summary step never washes the stuck step's red out.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="query_error" STUCK_RUN_COUNT="unknown" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary stuck query_error exit" 1 "$code"
assert_contains "patrol-summary stuck query_error level" '"level":"error"' "$output"
assert_contains "patrol-summary stuck query_error status leg" '"stuck_status":"query_error"' "$output"

# An invalid stuck vocabulary is refused as query_error, never as pass.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="weird" STUCK_RUN_COUNT="2" "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary invalid stuck status exit" 1 "$code"
assert_contains "patrol-summary invalid stuck status reads as query_error" '"stuck_status":"query_error"' "$output"
assert_contains "patrol-summary invalid stuck status level" '"level":"error"' "$output"

# Both new table rows, following Runs in window.
ps_summary_file="$work_dir/patrol-summary-stuck.md"
rm -f "$ps_summary_file"
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="stuck" STUCK_RUN_COUNT="4" GITHUB_STEP_SUMMARY="$ps_summary_file" \
  "$SCRIPT" patrol-summary 2>&1)
assert_contains "patrol-summary table stuck status row bound" "| Stuck-queued status | stuck |" "$(cat "$ps_summary_file")"
assert_contains "patrol-summary table stuck count row bound" "| Runs stuck queued | 4 |" "$(cat "$ps_summary_file")"

# The stuck arm's action leg (issue #1335, the console #25766 class):
# the burst arm's PATROL_ACTION cannot speak for the stuck arm, whose
# steps in the workflow write no action, so a run that detected a
# zombie and filed or commented on the stuck tracker recorded action
# "none" one second after doing it. STUCK_ACTION names what the stuck
# arm's own branch did, exactly as the console sibling's landed
# stuck_action leg does (console #25766, landed through #25765).

# The filing is recorded: a stuck window with a bound STUCK_ACTION
# comment carries that action on its own leg, at info level, exit 0 -
# the whole point of the leg. Before the leg existed this run recorded
# action "none" while its own comment sat on the tracker.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="stuck" STUCK_RUN_COUNT="2" STUCK_ACTION="comment" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary stuck-filing exit" 0 "$code"
assert_contains "patrol-summary stuck-filing is info level" '"level":"info"' "$output"
assert_contains "patrol-summary stuck-filing action leg" '"stuck_action":"comment"' "$output"
assert_contains "patrol-summary stuck-filing keeps the burst action leg" '"action":"unknown"' "$output"

# The issue filing arm: the create branch records "issue", the same
# vocabulary the burst arm's PATROL_ACTION uses for its create branch.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="stuck" STUCK_RUN_COUNT="2" STUCK_ACTION="issue" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary stuck-issue-filing exit" 0 "$code"
assert_contains "patrol-summary stuck-issue-filing action leg" '"stuck_action":"issue"' "$output"

# The measured-clean arm: the stuck step that found zero zombies and
# filed nothing records "none", a measured did-nothing - distinct from
# the absent binding's "unknown" below.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="clean" STUCK_RUN_COUNT="0" STUCK_ACTION="none" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary stuck-clean-action exit" 0 "$code"
assert_contains "patrol-summary stuck-clean-action leg" '"stuck_action":"none"' "$output"
assert_contains "patrol-summary stuck-clean-action is info level" '"level":"info"' "$output"

# The absent-measurement default: no STUCK_ACTION bound means the
# literal "unknown", never "none" - an absent binding cannot read as a
# measured did-nothing (the same absent-measurement polarity the other
# stuck legs carry). This is the arm the existing absent-stuck-env case
# already exercises for the status/count legs; it holds for the action
# leg too.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="stuck" STUCK_RUN_COUNT="1" \
  "$SCRIPT" patrol-summary 2>&1)
assert_contains "patrol-summary absent stuck action defaults unknown" '"stuck_action":"unknown"' "$output"
assert_not_contains "patrol-summary absent stuck action never reads none" '"stuck_action":"none"' "$output"

# An invalid vocabulary is refused as query_error, never recorded as a
# pass: a typo'd workflow binding fails the step instead of emitting a
# record nothing can interpret (the same refusal arm every status leg
# carries).
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="stuck" STUCK_RUN_COUNT="1" STUCK_ACTION="filed" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary invalid stuck action exit" 1 "$code"
assert_contains "patrol-summary invalid stuck action reads as query_error" '"stuck_action":"query_error"' "$output"
assert_contains "patrol-summary invalid stuck action level" '"level":"error"' "$output"

# The table row: the Summary-tab table carries the stuck arm's action
# beside its measurement legs, so a reader of the rendered summary sees
# what the run did about the stuck window, not only what it measured.
ps_summary_file="$work_dir/patrol-summary-stuck-action.md"
rm -f "$ps_summary_file"
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="stuck" STUCK_RUN_COUNT="2" STUCK_ACTION="comment" \
  GITHUB_STEP_SUMMARY="$ps_summary_file" \
  "$SCRIPT" patrol-summary 2>&1)
assert_contains "patrol-summary table stuck action row bound" "| Stuck arm action | comment |" "$(cat "$ps_summary_file")"

# The status/action pair coherence (issue #1335's option-A gate, the
# mcp #1595 shape): a measured stuck_status pins what its arm's action
# leg may say, because the workflow writes stuck_action on the exit
# path its measurement selected. Each refusal fires only when both
# legs are bound, so an unknown status or action never trips one - and
# the record is still emitted before the exit, so the rejected pair
# stays grep-able (the emit-first contract every refusal arm carries).

# A clean window cannot carry a filing action: the clean branch only
# reaches the arm that filed nothing.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="clean" STUCK_RUN_COUNT="0" STUCK_ACTION="comment" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary clean-with-filing-action exit" 1 "$code"
assert_contains "patrol-summary clean-with-filing-action record still emitted" \
  '"stuck_status":"clean","stuck_run_count":"0","stuck_action":"comment"' "$output"
assert_contains "patrol-summary clean-with-filing-action refusal" \
  "a clean STUCK_STATUS requires STUCK_ACTION none or unknown (got 'comment')" "$output"

# A stuck window cannot carry none: the arm that measured a zombie
# always files (the invisible-action shape this record exists to
# prevent is exactly a stuck window recorded as a did-nothing).
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="stuck" STUCK_RUN_COUNT="2" STUCK_ACTION="none" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary stuck-with-none-action exit" 1 "$code"
assert_contains "patrol-summary stuck-with-none-action refusal" \
  "a stuck STUCK_STATUS requires a filing STUCK_ACTION, not none (got 'none')" "$output"

# A dead stuck query cannot have filed: the workflow's outcome mapping
# produces query_error on the failed-before-publishing arm, and that
# arm never reaches a filing branch, so a measured action beside a
# query_error status is a broken hand-off.
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="query_error" STUCK_RUN_COUNT="unknown" STUCK_ACTION="comment" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary query-error-with-measured-action exit" 1 "$code"
assert_contains "patrol-summary query-error-with-measured-action refusal" \
  "a query_error STUCK_STATUS requires STUCK_ACTION unknown or query_error, never a measured action (got 'comment')" "$output"

# The coherent pairs all still pass: the clean/none, stuck/comment,
# stuck/issue, and query_error/query_error pairs the workflow's real
# branches produce, plus the unknown-status fallback keeping any
# action (the unbound-measurement case).
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="clean" STUCK_RUN_COUNT="0" STUCK_ACTION="none" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary coherent clean/none exit" 0 "$code"
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="query_error" STUCK_RUN_COUNT="unknown" STUCK_ACTION="query_error" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary coherent query_error/query_error exit" 1 "$code"
assert_not_contains "patrol-summary coherent query_error pair does not fire the coherence refusal" \
  "never a measured action (got 'query_error')" "$output"
output=$(REPOSITORY="kubestellar/console-marketplace" PATROL_STATUS="pass" \
  RUN_COUNT="0" STUCK_STATUS="unknown" STUCK_ACTION="comment" \
  "$SCRIPT" patrol-summary 2>&1)
code=$?
assert_exit_code "patrol-summary unknown status keeps any action exit" 0 "$code"

# --- liveness-summary (issue #1281, the liveness job's outcome record) ---
# The structured outcome record every liveness-job run leaves behind:
# the one-line SCHEDULED_LIVENESS_SUMMARY JSON record on stdout plus
# the $GITHUB_STEP_SUMMARY table when that variable is set. LIVENESS_STATUS
# keys the record; a query_error exits 1 AFTER the record is emitted, so
# a dead query can never read as a clean window. The contract mirrors
# patrol-summary's (the patrol job's own record) with late playing
# burst's role: the detected state, not a job failure.

# The pass record: level info, the late count echoed, and the table
# written to $GITHUB_STEP_SUMMARY (not stdout).
ls_summary_file="$work_dir/liveness-summary.md"
rm -f "$ls_summary_file"
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  LATE_COUNT="0" LIVENESS_ACTION="none" GITHUB_STEP_SUMMARY="$ls_summary_file" \
  "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary pass exit" 0 "$code"
assert_contains "liveness-summary pass record" 'SCHEDULED_LIVENESS_SUMMARY: {"level":"info","status":"pass","late_count":"0","action":"none","repository":"kubestellar/console-marketplace"}' "$output"
assert_not_contains "liveness-summary pass table not on stdout" "## Scheduled Workflow Liveness" "$output"
assert_contains "liveness-summary table written to step summary" "## Scheduled Workflow Liveness" "$(cat "$ls_summary_file")"
assert_contains "liveness-summary table status row" "| Status | pass |" "$(cat "$ls_summary_file")"
assert_contains "liveness-summary table late row" "| Late workflows | 0 |" "$(cat "$ls_summary_file")"
assert_contains "liveness-summary table action row" "| Action | none |" "$(cat "$ls_summary_file")"

# The late record: level info, status late, exit 0 (a late workflow is
# the mode's detected state - the alarm branch belongs to the workflow's
# issue/comment steps - not a liveness-job failure).
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="late" \
  LATE_COUNT="2" LIVENESS_ACTION="comment" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary late exit" 0 "$code"
assert_contains "liveness-summary late record" '"status":"late"' "$output"
assert_contains "liveness-summary late count" '"late_count":"2"' "$output"
assert_contains "liveness-summary late action" '"action":"comment"' "$output"

# Without GITHUB_STEP_SUMMARY the table falls back to stdout (the
# step_summary_io.py write_step_summary rule; the Actions runner sets
# the variable for every step, so the test unsets it explicitly).
output=$(env -u GITHUB_STEP_SUMMARY REPOSITORY="kubestellar/console-marketplace" \
  LIVENESS_STATUS="late" LATE_COUNT="3" LIVENESS_ACTION="issue" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary no-step-summary exit" 0 "$code"
assert_contains "liveness-summary table on stdout without env" "## Scheduled Workflow Liveness" "$output"

# The query_error record: emitted first, then exit 1, with the literal
# unknown late count so the record can never be read as a clean zero.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="query_error" \
  LATE_COUNT="unknown" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary query_error exit" 1 "$code"
assert_contains "liveness-summary query_error record" '"level":"error","status":"query_error"' "$output"
assert_contains "liveness-summary query_error unknown count" '"late_count":"unknown"' "$output"

# An unexpected status value is treated as query_error, never as pass.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="weird" \
  LATE_COUNT="3" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary bad status exit" 1 "$code"
assert_contains "liveness-summary bad status reads as query_error" '"status":"query_error"' "$output"

# LIVENESS_ACTION defaults to unknown.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  LATE_COUNT="0" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary default action exit" 0 "$code"
assert_contains "liveness-summary default action" '"action":"unknown"' "$output"

# --- the liveness action leg's vocabulary and coherence arms (the
# fold on #1375, the kb #4238 class port) ---
# A typo'd binding maps to query_error, emitted then exit 1.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  LATE_COUNT="0" LIVENESS_ACTION="iseue" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary typo action exit" 1 "$code"
assert_contains "liveness-summary typo action maps to query_error" '"action":"query_error"' "$output"
assert_contains "liveness-summary typo action refusal names the pair" \
  "a pass LIVENESS_STATUS requires LIVENESS_ACTION none or unknown (got 'query_error')" "$output"

# A pass window refuses the filing actions (the liveness job's clean
# branch writes LIVENESS_ACTION=none; only a late window reaches the
# comment/issue steps).
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  LATE_COUNT="0" LIVENESS_ACTION="issue" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary pass+filing refused exit" 1 "$code"
assert_contains "liveness-summary pass+issue refused" \
  "a pass LIVENESS_STATUS requires LIVENESS_ACTION none or unknown (got 'issue')" "$output"

# A late window refuses none: the arm that measured a late workflow
# always files (comment or issue - no third branch).
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="late" \
  LATE_COUNT="2" LIVENESS_ACTION="none" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary late+none refused exit" 1 "$code"
assert_contains "liveness-summary late+none refused" \
  "a late LIVENESS_STATUS requires a filing LIVENESS_ACTION, not none (got 'none')" "$output"

# A query_error status refuses a measured action: the dead check
# query cannot have filed.
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="query_error" \
  LATE_COUNT="unknown" LIVENESS_ACTION="comment" "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary query_error+measured refused exit" 1 "$code"
assert_contains "liveness-summary query_error+measured refused" \
  "a query_error LIVENESS_STATUS requires LIVENESS_ACTION unknown or query_error, never a measured action (got 'comment')" "$output"

# The accepted pairs stay accepted: pass+none (the clean branch's
# write), the late filings, and unknown on any status.
for pair in "pass none" "pass unknown" "late comment" "late issue" "late unknown"; do
  set -- $pair
  output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="$1" \
    LATE_COUNT="0" LIVENESS_ACTION="$2" "$SCRIPT" liveness-summary 2>&1)
  code=$?
  assert_exit_code "liveness-summary accepted pair $1+$2 exit" 0 "$code"
done

# Missing required env vars exit 1 with the required-env-var message.
output=$(REPOSITORY="kubestellar/console-marketplace" LATE_COUNT="0" \
  "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary missing status exit" 1 "$code"
assert_contains "liveness-summary missing status message" "missing required env var LIVENESS_STATUS" "$output"
output=$(REPOSITORY="kubestellar/console-marketplace" LIVENESS_STATUS="pass" \
  "$SCRIPT" liveness-summary 2>&1)
code=$?
assert_exit_code "liveness-summary missing count exit" 1 "$code"
assert_contains "liveness-summary missing count message" "missing required env var LATE_COUNT" "$output"

# The unknown-mode list names the new mode (a caller typoing the mode
# name must be told it exists).
output=$("$SCRIPT" bogus-mode 2>&1)
code=$?
assert_exit_code "unknown mode exit (liveness-summary present)" 1 "$code"
assert_contains "unknown mode names liveness-summary" "liveness-summary" "$output"

# --- funnel-summary (issue #1287's script half, the funnel job's outcome record) ---
# The structured outcome record every funnel-job run leaves behind:
# the one-line FUNNEL_SUMMARY JSON record on stdout plus the
# $GITHUB_STEP_SUMMARY table when that variable is set. FUNNEL_STATUS
# keys the record; a query_error exits 1 AFTER the record is emitted,
# so a dead query can never read as a clean window. The contract
# mirrors patrol-summary's (the patrol job's own record) and
# liveness-summary's (the liveness job's) with stale playing burst's
# and late's role: the detected state, not a job failure.

# The pass record: level info, the stale count echoed, and the table
# written to $GITHUB_STEP_SUMMARY (not stdout).
fs_summary_file="$work_dir/funnel-summary.md"
rm -f "$fs_summary_file"
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" FUNNEL_ACTION="none" GITHUB_STEP_SUMMARY="$fs_summary_file" \
  "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary pass exit" 0 "$code"
assert_contains "funnel-summary pass record" 'FUNNEL_SUMMARY: {"level":"info","status":"pass","stale_count":"0","action":"none","repository":"kubestellar/console-marketplace"}' "$output"
assert_not_contains "funnel-summary pass table not on stdout" "## Marketplace Contribute Funnel" "$output"
assert_contains "funnel-summary table written to step summary" "## Marketplace Contribute Funnel" "$(cat "$fs_summary_file")"
assert_contains "funnel-summary table status row" "| Status | pass |" "$(cat "$fs_summary_file")"
assert_contains "funnel-summary table stale row" "| Stale trackers | 0 |" "$(cat "$fs_summary_file")"
assert_contains "funnel-summary table action row" "| Action | none |" "$(cat "$fs_summary_file")"

# The stale record: level info, status stale, exit 0 (a stale
# help-wanted tracker is the mode's detected state - the alarm branch
# belongs to the workflow's issue/comment steps, the same distinction
# patrol-summary draws for burst and liveness-summary for late - not a
# funnel-job failure). The count is the live five-line owner-ruled
# state's shape (runbook's Current state note, 2026-12-08 ruling).
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="stale" \
  STALE_COUNT="5" FUNNEL_ACTION="comment" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary stale exit" 0 "$code"
assert_contains "funnel-summary stale record" '"status":"stale"' "$output"
assert_contains "funnel-summary stale count" '"stale_count":"5"' "$output"
assert_contains "funnel-summary stale action" '"action":"comment"' "$output"

# Without GITHUB_STEP_SUMMARY the table falls back to stdout (the
# step_summary_io.py write_step_summary rule; the Actions runner sets
# the variable for every step, so the test unsets it explicitly).
output=$(env -u GITHUB_STEP_SUMMARY REPOSITORY="kubestellar/console-marketplace" \
  FUNNEL_STATUS="stale" STALE_COUNT="1" FUNNEL_ACTION="issue" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary no-step-summary exit" 0 "$code"
assert_contains "funnel-summary table on stdout without env" "## Marketplace Contribute Funnel" "$output"

# The query_error record: emitted first, then exit 1, with the literal
# unknown stale count so the record can never be read as a clean zero.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="query_error" \
  STALE_COUNT="unknown" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary query_error exit" 1 "$code"
assert_contains "funnel-summary query_error record" '"level":"error","status":"query_error"' "$output"
assert_contains "funnel-summary query_error unknown count" '"stale_count":"unknown"' "$output"

# An unexpected status value is treated as query_error, never as pass.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="weird" \
  STALE_COUNT="3" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary bad status exit" 1 "$code"
assert_contains "funnel-summary bad status reads as query_error" '"status":"query_error"' "$output"

# FUNNEL_ACTION defaults to unknown.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary default action exit" 0 "$code"
assert_contains "funnel-summary default action" '"action":"unknown"' "$output"

# --- the funnel action leg's vocabulary and coherence arms (the
# fold on #1375, the kb #4238 class port) ---
# A typo'd binding maps to query_error, emitted then exit 1.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" FUNNEL_ACTION="iseue" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary typo action exit" 1 "$code"
assert_contains "funnel-summary typo action maps to query_error" '"action":"query_error"' "$output"
assert_contains "funnel-summary typo action refusal names the pair" \
  "a pass FUNNEL_STATUS requires FUNNEL_ACTION none or unknown (got 'query_error')" "$output"

# A pass window accepts BOTH none and unknown: none is the
# clean-branch write whose workflow half is spec'd on #1375 (not yet
# landed - this lane's token cannot push workflow files), and
# unknown is the LIVE clean-window reading until it lands (the check
# step's stale=false branch writes no action). Both are honest
# readings for a measured-clean window; neither is a refusal.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" FUNNEL_ACTION="none" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary pass+none accepted exit" 0 "$code"
assert_contains "funnel-summary pass+none accepted" '"action":"none"' "$output"

# A pass window refuses the filing actions (only a stale window
# reaches the comment/issue steps).
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  STALE_COUNT="0" FUNNEL_ACTION="comment" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary pass+filing refused exit" 1 "$code"
assert_contains "funnel-summary pass+comment refused" \
  "a pass FUNNEL_STATUS requires FUNNEL_ACTION none or unknown (got 'comment')" "$output"

# A stale window refuses none: the arm that measured a stale window
# always files (comment or issue - no third branch).
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="stale" \
  STALE_COUNT="5" FUNNEL_ACTION="none" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary stale+none refused exit" 1 "$code"
assert_contains "funnel-summary stale+none refused" \
  "a stale FUNNEL_STATUS requires a filing FUNNEL_ACTION, not none (got 'none')" "$output"

# A query_error status refuses a measured action: the dead check
# query cannot have filed.
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="query_error" \
  STALE_COUNT="unknown" FUNNEL_ACTION="issue" "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary query_error+measured refused exit" 1 "$code"
assert_contains "funnel-summary query_error+measured refused" \
  "a query_error FUNNEL_STATUS requires FUNNEL_ACTION unknown or query_error, never a measured action (got 'issue')" "$output"

# The accepted pairs stay accepted: pass+none, pass+unknown (the two
# clean readings), the stale filings, and unknown on any status.
for pair in "pass none" "pass unknown" "stale comment" "stale issue" "stale unknown"; do
  set -- $pair
  output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="$1" \
    STALE_COUNT="0" FUNNEL_ACTION="$2" "$SCRIPT" funnel-summary 2>&1)
  code=$?
  assert_exit_code "funnel-summary accepted pair $1+$2 exit" 0 "$code"
done

# Missing required env vars exit 1 with the required-env-var message.
output=$(REPOSITORY="kubestellar/console-marketplace" STALE_COUNT="0" \
  "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary missing status exit" 1 "$code"
assert_contains "funnel-summary missing status message" "missing required env var FUNNEL_STATUS" "$output"
output=$(REPOSITORY="kubestellar/console-marketplace" FUNNEL_STATUS="pass" \
  "$SCRIPT" funnel-summary 2>&1)
code=$?
assert_exit_code "funnel-summary missing count exit" 1 "$code"
assert_contains "funnel-summary missing count message" "missing required env var STALE_COUNT" "$output"

# The unknown-mode list names the funnel mode too (a caller typoing
# the mode name must be told it exists).
output=$("$SCRIPT" bogus-mode 2>&1)
code=$?
assert_exit_code "unknown mode exit (funnel-summary present)" 1 "$code"
assert_contains "unknown mode names funnel-summary" "funnel-summary" "$output"

# --- audit-tracker-closes (the #1238 folded finding, console-kb spec 9 port) ---
# The post-hoc observer of the tracker's close contract: a closed
# burst-tracking issue is compliant only when its comment timeline
# carries the clean-window all-clear heading (the exact string
# clean-window-body renders; the cross-mode pin below is how the two
# modes cannot drift). Historical violations exit 0 - recorded facts,
# not gate regressions; only a failed query exits 1.

# make_stub_gh_audit <dir> <listing_json_pages...>
# Writes a fake gh that answers ONLY `gh api` calls, serving the
# closed-issue listing pages in order (one JSON line per page; the
# stub advances its cursor per call, so a multi-page walk works) and
# recording every argv to $dir/gh.argv.<n> so the query shape is
# assertable. Anything but `gh api` is an error, same contract as
# make_stub_gh. The shape follows make_issue_url_gh below (a script
# assembled with a quoted heredoc plus one substituted variable)
# rather than nested printf quoting.
make_stub_gh_audit() {
  local dir="$1"; shift
  mkdir -p "$dir"
  {
    printf '#!/usr/bin/env bash\n'
    printf "dir='%s'\n" "$dir"
    cat <<'STUBAUDIT'
n=$(ls "$dir" 2>/dev/null | grep -c '^gh\.argv\.' || true)
n=$((n + 1))
printf '%s\n' "$*" > "$dir/gh.argv.$n"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
cur="$(cat "$dir/cursor" 2>/dev/null || echo 0)"
cur=$((cur + 1))
printf '%s' "$cur" > "$dir/cursor"
sed -n "${cur}p" "$dir/pages.txt"
exit 0
STUBAUDIT
  } > "$dir/gh"
  chmod +x "$dir/gh"
  printf '%s\n' "$@" > "$dir/pages.txt"
}

# The classification fixtures mirror this repository's own 2026-12-08
# instances (the #1238 chain's collateral closes): a keyword-closed
# tracker with patrol tables and reopen prose but no all-clear, and a
# compliant close whose timeline carries the patrol's rendered heading.
# The all-clear body the clean-window-body mode renders; only the
# heading line is load-bearing for the classification, so the fixture
# carries the heading plus one prose line in the same shape.
AUDIT_ALL_CLEAR_HEADING_LINE="## Clean window: pull_request_target startup_failure burst"
audit_no_allclear_comments='[{"body":"## pull_request_target startup_failure burst\n\n(the patrol run table)","created_at":"2026-12-08T08:22:27Z"},{"body":"Reopened: the close at 09:04:17Z was a closing-keyword artifact; the close condition is unmet.","created_at":"2026-12-08T09:23:17Z"}]'
audit_allclear_comments="[{\"body\":\"patrol burst table\",\"created_at\":\"2026-12-10T08:20:00Z\"},{\"body\":\"$AUDIT_ALL_CLEAR_HEADING_LINE\",\"created_at\":\"2026-12-11T08:24:00Z\"}]"

# One listing page carrying four closed issues: a keyword-closed burst
# tracker (bot close, violation), a compliant-closed burst tracker
# (bot close, OK via all-clear), a human-closed burst tracker (OK via
# the closer's own authority, #1262), and a closed issue with a
# different title (not selected). The page is short (4 < 100), so the
# walk stops after page 1. The closer field mirrors the extended
# listing projection: closed_by.type is the evidence-class
# discriminator the #1262 fix keys on.
audit_dir="$work_dir/audit"
make_stub_gh_audit "$audit_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T13:07:16Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1140,\"title\":\"docs: some count record\",\"closed_at\":\"2026-12-06T12:00:00Z\",\"state\":\"closed\",\"closer\":\"User\"},{\"number\":1233,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T16:51:18Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"User\"}]" \
  "$audit_no_allclear_comments" \
  "$audit_allclear_comments" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes exit 0 with historical violations" 0 "$code"
assert_contains "audit-tracker-closes violation line" "burst-tracker close audit: #1171 closed 2026-12-08T13:07:16Z: VIOLATION" "$output"
assert_contains "audit-tracker-closes violation reason" "no clean-window all-clear comment on its timeline" "$output"
assert_contains "audit-tracker-closes ok line" "burst-tracker close audit: #1233 closed 2026-12-08T16:51:18Z: OK - clean-window all-clear present on the timeline" "$output"
assert_contains "audit-tracker-closes human-close ok line" "burst-tracker close audit: #1238 closed 2026-12-09T15:40:07Z: OK - closed by a human" "$output"
assert_not_contains "audit-tracker-closes human-close not a violation" "#1238 closed 2026-12-09T15:40:07Z: VIOLATION" "$output"
assert_not_contains "audit-tracker-closes skips other titles" "#1140" "$output"
assert_contains "audit-tracker-closes summary record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"warn","status":"violations","trackers":3,"violations":1,"baseline":2,"breach":0}' "$output"
# The argv shape: the listing query carries state, page size and page.
audit_argv="$(cat "$audit_dir/gh.argv.1")"
assert_contains "audit-tracker-closes listing argv" "repos/kubestellar/console-marketplace/issues?state=closed&per_page=100&page=1" "$audit_argv"
assert_contains "audit-tracker-closes listing projection" "map({number, title, closed_at, state, closer: (.closed_by.type // \"unknown\")})" "$audit_argv"
audit_argv2="$(cat "$audit_dir/gh.argv.2")"
assert_contains "audit-tracker-closes comments argv" "repos/kubestellar/console-marketplace/issues/1171/comments?per_page=100" "$audit_argv2"
assert_contains "audit-tracker-closes comments projection" "map({body, created_at})" "$audit_argv2"

# A clean audit (no closed tracker carries the title) prints the
# no-trackers line and the pass record.
audit_clean_dir="$work_dir/audit_clean"
make_stub_gh_audit "$audit_clean_dir" \
  "[{\"number\":1140,\"title\":\"docs: some count record\",\"closed_at\":\"2026-12-06T12:00:00Z\",\"state\":\"closed\"}]"
output=$(GH="$audit_clean_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes clean exit" 0 "$code"
assert_contains "audit-tracker-closes no trackers line" "no closed Workflow failure: pull_request_target startup_failure burst issues found" "$output"
assert_contains "audit-tracker-closes clean record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"info","status":"pass","trackers":0,"violations":0,"baseline":2,"breach":0}' "$output"

# Prose describing the close condition does not count as the all-clear
# (every collateral close's reopen comment described it); only the
# heading the clean-window-body mode renders does.
audit_prose_dir="$work_dir/audit_prose"
make_stub_gh_audit "$audit_prose_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T13:07:16Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  '[{"body":"Reopened: the close condition is unmet. What closes it: the burst clears AND a patrol window reports a clean pass.","created_at":"2026-12-08T09:23:17Z"}]'
output=$(GH="$audit_prose_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes prose exit" 0 "$code"
assert_contains "audit-tracker-closes prose is a violation" "#1171 closed 2026-12-08T13:07:16Z: VIOLATION" "$output"

# An all-clear heading after leading whitespace still counts.
audit_ws_dir="$work_dir/audit_ws"
make_stub_gh_audit "$audit_ws_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T09:00:00Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "[{\"body\":\"\\n  $AUDIT_ALL_CLEAR_HEADING_LINE\",\"created_at\":\"2026-12-09T08:24:00Z\"}]"
output=$(GH="$audit_ws_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes leading-ws exit" 0 "$code"
assert_contains "audit-tracker-closes leading-ws all-clear counts" "#1171 closed 2026-12-09T09:00:00Z: OK" "$output"

# A heading embedded mid-comment does not count.
audit_mid_dir="$work_dir/audit_mid"
make_stub_gh_audit "$audit_mid_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T09:00:00Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "[{\"body\":\"context before\\n$AUDIT_ALL_CLEAR_HEADING_LINE\",\"created_at\":\"2026-12-09T08:24:00Z\"}]"
output=$(GH="$audit_mid_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes mid-comment exit" 0 "$code"
assert_contains "audit-tracker-closes mid-comment is a violation" "#1171 closed 2026-12-09T09:00:00Z: VIOLATION" "$output"

# The step-summary table lands in $GITHUB_STEP_SUMMARY when set.
audit_sum_dir="$work_dir/audit_sum"
make_stub_gh_audit "$audit_sum_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T13:07:16Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments"
audit_summary_file="$audit_sum_dir/step-summary.md"
output=$(GH="$audit_sum_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  GITHUB_STEP_SUMMARY="$audit_summary_file" "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes step-summary exit" 0 "$code"
assert_contains "audit-tracker-closes table written to step summary" "## Burst Tracker Close Audit" "$(cat "$audit_summary_file")"
assert_contains "audit-tracker-closes table violations row" "| Contract violations | 1 |" "$(cat "$audit_summary_file")"
assert_not_contains "audit-tracker-closes table not on stdout" "## Burst Tracker Close Audit" "$output"

# A failed listing query is fatal (exit 1): a dead query must never
# read as a clean audit. The stub fails the very first gh api call,
# which is the closed-issue listing query.
audit_dead_dir="$work_dir/audit_dead"
mkdir -p "$audit_dead_dir"
cat > "$audit_dead_dir/gh" <<'FAILSTUB'
#!/usr/bin/env bash
echo "gh: HTTP 403" >&2
exit 1
FAILSTUB
chmod +x "$audit_dead_dir/gh"
output=$(GH="$audit_dead_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes failed-query exit" 1 "$code"
assert_contains "audit-tracker-closes failed-query diagnostic" "gh api failed for repo=kubestellar/console-marketplace" "$output"

# A comment page that comes back exactly full (100 items) is refused:
# the all-clear the classification keys on can sit past page 1, so a
# possibly-truncated timeline is never judged (the console-kb #4118
# finding, fixed there as #4119; this port carries the same refusal).
# Without the guard this fixture would audit as a VIOLATION on a read
# that cannot see the all-clear a page 2 might carry - red-first for
# the refusal's diagnostic, not the verdict.
audit_fullpage_dir="$work_dir/audit_fullpage"
audit_fullpage_comments="$(jq -cn '[range(0;100) | {body: ("patrol table row " + tostring), created_at: "2026-12-08T08:22:27Z"}]')"
make_stub_gh_audit "$audit_fullpage_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T13:07:16Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_fullpage_comments"
output=$(GH="$audit_fullpage_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes full comment page refused" 1 "$code"
assert_contains "audit-tracker-closes full-page diagnostic names the tracker" "comment timeline for #1171 possibly truncated" "$output"
assert_contains "audit-tracker-closes full-page diagnostic names the page size" "the page returned exactly 100 comments" "$output"
assert_not_contains "audit-tracker-closes full page not judged" "#1171 closed 2026-12-08T13:07:16Z: VIOLATION" "$output"

# The boundary just below the page size (99 comments, the all-clear
# among them) audits normally: a short page is a complete read.
audit_99_dir="$work_dir/audit_99"
audit_99_comments="$(jq -cn --arg h "$AUDIT_ALL_CLEAR_HEADING_LINE" \
  '[range(0;98) | {body: ("patrol table row " + tostring), created_at: "2026-12-08T08:22:27Z"}] + [{body: $h, created_at: "2026-12-11T08:24:00Z"}]')"
make_stub_gh_audit "$audit_99_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-11T09:00:00Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_99_comments"
output=$(GH="$audit_99_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes 99-comment boundary exit" 0 "$code"
assert_contains "audit-tracker-closes 99-comment boundary audits" "#1171 closed 2026-12-11T09:00:00Z: OK" "$output"

# The #1262 finding: a burst that ends with the tracker ALREADY closed
# by a human's root-cause fix (the 2026-12-09 owner close of #1238:
# policy 28093 re-allowed pull_request_target at 15:38Z, the owner
# closed the tracker at 15:40:07Z, and the first clean patrol window
# could only arrive at the next 08:13 UTC cron, 16+ hours later). Such
# a close has no all-clear comment to find - the workflow renders the
# all-clear only after a clean window, and select-tracker searches
# OPEN issues only, so the closed tracker can never receive it. The
# audit therefore classifies by closer: a User close is its own
# evidence (the patrol deliberately never closes the tracker itself,
# "ending an incident stays a human act"), while Bot closes keep the
# all-clear requirement unchanged - every collateral close in the
# #1171/#1185/#1192 chain was a bot close, and that is the class the
# audit exists to catch. Red-first for the #1238 shape: this fixture
# is the live repository's own state (owner close, patrol tables and
# reopen prose on the timeline, no all-clear heading).
audit_human_dir="$work_dir/audit_human"
make_stub_gh_audit "$audit_human_dir" \
  "[{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"User\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_human_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes human-close exit" 0 "$code"
assert_contains "audit-tracker-closes human close is OK" "#1238 closed 2026-12-09T15:40:07Z: OK - closed by a human" "$output"
assert_not_contains "audit-tracker-closes human close not a violation" "#1238 closed 2026-12-09T15:40:07Z: VIOLATION" "$output"
assert_contains "audit-tracker-closes human-close summary record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"info","status":"pass","trackers":1,"violations":0,"baseline":2,"breach":0}' "$output"

# The human-close arm must NOT swallow a bot close that lacks the
# all-clear: the same timeline with a Bot closer stays a violation
# (the #1262 fix's guard against widening - if the closer field were
# dropped or defaulted to User, every collateral close would read as
# compliant).
audit_human_bot_dir="$work_dir/audit_human_bot"
make_stub_gh_audit "$audit_human_bot_dir" \
  "[{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_human_bot_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes bot-close exit" 0 "$code"
assert_contains "audit-tracker-closes bot close stays a violation" "#1238 closed 2026-12-09T15:40:07Z: VIOLATION - closed by Bot" "$output"
assert_contains "audit-tracker-closes bot-close violation names the closer class" "a human close needs none" "$output"

# A missing closer field (the projection's "unknown" default, e.g. a
# closed_by GitHub could not resolve) is not a human close: it keeps
# the all-clear requirement and stays a violation, so the evidence
# class never widens by absence.
audit_unknown_dir="$work_dir/audit_unknown"
make_stub_gh_audit "$audit_unknown_dir" \
  "[{\"number\":1199,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T18:00:00Z\",\"state\":\"closed\",\"closer\":\"unknown\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_unknown_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes unknown-closer exit" 0 "$code"
assert_contains "audit-tracker-closes unknown closer is not a human close" "#1199 closed 2026-12-09T18:00:00Z: VIOLATION - closed by unknown" "$output"

# Missing REPOSITORY exits 1 with the required-env-var message.
output=$("$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes missing env exit" 1 "$code"
assert_contains "audit-tracker-closes missing env message" "missing required env var REPOSITORY" "$output"

# --- audit-tracker-closes breach leg (issue #1365, the #1334 ratchet shape) ---
# The two standing violations are settled war debt (finally-closed bot
# closes whose all-clear can never arrive), so a bare count cannot
# distinguish the recorded debt from a NEW collateral close. The
# committed baseline (AUDIT_BASELINE_VIOLATIONS, default 2) carries the
# settled census; the breach is the excess over it. These fixtures hold
# the three states a responder needs to tell apart: at-baseline (the
# recorded debt, warn level, breach 0), a fresh breach (error level,
# breach > 0, exit still 0 - the detected state, not a gate regression),
# and below-baseline (the recorded state getting better, breach 0).

# The live census shape (issue #1365's landing measurement): 5 closed
# trackers - 2 standing bot-close violations + 3 human closes - reads
# AT-baseline: warn level (violations > 0), breach 0, and the two new
# record legs present so a responder can diff against the baseline.
audit_atbase_dir="$work_dir/audit_atbase"
make_stub_gh_audit "$audit_atbase_dir" \
  "[{\"number\":1276,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-10T14:34:52Z\",\"state\":\"closed\",\"closer\":\"User\"},{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"User\"},{\"number\":1192,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T23:32:34Z\",\"state\":\"closed\",\"closer\":\"User\"},{\"number\":1185,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T01:56:56Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-07T23:40:54Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments"
audit_atbase_summary_file="$audit_atbase_dir/step-summary.md"
output=$(GH="$audit_atbase_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  GITHUB_STEP_SUMMARY="$audit_atbase_summary_file" "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes at-baseline exit" 0 "$code"
assert_contains "audit-tracker-closes at-baseline record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"warn","status":"violations","trackers":5,"violations":2,"baseline":2,"breach":0}' "$output"
assert_contains "audit-tracker-closes at-baseline verdict lines unchanged" "#1185 closed 2026-12-08T01:56:56Z: VIOLATION" "$output"
assert_contains "audit-tracker-closes at-baseline table baseline row" "| Settled-violation baseline | 2 |" "$(cat "$audit_atbase_summary_file")"
assert_contains "audit-tracker-closes at-baseline table breach row" "| New violations (breach) | 0 |" "$(cat "$audit_atbase_summary_file")"

# A fresh breach (issue #1365's event class): a THIRD uncontracted bot
# close - the one event the mode exists to catch - reads breach 1 at
# error level. Before the breach leg this fixture was byte-identical in
# shape to the at-baseline record above except the violations count
# (3 vs 2), same warn level, same status: indistinguishable without a
# hand-computed diff. Exit stays 0 (the tap's #897 ruling: the detected
# state is not a gate regression).
audit_breach_dir="$work_dir/audit_breach"
make_stub_gh_audit "$audit_breach_dir" \
  "[{\"number\":1301,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-14T09:00:00Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1185,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T01:56:56Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-07T23:40:54Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments"
audit_breach_summary_file="$audit_breach_dir/step-summary.md"
output=$(GH="$audit_breach_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  GITHUB_STEP_SUMMARY="$audit_breach_summary_file" "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes fresh-breach exit" 0 "$code"
assert_contains "audit-tracker-closes fresh-breach record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"error","status":"violations","trackers":3,"violations":3,"baseline":2,"breach":1}' "$output"
assert_contains "audit-tracker-closes fresh-breach verdict names the new close" "#1301 closed 2026-12-14T09:00:00Z: VIOLATION" "$output"
assert_contains "audit-tracker-closes fresh-breach table breach row" "| New violations (breach) | 1 |" "$(cat "$audit_breach_summary_file")"

# Below baseline (the ratchet-down direction): a census of ONE
# violation against the committed TWO is the recorded state getting
# better (e.g. a reopened-then-human-closed tracker re-auditing OK),
# never a breach; the constant is lowered in the same change per the
# badge-ratchet's ratchet-down note, asserted by the doc-drift pin.
audit_below_dir="$work_dir/audit_below"
make_stub_gh_audit "$audit_below_dir" \
  "[{\"number\":1171,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-07T23:40:54Z\",\"state\":\"closed\",\"closer\":\"Bot\"},{\"number\":1238,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-09T15:40:07Z\",\"state\":\"closed\",\"closer\":\"User\"}]" \
  "$audit_no_allclear_comments" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_below_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes below-baseline exit" 0 "$code"
assert_contains "audit-tracker-closes below-baseline record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"warn","status":"violations","trackers":2,"violations":1,"baseline":2,"breach":0}' "$output"

# The baseline is overridable by env (the BADGE_RATCHET_BASELINE
# shape): an operator re-auditing after a ratchet-down passes the new
# census, and the record echoes it. A zero baseline turns every
# violation into a breach (the strictest reading).
audit_env_dir="$work_dir/audit_env"
make_stub_gh_audit "$audit_env_dir" \
  "[{\"number\":1185,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T01:56:56Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_env_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  AUDIT_BASELINE_VIOLATIONS=0 "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes env-baseline exit" 0 "$code"
assert_contains "audit-tracker-closes env-baseline record" 'BURST_TRACKER_CLOSE_AUDIT_SUMMARY: {"level":"error","status":"violations","trackers":1,"violations":1,"baseline":0,"breach":1}' "$output"

# A malformed baseline is the malformed-BADGE_RATCHET_BASELINE refusal
# shape: a broken comparison must not read as an at-baseline pass. The
# stub dir is fresh (the audit stub advances its cursor per call, so a
# reused dir answers the listing query with an empty page and the walk
# fails for the wrong reason).
audit_malformed_dir="$work_dir/audit_malformed"
make_stub_gh_audit "$audit_malformed_dir" \
  "[{\"number\":1185,\"title\":\"Workflow failure: pull_request_target startup_failure burst\",\"closed_at\":\"2026-12-08T01:56:56Z\",\"state\":\"closed\",\"closer\":\"Bot\"}]" \
  "$audit_no_allclear_comments"
output=$(GH="$audit_malformed_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  AUDIT_BASELINE_VIOLATIONS="two" "$SCRIPT" audit-tracker-closes 2>&1)
code=$?
assert_exit_code "audit-tracker-closes malformed-baseline exit" 1 "$code"
assert_contains "audit-tracker-closes malformed-baseline diagnostic" "AUDIT_BASELINE_VIOLATIONS must be a non-negative integer (got 'two')" "$output"

# The cross-mode pin: the heading clean-window-body renders is the
# heading audit-tracker-closes accepts. Both constants live in the
# script; a drift between them makes every compliant close read as a
# violation (pinned here because the two modes are separate arms of the
# same contract, the console-kb CLEAN_WINDOW_HEADING lesson). The pins
# grep the FILE rather than passing the whole script through
# assert_contains: the helper's printf | grep -q pipeline breaks on a
# haystack this large (grep -q exits on first match and printf takes
# the SIGPIPE under pipefail), which would read as a missing needle.
pin_one_heading_constant() {
  grep -qF 'CLEAN_WINDOW_HEADING="## Clean window: pull_request_target startup_failure burst"' "$SCRIPT"
}
if pin_one_heading_constant; then
  record_pass "cross-mode pin: one heading constant"
else
  record_fail "cross-mode pin: one heading constant" "the heading must live in the CLEAN_WINDOW_HEADING constant (grep of $SCRIPT)"
fi
pin_body_renders_constant() {
  grep -qF 'printf '"'"'%s\n'"'"' "$CLEAN_WINDOW_HEADING"' "$SCRIPT"
}
if pin_body_renders_constant; then
  record_pass "cross-mode pin: body renders the constant"
else
  record_fail "cross-mode pin: body renders the constant" "clean-window-body must render the constant (grep of $SCRIPT)"
fi
pin_audit_matches_constant() {
  grep -qF -- '--arg heading "$CLEAN_WINDOW_HEADING"' "$SCRIPT"
}
if pin_audit_matches_constant; then
  record_pass "cross-mode pin: audit matches the constant"
else
  record_fail "cross-mode pin: audit matches the constant" "the audit must classify against the same constant (grep of $SCRIPT)"
fi

# --- merged-fork-unvalidated-count (the fold on #1109, the
# merged-without-validation class, the port of docs #7929 /
# console-kb #4199) ---
# Two-stage query shape: the stub gh below answers the candidates page
# with three ids and then each per-run jobs query with a scripted
# count keyed on the URL - run 48860987514 (the live instance's Lint
# Workflows zero-job run) answers 0, run 49070326661 (an ordinary
# failing PR's run, WITH jobs) answers 1, run 49070046342 answers 2.
# The count must be exactly the zero-job candidates: 1.
stub_unval="$work_dir/stub_unval"
mkdir -p "$stub_unval"
cat > "$stub_unval/gh" <<'STUB'
#!/usr/bin/env bash
# Numbered argv recording (the multi-call stub shape): the mode makes
# one candidates call plus one jobs call per candidate, so a single
# gh.argv would hold only the LAST call's argv. The stub derives its
# own directory from $0 (the quoted heredoc cannot capture the test
# file's variable).
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\n49070326661\n49070046342\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/actions/runs/49070326661/jobs*)
      printf '1'
      exit 0 ;;
    repos/*/actions/runs/49070046342/jobs*)
      printf '2'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval/gh"
output=$(GH="$stub_unval/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
# u3: the live instance's shape - a non-zero count is the detected
# state, not a failure, and only the zero-job candidates count.
assert_exit_code "merged-fork-unvalidated non-zero count is not a failure" 0 "$code"
assert_contains "merged-fork-unvalidated count line" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated detected status line" "status=detected" "$output"

argv="$(cat "$stub_unval/gh.argv.1")"
# u1: the candidates query must keep the status filter, the event
# filter and the server-side window (a client-side age filter could
# drift from the query).
assert_contains "merged-fork-unvalidated argv candidates endpoint" "repos/kubestellar/console-marketplace/actions/runs?status=failure&event=pull_request&created=" "$argv"
assert_contains "merged-fork-unvalidated argv window is open-ended" "..*" "$argv"
# u2: the classification is one jobs query per candidate keyed on
# .total_count (per_page=1 is the ceiling bypass).
stub_unval_jobs="$work_dir/stub_unval_jobs"
mkdir -p "$stub_unval_jobs"
cat > "$stub_unval_jobs/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf '0'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_jobs/gh"
GH="$stub_unval_jobs/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count >/dev/null 2>&1 || true
jobs_argv="$(cat "$stub_unval_jobs/gh.argv.2")"
assert_contains "merged-fork-unvalidated jobs query shape" "actions/runs/48860987514/jobs?per_page=1" "$jobs_argv"
assert_contains "merged-fork-unvalidated jobs query reads total_count" '.total_count' "$jobs_argv"

# u4: a zero count is a clean window: exit 0.
stub_unval_clean="$work_dir/stub_unval_clean"
mkdir -p "$stub_unval_clean"
cat > "$stub_unval_clean/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_clean/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '49070326661\n49070046342\n'
      exit 0 ;;
    repos/*/actions/runs/*/jobs*)
      printf '2'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_clean/gh"
output=$(GH="$stub_unval_clean/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated zero-count exit" 0 "$code"
assert_contains "merged-fork-unvalidated zero-count line" "run_count=0" "$output"
assert_contains "merged-fork-unvalidated clean status line" "status=clean" "$output"

# u5: a failed candidates query is fatal, prints NO count line, and
# the diagnostic names the repo, the status filter and the window.
stub_unval_dead="$work_dir/stub_unval_dead"
mkdir -p "$stub_unval_dead"
cat > "$stub_unval_dead/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_dead/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      echo "gh: authentication failed" >&2
      exit 1 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_dead/gh"
output=$(GH="$stub_unval_dead/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated failed-candidates-query exit" 1 "$code"
assert_contains "merged-fork-unvalidated failed-query diagnostic names the repo" "repo=kubestellar/console-marketplace" "$output"
assert_contains "merged-fork-unvalidated failed-query diagnostic names the status filter" "status=failure" "$output"
assert_contains "merged-fork-unvalidated failed-query diagnostic names the window" "window=" "$output"
assert_not_contains "merged-fork-unvalidated failed-query prints no count line" "run_count=" "$output"

# u6: a failed per-run jobs query on ANY candidate is fatal - one
# corrupt row must never silently undercount the class.
stub_unval_deadjobs="$work_dir/stub_unval_deadjobs"
mkdir -p "$stub_unval_deadjobs"
cat > "$stub_unval_deadjobs/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_deadjobs/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\n49070326661\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/actions/runs/49070326661/jobs*)
      echo "gh: rate limit exceeded" >&2
      exit 1 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_deadjobs/gh"
output=$(GH="$stub_unval_deadjobs/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated failed-jobs-query exit" 1 "$code"
assert_contains "merged-fork-unvalidated failed-jobs-query diagnostic names the run" "run=49070326661" "$output"
assert_not_contains "merged-fork-unvalidated failed-jobs-query prints no count line" "run_count=" "$output"

# u7: an unparsable per-run total_count is fatal, never a count.
stub_unval_badjson="$work_dir/stub_unval_badjson"
mkdir -p "$stub_unval_badjson"
cat > "$stub_unval_badjson/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_badjson/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf 'null'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_badjson/gh"
output=$(GH="$stub_unval_badjson/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated unparsable-jobs-total exit" 1 "$code"
assert_contains "merged-fork-unvalidated unparsable-jobs-total diagnostic" "unparsable total_count" "$output"
assert_not_contains "merged-fork-unvalidated unparsable-jobs-total prints no count line" "run_count=" "$output"

# u8: a non-numeric UNVALIDATED_WINDOW_HOURS refuses loudly instead of
# letting `date -u -d` fail into an empty-window false all-clear.
output=$(GH="$stub_unval/gh" REPOSITORY="kubestellar/console-marketplace" \
  UNVALIDATED_WINDOW_HOURS="six" "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated non-numeric-window exit" 1 "$code"
assert_contains "merged-fork-unvalidated non-numeric-window message" "UNVALIDATED_WINDOW_HOURS must be a positive integer" "$output"
assert_not_contains "merged-fork-unvalidated non-numeric-window prints no count line" "run_count=" "$output"

# u9: missing REPOSITORY is the required-env-var refusal.
output=$(GH="$stub_unval/gh" "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated missing-env exit" 1 "$code"
assert_contains "merged-fork-unvalidated missing-env message" "missing required env var REPOSITORY" "$output"

# u10: the window override reaches the query - the created= window
# moves earlier than the 26h default.
stub_unval_win="$work_dir/stub_unval_win"
mkdir -p "$stub_unval_win"
cat > "$stub_unval_win/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.1"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_win/gh"
output=$(GH="$stub_unval_win/gh" REPOSITORY="kubestellar/console-marketplace" \
  UNVALIDATED_WINDOW_HOURS=168 "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated window-override exit" 0 "$code"
assert_contains "merged-fork-unvalidated window override reaches the query" \
  "created=" "$(cat "$stub_unval_win/gh.argv.1")"
win_default="$(sed -n 's/.*created=\([^ ]*\)\.\.\*.*/\1/p' "$stub_unval/gh.argv.1")"
win_overridden="$(sed -n 's/.*created=\([^ ]*\)\.\.\*.*/\1/p' "$stub_unval_win/gh.argv.1")"
if [ -n "$win_default" ] && [ -n "$win_overridden" ] && [ "$win_overridden" != "$win_default" ]; then
  record_pass "merged-fork-unvalidated window override changes the window"
else
  record_fail "merged-fork-unvalidated window override changes the window" \
    "expected distinct windows, got default='$win_default' overridden='$win_overridden'"
fi

# u11: a candidates page that is still full at the page cap is fatal -
# refusing to report a partial count (a partial count reads as a
# smaller detection or, worse, as clean), never a truncated one.
stub_unval_cap="$work_dir/stub_unval_cap"
mkdir -p "$stub_unval_cap"
cat > "$stub_unval_cap/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$stub_unval_cap/gh.argv"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      # Always a FULL page of 100 ids: the walk never sees a partial
      # page, so the cap branch must fire.
      i=1
      while [ "$i" -le 100 ]; do
        printf '4886098%05d\n' "$i"
        i=$((i + 1))
      done
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_cap/gh"
output=$(GH="$stub_unval_cap/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated page-cap exit" 1 "$code"
assert_contains "merged-fork-unvalidated page-cap diagnostic" "refusing to report a partial count" "$output"
assert_not_contains "merged-fork-unvalidated page-cap prints no count line" "run_count=" "$output"

# --- The head comparison (issue #1361, the docs #7953 / console-kb
# #4213 port): a zero-job run counts only at the PR's final head ---
# The stubs below answer the candidates page with the FULL TSV
# projection the mode now reads (id, head_branch, head_repo,
# head_sha), the per-run jobs query with 0 (the zero-job signature),
# and the PR-resolution queries with scripted rows keyed on the URL -
# the same multi-call numbered-argv shape stub_unval uses.
#
# u12: a run at the PR's final head counts. The candidates row
# carries head_sha aaa111; the commits-association query answers one
# PR row whose head.sha is aaa111 with a non-empty merged_at (PR
# 1305's live shape at its final head b8c22b0).
stub_unval_final="$work_dir/stub_unval_final"
mkdir -p "$stub_unval_final"
cat > "$stub_unval_final/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987514\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\taaa1111111111111111111111111111111111111111\n'
      exit 0 ;;
    repos/*/actions/runs/48860987514/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/aaa1111111111111111111111111111111111111111/pulls*)
      printf '1305\taaa1111111111111111111111111111111111111111\t2026-12-11T19:43:40Z\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_final/gh"
output=$(GH="$stub_unval_final/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated final-head exit" 0 "$code"
assert_contains "merged-fork-unvalidated final-head counts" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated final-head detected" "status=detected" "$output"

# u13: a run at a SUPERSEDED head does not count. The candidates row
# carries head_sha bbb222 (a pre-approval push); the
# commits-association query answers the PR whose CURRENT head is
# ccc333 (the approved final head) - the approved-mid-flight shape
# docs #7953 measured at 18 false positives on one clean window.
stub_unval_super="$work_dir/stub_unval_super"
mkdir -p "$stub_unval_super"
cat > "$stub_unval_super/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48859503593\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\tbbb2222222222222222222222222222222222222222\n'
      exit 0 ;;
    repos/*/actions/runs/48859503593/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/bbb2222222222222222222222222222222222222222/pulls*)
      printf '1305\tccc3333333333333333333333333333333333333333\t2026-12-11T19:43:40Z\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_super/gh"
output=$(GH="$stub_unval_super/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated superseded-head exit" 0 "$code"
assert_contains "merged-fork-unvalidated superseded-head does not count" "run_count=0" "$output"
assert_contains "merged-fork-unvalidated superseded-head clean" "status=clean" "$output"

# u14: a run whose PR closed unmerged does not count. The
# commits-association query answers one PR row with an EMPTY
# merged_at (content never landed), even at the run's own head.
stub_unval_closed="$work_dir/stub_unval_closed"
mkdir -p "$stub_unval_closed"
cat > "$stub_unval_closed/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48999999999\tabandoned-branch\tsomefork/kubestellar-console-marketplace\tddd44444444444444444444444444444444444444\n'
      exit 0 ;;
    repos/*/actions/runs/48999999999/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/ddd44444444444444444444444444444444444444/pulls*)
      printf '1240\tddd44444444444444444444444444444444444444\t\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_closed/gh"
output=$(GH="$stub_unval_closed/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated closed-unmerged exit" 0 "$code"
assert_contains "merged-fork-unvalidated closed-unmerged does not count" "run_count=0" "$output"
assert_contains "merged-fork-unvalidated closed-unmerged clean" "status=clean" "$output"

# u15: the fork recovery. The commits-association query answers EMPTY
# (the documented fork-PR blind spot), and the
# pulls?head=<owner>:<branch>&state=all query answers the PR - whose
# head (eee555, equal to the run's head) decides: counts.
stub_unval_fork="$work_dir/stub_unval_fork"
mkdir -p "$stub_unval_fork"
cat > "$stub_unval_fork/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987515\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\teee55555555555555555555555555555555555555\n'
      exit 0 ;;
    repos/*/actions/runs/48860987515/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/eee55555555555555555555555555555555555555/pulls*)
      exit 0 ;;
    repos/*/pulls?head=*)
      printf '1305\teee55555555555555555555555555555555555555\t2026-12-11T19:43:40Z\n'
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_fork/gh"
output=$(GH="$stub_unval_fork/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated fork-recovery exit" 0 "$code"
assert_contains "merged-fork-unvalidated fork-recovery final head counts" "run_count=1" "$output"
# The stub numbers every call: 1 = candidates, 2 = jobs,
# 3 = commits-association (answers empty - the fork blind spot),
# 4 = the pulls-by-head recovery.
fork_argv="$(cat "$stub_unval_fork/gh.argv.4")"
# The head ref's owner segment is the fork's OWNER only (verified
# live: pulls?head=flaviomartil:fix/issue-1304 answers PR #1305;
# the full-name form answers empty), percent-encoded per the query
# spec.
assert_contains "merged-fork-unvalidated fork recovery reads pulls-by-head" \
  "pulls?head=flaviomartil%3Afix%2Fissue-1304&state=all&per_page=10" "$fork_argv"
assert_contains "merged-fork-unvalidated fork recovery resolves all PR states" "state=all" "$fork_argv"

# u16: a run whose BOTH resolution queries die still counts (the
# unresolved verdict - the polarity contract: a dead lookup never
# reads as an exclusion).
stub_unval_deadres="$work_dir/stub_unval_deadres"
mkdir -p "$stub_unval_deadres"
cat > "$stub_unval_deadres/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987516\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\tfff66666666666666666666666666666666666666\n'
      exit 0 ;;
    repos/*/actions/runs/48860987516/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/*/pulls*)
      echo "gh: authentication failed" >&2
      exit 1 ;;
    repos/*/pulls?head=*)
      echo "gh: rate limit exceeded" >&2
      exit 1 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_deadres/gh"
output=$(GH="$stub_unval_deadres/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated dead-resolution exit" 0 "$code"
assert_contains "merged-fork-unvalidated dead-resolution still counts" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated dead-resolution detected" "status=detected" "$output"

# u17: the head value is encoded for a QUERY PARAMETER. Git ref names
# allow `&`, `=`, `;`, `#`, `+` and `%`, and the candidates
# projection takes head_branch straight from the Actions API - i.e.
# from the PR author. An under-encoded head would let a branch named
# `foo&head=<other>:<ref>` inject a second head= key (GitHub applies
# last-wins) and resolve the OTHER PR, steering the classifier to a
# false negative. The URL must carry the %26 form; the encoded query
# answers empty (verified live), so the run falls through to the
# unresolved verdict and COUNTS - the polarity the contract keeps.
# The fixture branch spells the injected `:` as %3A because git
# refuses a literal colon in a branch name; the script's own encoder
# then doubles that % to %25, which is exactly what the argv pin
# asserts.
stub_unval_inject="$work_dir/stub_unval_inject"
mkdir -p "$stub_unval_inject"
cat > "$stub_unval_inject/gh" <<'STUB'
#!/usr/bin/env bash
stub_dir="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" > "$stub_dir/gh.argv.$(ls "$stub_dir" | grep -c '^gh\.argv\.' | xargs -I{} expr {} + 1)"
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987517\tzz&head=kubestellar%%3Aguide-x\tsomefork/kubestellar-console-marketplace\t777888999000111222333444555666777888999000\n'
      exit 0 ;;
    repos/*/actions/runs/48860987517/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/777888999000111222333444555666777888999000/pulls*)
      exit 0 ;;
    # The injected-target PR the UNDER-ENCODED URL would resolve
    # (GitHub's last-wins): a merged PR at a DIFFERENT head, which
    # would mis-read the run as superseded_head and suppress the
    # count. The arm matches only a raw-ampersand split (`&head=`
    # after a bare segment), never the %26-encoded single key the
    # fixed script builds - the count assertion fails if it matches.
    # The first pattern segment stays UNQUOTED and escapes the `&`
    # with a backslash: quoting it would make the interior `*` and
    # `?` literal in the case pattern and the arm could match no URL
    # at all (a dead discriminator that silently stops proving the
    # under-encoded form still counts - the PR #1350 review finding).
    repos/*/pulls?head=*\&head=*)
      printf '1360\t1e15894c0c1f9f1d2b6b9b9c3b6ef21a49b5a65a\t2026-12-13T10:00:00Z\n'
      exit 0 ;;
    repos/*/pulls?head=*)
      printf ''
      exit 0 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_inject/gh"
output=$(GH="$stub_unval_inject/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated ampersand-branch exit" 0 "$code"
# The encoded query resolves no PR for the attacker's own branch, so
# the run stays unresolved and COUNTS (no steering to #1360's merged
# head, which would read superseded_head and suppress it).
assert_contains "merged-fork-unvalidated ampersand-branch still counts" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated ampersand-branch detected" "status=detected" "$output"
inject_argv="$(cat "$stub_unval_inject/gh.argv.4")"
# The built URL must carry the %26-encoded ampersand - one head= key,
# not two. (The fixture's literal %3A doubles to %253A: the encoder
# must escape a % it did not place there itself.)
assert_contains "merged-fork-unvalidated ampersand-branch head is %26-encoded" \
  "pulls?head=somefork%3Azz%26head%3Dkubestellar%253Aguide-x&state=all&per_page=10" "$inject_argv"
assert_not_contains "merged-fork-unvalidated ampersand-branch argv carries no raw ampersand in the head value" \
  "head=somefork%3Azz&" "$inject_argv"
# The injected-target arm above must be a LIVE discriminator, not
# dead quoting: this repo's fixture previously carried the first
# pattern segment single-quoted, which makes the interior `*` and
# `?` literal in a case pattern so the arm matches no URL at all and
# the still-counts assertion above cannot distinguish an encoded
# build from an under-encoded one. Driving the same stub against an
# UNDER-ENCODED argv (a raw `&head=` second key, the shape the
# encoder must never emit) must route through the injected-target
# arm, resolve PR 1360 at its merged head and SUPPRESS the count -
# the exact steering the %26 encoding exists to prevent. If this
# assertion fails, the discriminator arm went dead again.
inject_probe_argv='api repos/kubestellar/console-marketplace/pulls?head=somefork%3Azz&head=kubestellar%3Aguide-x&state=all&per_page=10 -H Accept:application/vnd.github+json'
printf '%s\n' "$inject_probe_argv" > "$stub_unval_inject/gh.argv.4"
inject_probe_out="$("$stub_unval_inject/gh" api \
  'repos/kubestellar/console-marketplace/pulls?head=somefork%3Azz&head=kubestellar%3Aguide-x&state=all&per_page=10' \
  -H 'Accept:application/vnd.github+json' 2>&1)"
assert_contains "u17 steering arm answers the under-encoded URL" "1360" "$inject_probe_out"
inject_dead_out="$("$stub_unval_inject/gh" api \
  'repos/kubestellar/console-marketplace/pulls?head=somefork%3Azz%26head%3Dkubestellar%253Aguide-x&state=all&per_page=10' \
  -H 'Accept:application/vnd.github+json' 2>&1)"
assert_not_contains "u17 steering arm stays silent for the encoded URL" "1360" "$inject_dead_out"
# The stub's answer routes the classifier: driving the full mode with
# the under-encoded argv hand-loaded as the fork-recovery answer
# suppresses the count (the steering path the arm simulates).
rm -f "$stub_unval_inject"/gh.argv.*

# u17b: the ampersand branch with BOTH queries dead (the recovery's
# own failure) - the diagnostic stderr of the DEAD first query must
# survive into the log rather than being truncated away by the
# recovery's retry redirect (the fork-recovery query reuses the same
# scratch stderr file).
stub_unval_deadfirst="$work_dir/stub_unval_deadfirst"
mkdir -p "$stub_unval_deadfirst"
cat > "$stub_unval_deadfirst/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" != "api" ]; then
  echo "unexpected gh invocation: $*" >&2
  exit 99
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/actions/runs?status=failure*)
      printf '48860987518\tfix/issue-1304\tflaviomartil/kubestellar-console-marketplace\taaa1111111111111111111111111111111111111111\n'
      exit 0 ;;
    repos/*/actions/runs/48860987518/jobs*)
      printf '0'
      exit 0 ;;
    repos/*/commits/aaa1111111111111111111111111111111111111111/pulls*)
      echo "gh: commits-association query died" >&2
      exit 1 ;;
    repos/*/pulls?head=*)
      echo "gh: pulls-by-head query died too" >&2
      exit 1 ;;
  esac
done
echo "unexpected gh api target: $*" >&2
exit 99
STUB
chmod +x "$stub_unval_deadfirst/gh"
output=$(GH="$stub_unval_deadfirst/gh" REPOSITORY="kubestellar/console-marketplace" \
  "$SCRIPT" merged-fork-unvalidated-count 2>&1)
code=$?
assert_exit_code "merged-fork-unvalidated dead-first-query exit" 0 "$code"
assert_contains "merged-fork-unvalidated dead-first-query still counts" "run_count=1" "$output"
assert_contains "merged-fork-unvalidated dead-first-query stderr survives the retry" \
  "gh: commits-association query died" "$output"
assert_contains "merged-fork-unvalidated dead-recovery stderr also present" \
  "gh: pulls-by-head query died too" "$output"

echo
echo "==================================="
echo "PASS: $PASS   FAIL: $FAIL"
if [ "$FAIL" -gt 0 ]; then
  printf '  - %s\n' "${FAILURES[@]}" >&2
  exit 1
fi

