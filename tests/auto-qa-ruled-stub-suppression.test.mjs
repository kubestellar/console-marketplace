// Pins the permanent ruled-stub disposition arm of the Marketplace
// Auto-QA dedup (issue #1297, option (b)).
//
// The ordinary dedup in .github/workflows/marketplace-auto-qa.yml
// suppresses a finding only while an issue with the same title pattern
// is open or closed within the last 7 days. Issue #1251 ("[Auto-QA]
// Installability: 0 error(s), 5 warning(s)") closed 2026-12-09 with the
// five warnings owner-ruled as the accepted placeholder stub state
// (#1253/#1108: kubeflow-monitoring, cncf-kubeflow, cncf-notary,
// cncf-operator-framework, cncf-metal3 all carry `_placeholder: true` in
// their payloads), so the window expires 2026-12-16T07:21:37Z and the
// next nightly scan (2026-12-17 06:22 UTC) would re-file the ruled stub
// state as a fresh regression - the same detector-replay class the owner
// ruled on in #1277 ("a detector re-reporting an already-disposed state
// because nothing tells it the disposition is permanent").
//
// The landed arm: a category whose findings are ENTIRELY the validator's
// ruled placeholder warning (the "recognized placeholder/local-component
// pattern" branch of check_installability, keyed on the payload's own
// `_placeholder: true` marker - the ruling lives in the data, not a
// hand-maintained list in the workflow) is skipped whenever ANY closed
// auto-qa issue carries the same title pattern, however old. A genuine
// regression in the same category (a parse error, a non-placeholder
// unknown card_type, a fetch failure) produces a finding line the
// placeholder branch does not, so the every-line check fails and the
// category still files.
//
// These tests hold that shape so it cannot silently drift away:
//   1. the arm exists and runs on the closed set, not the 7-day window;
//   2. the arm keys on the ruled-stub marker string the validator emits;
//   3. the every-line guard is an every() over non-empty lines (an empty
//      or unavailable category output must NOT suppress anything);
//   4. the checks array exposes the raw category output the arm reads;
//   5. the skip log line carries its own greppable prefix, so the
//      disposition is visible in the nightly run log (issue #1297's
//      evidence trail);
//   6. the ordinary 7-day dedup is unchanged (open + recently closed),
//      so non-ruled categories keep the exact console-mirror behavior;
//   7. the validator still emits the marker the arm keys on (the
//      workflow arm and the python check cannot drift apart silently).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(
  new URL('../.github/workflows/marketplace-auto-qa.yml', import.meta.url),
  'utf8',
);
const urlSafety = readFileSync(
  new URL('../scripts/validate_marketplace_lib/url_safety.py', import.meta.url),
  'utf8',
);

test('the ruled-stub arm matches against all closed issues, not the 7-day window', () => {
  // The arm's closed-set lookup must read `closedIssues` (the full
  // fetch), not `recentlyClosedIssues`/`existingIssues` (the 7-day
  // window the ordinary dedup uses). Keying on the window would expire
  // with it and the Dec-17 re-file would arrive anyway.
  assert.match(
    workflow,
    /const closedPattern = closedIssues\.find\(i => extractPattern\(i\.title\) === checkPattern\);/,
    'the ruled-stub arm no longer looks up the closed set; it must read closedIssues directly (the 7-day recentlyClosedIssues window is the replay it exists to prevent)',
  );
});

test('the ruled-stub arm fires only when no open-or-recent duplicate exists', () => {
  // `!duplicate` guards the arm so the ordinary dedup keeps precedence:
  // an open tracker (or one closed inside the window) is updated by the
  // existing arm's own path, never silently skipped by this one.
  assert.match(
    workflow,
    /if \(!duplicate && closedPattern && isRuledStubOnly\(check\)\) \{/,
    'the ruled-stub arm lost its !duplicate guard; without it an open tracker stops receiving body updates',
  );
});

test("the arm keys on the validator ruled-stub marker string", () => {
  assert.match(
    workflow,
    /const RULED_STUB_MARKER = 'recognized placeholder\/local-component pattern; installs as an empty card until implemented';/,
    'the ruled-stub marker constant changed; the arm must key on the exact warning text check_installability emits for _placeholder payloads',
  );
});

test('the every-line guard requires findings and accepts only all-marker lines', () => {
  // lines.length > 0: an empty or "(details not available)" category
  // output must read as NOT ruled-stub (fail-open to filing), and
  // .every(...) means one non-placeholder finding re-arms the category.
  assert.match(
    workflow,
    /return lines\.length > 0 && lines\.every\(\(l\) => l\.includes\(RULED_STUB_MARKER\)\);/,
    'the isRuledStubOnly guard no longer requires a non-empty all-marker findings set; an empty output or a mixed category must not be suppressed',
  );
});

test('the checks array exposes the raw category output the arm reads', () => {
  // readCategoryOutput's result was previously reachable only through
  // buildBody's rendering; the arm reads the finding lines themselves,
  // so the pushed check must carry `output` as its own field.
  assert.match(
    workflow,
    new RegExp('checks\\.push\\(\\{[\\s\\S]*?\\n\\s*output,\\n\\s*labels: \\['),
    'the checks.push no longer exposes the raw category output; the ruled-stub arm would read undefined and fail open to re-filing',
  );
});

test('the skip decision carries its own greppable log prefix', () => {
  // "Skipping ruled-stub replay:" distinct from the ordinary arm's
  // "Skipping duplicate:" - the disposition must be visible in the
  // nightly run log (issue #1297's evidence trail) and greppable by the
  // runbook's reader without diffing the two arms' log lines apart.
  assert.match(
    workflow,
    /Skipping ruled-stub replay: /,
    'the ruled-stub skip log line lost its distinct prefix; the disposition is no longer distinguishable from the ordinary dedup skip',
  );
});

test('the ordinary 7-day dedup is unchanged (open + recently closed only)', () => {
  // The arm must be additive: the ordinary dedup still considers exactly
  // open plus recently-closed issues, mirroring console auto-qa. If this
  // line changes, the two repos' dedup semantics diverge silently.
  assert.match(
    workflow,
    /const recentlyClosedIssues = closedIssues\.filter\(i => new Date\(i\.closed_at\) > sevenDaysAgo\);/,
    'the ordinary dedup no longer filters closed issues to the 7-day window; the marketplace/console dedup mirror contract changed',
  );
  assert.match(
    workflow,
    /const existingIssues = \[\.\.\.openIssues, \.\.\.recentlyClosedIssues\];/,
    'the ordinary dedup no longer matches open + recently-closed issues only',
  );
});

test('the validator still emits the marker the arm keys on', () => {
  // The python side and the workflow arm are two halves of one
  // suppression: if check_installability's warning text changes, the
  // workflow's RULED_STUB_MARKER stops matching every line and the arm
  // fails open to re-filing - this pins the emitting branch so the pair
  // cannot drift apart silently (the auto-qa-summary-drift convention).
  assert.match(
    urlSafety,
    /f"recognized placeholder\/local-component "/,
    'check_installability no longer emits the ruled placeholder warning; the workflow arm keys on that exact text (RULED_STUB_MARKER) and the pair has drifted apart',
  );
  assert.match(
    urlSafety,
    /if payload\.get\("_placeholder"\) is True or os\.path\.isdir\(local_dir\):/,
    "the ruled-stub branch no longer keys on the payload _placeholder marker; the ruling would no longer live in the data",
  );
});

// ── The closed-set completeness contract (issue #1304) ──────────────────
//
// The arm's documented promise is "ALL closed auto-qa issues, however
// old". The pre-#1304 fetch read one page of 50 closed issues sorted by
// most-recent update, so a settled ruled-stub disposition could age out
// of the window the arm can see once 50 newer-updated closed issues
// existed - the predicted #1297 re-file would simply arrive later than
// predicted, with the runbook still claiming the clock was closed
// "permanently". These pins hold the fetch to the documented contract:
// the closed set must be paginated (github.paginate walks every page),
// never a bounded single page.

test('the closed-set fetch paginates the complete closed set (issue #1304)', () => {
  // github.paginate resolves to the concatenated array of every page, so
  // closedIssues is bounded only by the repository's real closed-issue
  // count. A single listForRepo call with per_page: 50 (the pre-#1304
  // shape) reads one top-50-by-recency window and silently ages settled
  // dispositions out of the arm's reach.
  assert.match(
    workflow,
    /github\.paginate\(github\.rest\.issues\.listForRepo, \{/,
    'the closed-set fetch is no longer paginated; the arm promises "ALL closed auto-qa issues, however old" and a single-page fetch (issue #1304) bounds that promise at a top-N-by-recency window',
  );
  // The pagination request must be for the CLOSED auto-qa set.
  assert.match(
    workflow,
    /github\.paginate\(github\.rest\.issues\.listForRepo, \{[^}]*state: 'closed',[^}]*labels: 'auto-qa',/s,
    'the paginated closed-set fetch no longer requests state closed with the auto-qa label',
  );
});

test('no bounded single-page closed-set fetch survives beside the paginate (issue #1304)', () => {
  // The pre-#1304 fetch: a closed-state listForRepo inside the dedup
  // Promise.all, carrying per_page: 50 and sort: 'updated'. If it ever
  // comes back, the arm's window shrinks back to a recency page.
  const boundedClosedFetch = /state: 'closed',[\s\S]{0,200}per_page: 50,/;
  assert.doesNotMatch(
    workflow,
    boundedClosedFetch,
    'a bounded single-page closed-set fetch (per_page: 50) is back beside the paginated one; that fetch bounds the "however old" promise at 50 recently-updated issues (issue #1304)',
  );
});

test('the truncated-category disarm is logged with its own prefix (issue #1304)', () => {
  // readCategoryOutput bounds the category file at PER_CATEGORY_LIMIT
  // lines and appends "- ... and N more" when truncated; the every-line
  // guard then reads only a prefix and the category files (fail-open,
  // the safe direction). The defect was that the disarm was SILENT: a
  // maintainer reading a fresh ruled-stub-shaped issue could not tell a
  // disarm from a genuine regression. The warning names the truncation
  // with its own greppable prefix so the disarm is visible in the run
  // log, the same evidence-trail convention the skip line carries.
  assert.match(
    workflow,
    /Ruled-stub arm not evaluated:/,
    'the truncated-category disarm is silent again; the warning naming PER_CATEGORY_LIMIT truncation is the only way a maintainer can tell a disarm from a regression (issue #1304)',
  );
  // The truncation detector must key on the report script's actual
  // truncation line shape, not a guess: auto_qa_report.py appends
  // "- ... and N more" (raw text: "- ... and {N} more") when the
  // category file is cut at PER_CATEGORY_LIMIT.
  assert.match(
    workflow,
    /const isTruncatedCategoryOutput = \(check\) => \{/,
    'the truncation detector is gone; the disarm warning would never fire (issue #1304)',
  );
  // The raw source of the detector's test line is:
  //   return /^- \.\.\. and \d+ more$/m.test(output);
  // Match it by escaping each literal backslash/dollar/slash exactly.
  const truncationTest = 'return /^- ' +
    '\\.' + '\\.' + '\\.' +
    ' and ' + '\\d+ more$' + '/m.test(output);';
  assert.ok(
    workflow.includes(truncationTest),
    `the truncation detector no longer matches the report script's "- ... and N more" truncation line (expected the source line: ${truncationTest}); the disarm warning would fire (or stay silent) on the wrong signal (issue #1304)`,
  );
  // And the disarm warning must actually key on the detector.
  assert.match(
    workflow,
    /isTruncatedCategoryOutput\(check\)/,
    'the disarm warning no longer consults the truncation detector; it would fire on categories that are not truncated (issue #1304)',
  );
});
