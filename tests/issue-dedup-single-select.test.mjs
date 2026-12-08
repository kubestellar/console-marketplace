// Pins the single-select contract of every "search for an existing open
// issue" dedup in the two alerting workflows that comment on or close
// tracked issues: .github/workflows/startup-failure-patrol.yml (the burst
// patrol job and the liveness job) and .github/workflows/workflow-failure-issue.yml
// (the open-issue job and the close-on-recovery job).
//
// Red-first against the 2026-12-08 tree: on that day the repository held
// two open issues under the patrol's exact dedup title (#1192 and #1238,
// the close/reopen flap's re-filing window 19:03:08Z-21:03:18Z), and the
// dedup jq at the time was a bare projection:
//
//   --jq '.[] | select(.title == env.SEARCH_TITLE) | .number'
//
// which emits ONE LINE PER MATCH, so issue_number carried two numbers and
// the comment step's gh issue comment "$ISSUE_NUMBER" argument was
// malformed. Every test below fails against that shape.
//
// The contract these tests pin:
//   1. the selection is reduced to a single number (sort | .[0], the
//      oldest open tracker) before it reaches an output;
//   2. a multi-match emits a ::warning:: line (the flap is an observable
//      state in the run log, never silently absorbed);
//   3. the same base jq filter shape is used at all four sites, so a
//      future edit cannot fix one site and leave the class;
//   4. the empty-match case emits an empty array (exists=false), never a
//      null or a multi-number passthrough.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const patrol = readFileSync(new URL('../.github/workflows/startup-failure-patrol.yml', import.meta.url), 'utf8');
const monitor = readFileSync(new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url), 'utf8');

// The base filter every site must carry: collect to an array, reduce a
// multi-match to [oldest, warning], a single match to [number], an empty
// match to []. The warning text is site-contextual after the shared
// prefix; the STRUCTURE is the contract.
const REDUCE_PREFIX = "--jq '[.[] | select(.title == env.SEARCH_TITLE) | .number] | if length > 1 then [ (sort | .[0]), (\"::warning::title dedup matched \"";
const REDUCE_SUFFIX = "elif length == 1 then [ .[0] ] else [] end' \\";

function jqFilters(text) {
  return [...text.matchAll(/--jq '(\[\.dp\[0] \| select\(\.title == env\.SEARCH_TITLE\) \| \.number\].*)' \\/g)].map((m) => m[1]);
}

function hasReducedFilter(text) {
  return (
    text.includes(REDUCE_PREFIX) && text.includes(REDUCE_SUFFIX) &&
    // the single-select post-processing must split the warning from the
    // number before the output is written, at every site that carries it
    (text.match(/if type == "array" then \(if length == 2 then \.\[1\], \(\.\[0\] \| tostring\) elif length == 1 then \(\.\[0\] \| tostring\) else empty end\) else \. end/g) || []).length > 0
  );
}

test('the patrol workflow reduces its burst dedup to one number with a logged warning', () => {
  const job = patrol.split('  patrol:', 2)[1].split('  liveness:', 1)[0];
  assert.ok(
    job.includes(REDUCE_PREFIX),
    'the patrol job burst dedup no longer reduces its selection to a single number; a same-titled pair (the 2026-12-08 #1192/#1238 state) breaks issue_number again',
  );
  assert.ok(
    job.includes('::warning::title dedup matched'),
    'the patrol job burst dedup no longer warns on a multi-match; the flap state becomes invisible',
  );
});

test('the patrol workflow reduces its liveness dedup to one number with a logged warning', () => {
  const job = patrol.split('  liveness:', 2)[1];
  assert.ok(
    job.includes(REDUCE_PREFIX),
    'the liveness job dedup no longer reduces its selection to a single number',
  );
  assert.ok(
    job.includes('::warning::title dedup matched'),
    'the liveness job dedup no longer warns on a multi-match',
  );
});

test('the monitor workflow reduces its open-issue dedup to one number with a logged warning', () => {
  const job = monitor.split('open-issue:', 2)[1].split('close-on-recovery:', 1)[0];
  assert.ok(
    job.includes(REDUCE_PREFIX),
    'the open-issue job dedup no longer reduces its selection to a single number',
  );
  assert.ok(hasReducedFilter(job), 'the open-issue job lost the warning/number split before its output is written');
});

test('the monitor workflow reduces its close-on-recovery dedup to one number with a logged warning', () => {
  const job = monitor.split('close-on-recovery:', 2)[1];
  assert.ok(
    job.includes(REDUCE_PREFIX),
    'the close-on-recovery job dedup no longer reduces its selection to a single number; a same-titled pair makes gh issue close receive a multi-number argument',
  );
  assert.ok(hasReducedFilter(job), 'the close-on-recovery job lost the warning/number split before its output is written');
});

test('all four dedup sites carry the same reduce-to-one post-processing', () => {
  // The post-processing that splits a [number, warning] pair must appear
  // in both workflows (the patrol has two sites, the monitor two).
  const patrolCount = (patrol.match(/if type == "array" then \(if length == 2 then \.\[1\], \(\.\[0\] \| tostring\) elif length == 1 then \(\.\[0\] \| tostring\) else empty end\) else \. end/g) || []).length;
  const monitorCount = (monitor.match(/if type == "array" then \(if length == 2 then \.\[1\], \(\.\[0\] \| tostring\) elif length == 1 then \(\.\[0\] \| tostring\) else empty end\) else \. end/g) || []).length;
  assert.equal(patrolCount, 2, `the patrol workflow carries ${patrolCount} reduce sites; expected 2 (burst + liveness)`);
  assert.equal(monitorCount, 2, `the monitor workflow carries ${monitorCount} reduce sites; expected 2 (open-issue + close-on-recovery)`);
});

test('no dedup site keeps the bare one-line-per-match projection', () => {
  // The 2026-12-08 shape: a bare projection emits one number per match.
  // If any of the four sites regresses to it, the single-tracker
  // assumption is broken again.
  for (const [name, text] of [['startup-failure-patrol.yml', patrol], ['workflow-failure-issue.yml', monitor]]) {
    const bare = text.match(/--jq '\.dp\[0\] \| select\(\.title == env\.SEARCH_TITLE\) \| \.number'/g) || text.match(/--jq '\.\[\] \| select\(\.title == env\.SEARCH_TITLE\) \| \.number'/g) || [];
    assert.equal(bare.length, 0, `${name} still carries the bare multi-match projection at ${bare.length} site(s)`);
  }
});
