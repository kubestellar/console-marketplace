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

# The per-mode split (issue #1382): every mode's regression sections
# live in scripts/patrol-suite/<mode>.test.sh, discovered recursively
# below (the flat single file reached 3544 lines; the mcp sibling's
# numbered sections had already wrapped once there). Each part is
# SOURCED: it shares this accumulator, the stub helpers above and the
# work_dir cleanup trap, so a part is a section of THIS suite, not a
# subprocess - the PASS/FAIL totals stay one number and one exit code.
# Sorted for a stable run order; a part file that fails to source
# (syntax error) fails the suite loudly through bash's own error text.
SUITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/patrol-suite"
for part in $(find "$SUITE_DIR" -name '*.test.sh' -type f | sort); do
  # shellcheck source=/dev/null
  . "$part"
done

echo
echo "==================================="
echo "PASS: $PASS   FAIL: $FAIL"
# The suite's SHELL_UNIT_TESTS_SUMMARY record (issue #1487, the
# conftest.py shape applied to the shell arm): this harness is invoked
# by name in python-unit-tests.yml's "Run shell unit tests" step, and
# $GITHUB_STEP_SUMMARY is a runner-provided env var present in every
# step, so no workflow edit is needed - the runner's own tail emits the
# record. The verdict line above is captured (never re-run) so the
# record cannot disagree with it, and the emit sits BEFORE the exit
# verdict so a red suite still leaves the grep-able line behind (the
# emit-before-exit contract). The summary script's own exit mirrors
# only the caller-supplied status, so a python3-absent environment
# (none exists: every job that runs this suite already sets up Python)
# degrades to the suite's own verdict lines, never a changed verdict.
suite_status="pass"
if [ "$FAIL" -gt 0 ]; then
  suite_status="fail"
fi
if command -v python3 >/dev/null 2>&1; then
  if ! python3 "$REPO_ROOT/scripts/shell_unit_summary.py" \
      --job startup-failure-patrol \
      --status "$suite_status" \
      --suite-log <(printf 'PASS: %s   FAIL: %s\n' "$PASS" "$FAIL"); then
    if [ "$suite_status" = "pass" ]; then
      echo "shell_unit_summary.py failed on a green suite run" >&2
    fi
  fi
fi
if [ "$FAIL" -gt 0 ]; then
  printf '  - %s\n' "${FAILURES[@]}" >&2
  exit 1
fi

