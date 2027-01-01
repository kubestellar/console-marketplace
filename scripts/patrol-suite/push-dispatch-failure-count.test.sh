# push-dispatch-failure-count section of the startup-failure patrol
# regression suite, added with the mode itself (issue #1604's script
# half, the port of the landed homebrew-tap #1294 / PR #1295
# reference implementation: the push/dispatch startup_failure class -
# runs event=push or event=workflow_dispatch that concluded
# startup_failure, the arms no other detector scopes to. This
# repository's recorded instances: the 8 OpenSSF Scorecard push runs
# of 2026-06-25 (28192960015..28198357848) and 2026-07-09/10
# (29047782407..29068534607), every one zero-job, only the last two
# ever caught and by the chance audit that filed #414).
# SOURCED by the harness in scripts/test_startup_failure_patrol.sh:
# it shares the harness's accumulator (record_pass/record_fail), its
# stub helpers (make_stub_gh and friends) and its work_dir cleanup
# trap; it must never be executed standalone. The stub gh records
# argv to gh.argv so the query shape is assertable; the multi-line
# parameter it prints is the --jq projection's own output (the
# page_runs marker plus one run id per push-or-dispatch run), the
# raw shape the mode parses. Multi-page cases write their own inline
# stubs (the ec10/ec11 shape): the harness's make_stub_gh serves one
# fixed page per invocation and cannot walk.
# shellcheck shell=bash
# shellcheck disable=SC2154  # work_dir, SCRIPT, REPO_ROOT, the record_*
# and assert_* helpers and the make_*_stub_gh factories come from
# scripts/test_startup_failure_patrol.sh, which sources this file; a
# part cannot be linted or run standalone.

# --- pd1: the query shape: repository-wide runs endpoint,
# status=startup_failure, BOTH window bounds server-side,
# per_page=100, the push/workflow_dispatch event filter riding the
# --jq projection, and the raw-count marker for pagination ---
pd_dir="$work_dir/pd_detected"
mkdir -p "$pd_dir"
printf '# page_runs 100\n' > "$pd_dir/p0"
for i in $(seq 1 66); do printf '%s\n' "$(( 28192960100 + i ))" >> "$pd_dir/p0"; done
printf '# page_runs 30\n28193766505\n28198357848\n' > "$pd_dir/p1"
pd_dir="$pd_dir" bash -c '
cat > "$pd_dir/gh" <<STUB
#!/usr/bin/env bash
set -u
CALLS_FILE="$pd_dir/gh.calls"
ORDINAL=0
[ -f "\$CALLS_FILE" ] && ORDINAL="\$(cat "\$CALLS_FILE")"
# argv is recorded on the FIRST call only (the shape assertions read
# one stable argv; a per-call overwrite would leave page 2'"'"'s argv,
# whose page=N differs from page 1'"'"'s).
if [ "\$ORDINAL" -eq 0 ]; then
  printf "%s\n" "\$*" > "$pd_dir/gh.argv"
fi
NEXT=\$((ORDINAL + 1))
printf "%s\n" "\$NEXT" > "\$CALLS_FILE"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
if [ "\$ORDINAL" -eq 0 ]; then cat "$pd_dir/p0"; else cat "$pd_dir/p1"; fi
exit 0
STUB
chmod +x "$pd_dir/gh"'
output=$(GH="$pd_dir/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch detected-window exit" 0 "$code"
assert_contains "push-dispatch detected count line" "run_count=68" "$output"
assert_contains "push-dispatch detected status line" "status=detected" "$output"
pd_line_count="$(printf '%s\n' "$output" | grep -c . || true)"
if [ "$pd_line_count" -eq 2 ]; then
  record_pass "push-dispatch two-line stdout contract"
else
  record_fail "push-dispatch two-line stdout contract" "expected exactly two output lines (run_count + status), got $pd_line_count:
--- output ---
$output
--------------"
fi
pd_argv="$(cat "$pd_dir/gh.argv")"
assert_contains "push-dispatch argv repository-wide runs endpoint" "repos/kubestellar/console-marketplace/actions/runs?status=startup_failure" "$pd_argv"
assert_contains "push-dispatch argv both window bounds server-side" "created=2026-12-30T10:00:00Z..2026-12-31T12:00:00Z" "$pd_argv"
assert_contains "push-dispatch argv page size" "per_page=100" "$pd_argv"
assert_contains "push-dispatch argv event filter selects push" '.event == "push"' "$pd_argv"
assert_contains "push-dispatch argv event filter selects workflow_dispatch" '.event == "workflow_dispatch"' "$pd_argv"
assert_contains "push-dispatch argv raw-count marker" '# page_runs' "$pd_argv"
assert_contains "push-dispatch argv id projection" '(.id | tostring)' "$pd_argv"
pd_calls="$(cat "$pd_dir/gh.calls")"
if [ "$pd_calls" -ge 2 ]; then
  record_pass "push-dispatch pages on a full mixed page"
else
  record_fail "push-dispatch pages on a full mixed page" \
    "the walk must page past a full raw page (100 raw runs, 68 push/dispatch); made $pd_calls call(s)"
fi

# --- pd2: a full mixed page pages on its RAW count even when the
# push/dispatch subset is small (the pagination trap the marker exists
# for): page 1 holds 100 raw runs of which ONE is push/dispatch;
# keying pagination on the filtered count would read the full page as
# partial and silently drop page 2's 40 push/dispatch runs ---
pd_dir2="$work_dir/pd_mixed"
mkdir -p "$pd_dir2"
{ printf '# page_runs 100\n28192960015\n'; } > "$pd_dir2/p0"
{ printf '# page_runs 100\n'; for i in $(seq 1 40); do printf '%s\n' "$(( 29047782500 + i ))"; done; } > "$pd_dir2/p1"
printf '# page_runs 5\n' > "$pd_dir2/p2"
pd_dir2="$pd_dir2" bash -c '
cat > "$pd_dir2/gh" <<STUB
#!/usr/bin/env bash
set -u
CALLS_FILE="$pd_dir2/gh.calls"
ORDINAL=0
[ -f "\$CALLS_FILE" ] && ORDINAL="\$(cat "\$CALLS_FILE")"
NEXT=\$((ORDINAL + 1))
printf "%s\n" "\$NEXT" > "\$CALLS_FILE"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
case "\$ORDINAL" in
  0) cat "$pd_dir2/p0" ;;
  1) cat "$pd_dir2/p1" ;;
  *) cat "$pd_dir2/p2" ;;
esac
exit 0
STUB
chmod +x "$pd_dir2/gh"'
output=$(GH="$pd_dir2/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch mixed-page exit" 0 "$code"
assert_contains "push-dispatch mixed-page count line" "run_count=41" "$output"
pd_calls2="$(cat "$pd_dir2/gh.calls")"
if [ "$pd_calls2" -ge 3 ]; then
  record_pass "push-dispatch pages past full mixed pages"
else
  record_fail "push-dispatch pages past full mixed pages" \
    "the walk must page past full mixed pages to the partial one; made $pd_calls2 call(s)"
fi

# --- pd3: a clean window (zero push/dispatch runs) prints run_count=0
# and status=clean, and exits 0 (a non-zero count is the detected
# state, not a failure) ---
pd_dir3="$work_dir/pd_clean"
mkdir -p "$pd_dir3"
printf '# page_runs 0\n' > "$pd_dir3/p0"
make_stub_gh "$pd_dir3" "# page_runs 0" 0
output=$(GH="$pd_dir3/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch clean-window exit" 0 "$code"
assert_contains "push-dispatch clean-window count line" "run_count=0" "$output"
assert_contains "push-dispatch clean-window status line" "status=clean" "$output"

# --- pd4: a failed query is fatal, prints NO count line, and the
# diagnostic names the repo, the page and the window ---
pd_dir4="$work_dir/pd_dead"
mkdir -p "$pd_dir4"
pd_dir4="$pd_dir4" bash -c '
cat > "$pd_dir4/gh" <<STUB
#!/usr/bin/env bash
printf "%s\n" "\$*" > "$pd_dir4/gh.argv"
echo "gh: authentication failed" >&2
exit 1
STUB
chmod +x "$pd_dir4/gh"'
output=$(GH="$pd_dir4/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch failed-query exit" 1 "$code"
assert_contains "push-dispatch failed-query diagnostic names the repo" "repo=kubestellar/console-marketplace" "$output"
assert_contains "push-dispatch failed-query diagnostic names the page" "page=1" "$output"
assert_contains "push-dispatch failed-query diagnostic names the window" "window=2026-12-30T10:00:00Z..2026-12-31T12:00:00Z" "$output"
assert_not_contains "push-dispatch failed-query prints no count line" "run_count=" "$output"

# --- pd5: an unparsable run id is fatal rather than an undercount ---
pd_dir5="$work_dir/pd_badid"
mkdir -p "$pd_dir5"
printf '# page_runs 2\nnot-an-id\n' > "$pd_dir5/p0"
make_stub_gh "$pd_dir5" "# page_runs 2
not-an-id" 0
output=$(GH="$pd_dir5/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch unparsable-id exit" 1 "$code"
assert_contains "push-dispatch unparsable-id diagnostic" "unparsable run id 'not-an-id'" "$output"
assert_contains "push-dispatch unparsable-id diagnostic names the page" "page=1" "$output"
assert_not_contains "push-dispatch unparsable-id prints no count line" "run_count=" "$output"

# --- pd6: an unparsable page_runs marker is fatal (a corrupt or
# stub-drifted response must not read as a partial page of zero) ---
pd_dir6="$work_dir/pd_badmarker"
mkdir -p "$pd_dir6"
make_stub_gh "$pd_dir6" "no marker at all" 0
output=$(GH="$pd_dir6/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch unparsable-marker exit" 1 "$code"
assert_contains "push-dispatch unparsable-marker diagnostic" "unparsable page_runs" "$output"
assert_not_contains "push-dispatch unparsable-marker prints no count line" "run_count=" "$output"

# --- pd7: a non-numeric PUSH_DISPATCH_WINDOW_HOURS fails loudly (the
# LOOKBACK_HOURS / EVENT_CALLER_WINDOW_HOURS refusal shape) ---
output=$(GH="$pd_dir3/gh" REPOSITORY="kubestellar/console-marketplace" \
  PUSH_DISPATCH_WINDOW_HOURS="twenty-six" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch non-numeric-window exit" 1 "$code"
assert_contains "push-dispatch non-numeric-window message" "PUSH_DISPATCH_WINDOW_HOURS must be a positive integer" "$output"
assert_not_contains "push-dispatch non-numeric-window prints no count line" "run_count=" "$output"

# --- pd7b: an octal-SHAPED PUSH_DISPATCH_WINDOW_HOURS (digit-only,
# leading zero) and a zero window are refused the same way: bash's
# arithmetic reads '08' as an octal literal and fails, leaving
# since_epoch unset and the query going out with no lower bound; '0'
# is a zero-width window that measures nothing - both are false
# all-clears ---
pd_dir3b="$work_dir/pd_octal"
mkdir -p "$pd_dir3b"
printf '# page_runs 0\n' > "$pd_dir3b/p0"
make_stub_gh "$pd_dir3b" "# page_runs 0" 0
for pd_octal_value in 08 09 010 0; do
  output=$(GH="$pd_dir3b/gh" REPOSITORY="kubestellar/console-marketplace" \
    PUSH_DISPATCH_WINDOW_HOURS="$pd_octal_value" \
    "$SCRIPT" push-dispatch-failure-count 2>&1)
  code=$?
  assert_exit_code "push-dispatch octal-window exit ($pd_octal_value)" 1 "$code"
  assert_contains "push-dispatch octal-window message ($pd_octal_value)" "PUSH_DISPATCH_WINDOW_HOURS must be a positive integer" "$output"
  assert_not_contains "push-dispatch octal-window prints no count line ($pd_octal_value)" \
    "run_count=" "$output"
done

# --- pd7c: a value that reaches the arithmetic still parses base 10
# (the 10# belt under the guard's braces): a plain two-digit window
# moves the created= bound by exactly that many hours ---
pd_dir3c="$work_dir/pd_base10"
mkdir -p "$pd_dir3c"
printf '# page_runs 0\n' > "$pd_dir3c/p0"
make_stub_gh "$pd_dir3c" "# page_runs 0" 0
output=$(GH="$pd_dir3c/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" PUSH_DISPATCH_WINDOW_HOURS=13 \
  "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch base-10 window exit" 0 "$code"
assert_contains "push-dispatch base-10 window bound reaches the query" \
  "created=2026-12-30T23:00:00Z..2026-12-31T12:00:00Z" "$(cat "$pd_dir3c/gh.argv")"


# --- pd7d: a non-numeric PUSH_DISPATCH_MAX_PAGES fails loudly the
# same way (the EVENT_CALLER_MAX_PAGES refusal shape) ---
output=$(GH="$pd_dir3/gh" REPOSITORY="kubestellar/console-marketplace" \
  PUSH_DISPATCH_MAX_PAGES="ten" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch non-numeric-pages exit" 1 "$code"
assert_contains "push-dispatch non-numeric-pages message" "PUSH_DISPATCH_MAX_PAGES must be a positive integer" "$output"
assert_not_contains "push-dispatch non-numeric-pages prints no count line" "run_count=" "$output"

# --- pd8: missing REPOSITORY is the required-env-var refusal ---
output=$(GH="$pd_dir3/gh" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch missing-env exit" 1 "$code"
assert_contains "push-dispatch missing-env message" "missing required env var REPOSITORY" "$output"

# --- pd9: a page-cap-exhausted walk is FATAL, naming the cap and the
# fetched total, never printing the walked-so-far count (a truncated
# window must never read as a clean one - the #1248/#1515 class's
# contract; a small push/dispatch subset on those pages would read as
# CLEAN) ---
pd_dir8="$work_dir/pd_cap"
mkdir -p "$pd_dir8"
printf '# page_runs 100\n28192960015\n' > "$pd_dir8/full"
pd_pages=()
for _ in $(seq 1 10); do pd_pages+=("$pd_dir8/full"); done
pd_dir8="$pd_dir8" bash -c '
pages=()
for f in "$pd_dir8"/full; do :; done
cat > "$pd_dir8/gh" <<STUB
#!/usr/bin/env bash
set -u
CALLS_FILE="$pd_dir8/gh.calls"
ORDINAL=0
[ -f "\$CALLS_FILE" ] && ORDINAL="\$(cat "\$CALLS_FILE")"
NEXT=\$((ORDINAL + 1))
printf "%s\n" "\$NEXT" > "\$CALLS_FILE"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
cat "$pd_dir8/full"
exit 0
STUB
chmod +x "$pd_dir8/gh"'
output=$(GH="$pd_dir8/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch page-cap exit" 1 "$code"
assert_contains "push-dispatch page-cap diagnostic" "page cap exhausted" "$output"
assert_contains "push-dispatch page-cap diagnostic names the cap" "raise PUSH_DISPATCH_MAX_PAGES (currently 10 pages x 100 runs)" "$output"
assert_not_contains "push-dispatch page-cap prints no count line" "run_count=" "$output"

# --- pd9a: a gh that succeeds while warning on stderr keeps the
# two-line stdout contract for the walk (the #1538 shape, the
# event-caller mode's e10a twin for this arm): the warning passes
# through to stderr while the page still parses, so a rate-limit
# notice cannot read as an unparsable page and red a healthy window ---
pd_dir9a="$work_dir/pd_warn"
mkdir -p "$pd_dir9a"
pd_dir9a="$pd_dir9a" bash -c '
cat > "$pd_dir9a/gh" <<STUB
#!/usr/bin/env bash
printf "%s\n" "\$*" > "$pd_dir9a/gh.argv"
if [ "\$1" != "api" ]; then
  echo "unexpected gh invocation: \$*" >&2
  exit 99
fi
echo "gh: warning: rate limit approaching" >&2
printf "# page_runs 1\n28192960015\n"
exit 0
STUB
chmod +x "$pd_dir9a/gh"'
output=$(GH="$pd_dir9a/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch warn-on-stderr exit" 0 "$code"
assert_contains "push-dispatch warn-on-stderr count line" "run_count=1" "$output"
assert_contains "push-dispatch warn-on-stderr warning passes through" "gh: warning: rate limit approaching" "$output"
assert_not_contains "push-dispatch warn-on-stderr no unparsable diagnostic" "unparsable page_runs" "$output"
pd_warn_stdout_only=$(GH="$pd_dir9a/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>/dev/null)
code=$?
assert_exit_code "push-dispatch warn-on-stderr stdout-only exit" 0 "$code"
if [ "$pd_warn_stdout_only" = "run_count=1
status=detected" ]; then
  record_pass "push-dispatch warn-on-stderr stdout is exactly the two lines"
else
  record_fail "push-dispatch warn-on-stderr stdout is exactly the two lines" \
    "expected 'run_count=1 + status=detected' on stdout alone, got '$pd_warn_stdout_only'"
fi

# --- pd10: the push and dispatch arms partition the burst arm's
# space: the projection selects push and workflow_dispatch only, so a
# pull_request_target run the burst arm owns is never double-counted
# here (the partition property the watch-table widening rides on) ---
pd_dir10="$work_dir/pd_partition"
mkdir -p "$pd_dir10"
printf '# page_runs 3\n28192960015\n28193766505\n28198357848\n' > "$pd_dir10/p0"
make_stub_gh "$pd_dir10" "# page_runs 3
28192960015
28193766505
28198357848" 0
output=$(GH="$pd_dir10/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch partition exit" 0 "$code"
pd_partition_argv="$(cat "$pd_dir10/gh.argv")"
if printf '%s\n' "$pd_partition_argv" | grep -q 'pull_request_target'; then
  record_fail "push-dispatch projection never selects the burst arm's event" \
    "the projection must select push and workflow_dispatch only; argv carried pull_request_target"
else
  record_pass "push-dispatch projection never selects the burst arm's event"
fi

# --- pd11: the event-caller mode's name filter and this mode's event
# filter are separate arms - the widened watch table's
# copilot-automation entry rides the event-caller projection (names),
# while this mode's projection carries no name filter at all (events
# only), so the two modes cannot silently swap filters ---
pd_dir11="$work_dir/pd_arm_separation"
mkdir -p "$pd_dir11"
make_stub_gh "$pd_dir11" "# page_runs 0" 0
output=$(GH="$pd_dir11/gh" REPOSITORY="kubestellar/console-marketplace" \
  NOW="2026-12-31 12:00 UTC" "$SCRIPT" push-dispatch-failure-count 2>&1)
code=$?
assert_exit_code "push-dispatch arm-separation exit" 0 "$code"
assert_not_contains "push-dispatch argv carries no watch-name filter" \
  "Copilot PR Automation" "$(cat "$pd_dir11/gh.argv")"
assert_not_contains "push-dispatch argv carries no watch-name JSON array" \
  '["Add Help Wanted Label"' "$(cat "$pd_dir11/gh.argv")"
