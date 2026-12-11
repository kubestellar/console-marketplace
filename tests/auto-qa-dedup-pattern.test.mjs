// Pins the count-normalization contract of marketplace-auto-qa.yml's
// issue dedup (the extractPattern helper): a category whose finding
// counts change between nightly scans must dedup onto its existing
// open tracker, never file a fresh issue per count change. That
// normalization is the whole reason the nightly scan updates one
// tracker per category instead of filing one issue per run, and the
// ruled-stub suite pins everything around it (the closed-set fetch,
// the marker pair, the skip log line) without pinning the pattern
// function's own behavior: a regression that drops the numeric
// normalization - or widens the title prefix strip so category names
// stop distinguishing findings - would pass every existing test while
// making the next nightly scan file a fresh issue for every category
// whose counts moved. Issue #<ISSUE> is the tracker.
//
// The contract, pinned from the workflow's own source so the two
// cannot drift apart (the auto-qa-summary-drift convention):
//
//   1. the helper exists in the workflow (extractPattern), reading
//      its argument (not a captured global);
//   2. the [Auto-QA] prefix is stripped before comparison, so a
//      prefix change does not orphan every open tracker;
//   3. count-bearing words are normalized: two titles differing only
//      in their counts extract to the same pattern - the invariant
//      that keeps one tracker per category across count changes;
//   4. distinct category names stay distinct: two titles for
//      different categories never extract to the same pattern (the
//      inverse arm - over-normalization would merge unrelated
//      trackers);
//   5. the regex alternation the helper carries matches the title
//      vocabulary the same workflow emits, so the "same logic as
//      console" comment cannot silently outlive the vocabulary it
//      names (the marketplace copy emits 'error(s), warning(s)';
//      console's copy carries its own alternation for its own
//      vocabulary - each side's must match its own titles).
//
// Behavior is verified by evaluating the extracted helper against
// fixture titles built from the workflow's own title template, so the
// pin is on what the function DOES, not on its spelling.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(
  new URL('../.github/workflows/marketplace-auto-qa.yml', import.meta.url),
  'utf8',
);

// Extract the helper body from the workflow and evaluate it in a sandbox,
// the same "read the source, run the source" shape the ruled-stub suite's
// regex pins use - but here the assertions run the extracted function so
// they pin behavior, not bytes.
function extractHelper() {
  const match = workflow.match(
    /const extractPattern = \(title\) => \{([\s\S]*?)\n\s*\};/,
  );
  assert.ok(
    match,
    'marketplace-auto-qa.yml no longer defines extractPattern(title): the issue dedup lost its pattern helper (a bare title comparison files one issue per count change)',
  );
  const body = match[1];
  // The body is a plain return chain over `title`; evaluate it as a
  // function of its argument. Anything that references outer scope
  // (a captured variable) throws here, which is itself the pin: the
  // helper must be a pure function of its argument.
  return new Function('title', body.replace('return', 'return '));
}

test('the dedup helper exists and is a pure function of its title argument', () => {
  const helper = extractHelper();
  assert.strictEqual(
    typeof helper('[Auto-QA] Probe: 1 error(s)'),
    'string',
    'extractPattern must return a string for a title',
  );
});

test('count changes dedup onto one pattern (the one-tracker-per-category invariant)', () => {
  const helper = extractHelper();
  const a = helper('[Auto-QA] Card Presets: 3 error(s), 5 warning(s)');
  const b = helper('[Auto-QA] Card Presets: 0 error(s), 12 warning(s)');
  const c = helper('[Auto-QA] Card Presets: 120 error(s), 0 warning(s)');
  assert.strictEqual(
    a,
    b,
    'titles differing only in counts must extract to one pattern: a count change is an update to the open tracker, not a new category (dropping the numeric normalization files one issue per nightly count change)',
  );
  assert.strictEqual(
    a,
    c,
    'the count normalization must hold across magnitudes, not just small deltas',
  );
});

test('distinct categories stay distinct (over-normalization inverse arm)', () => {
  const helper = extractHelper();
  const presets = helper('[Auto-QA] Card Presets: 3 error(s), 5 warning(s)');
  const themes = helper('[Auto-QA] Themes: 3 error(s), 5 warning(s)');
  assert.notStrictEqual(
    presets,
    themes,
    'two categories must never extract to one pattern: over-normalization would merge unrelated trackers and update the wrong issue',
  );
});

test('the [Auto-QA] prefix strip keeps prefix changes from orphaning open trackers', () => {
  const helper = extractHelper();
  assert.ok(
    !helper('[Auto-QA] Card Presets: 3 error(s)').includes('auto-qa'),
    'the prefix must be stripped: keeping it in the pattern makes a prefix reword orphan every open tracker at once',
  );
});

test('the alternation matches the title vocabulary the workflow itself emits', () => {
  // The helper's count-word alternation and the title template the same
  // workflow builds are one contract in two places: the template emits
  // 'N error(s), M warning(s)' and the alternation names error|warning
  // (plus console's critical|high, carried from the copied shape). If the
  // template's vocabulary is reworded without the alternation following
  // (or vice versa), the "same logic as console" comment outlives the
  // code it describes. Pin both sides as they stand today.
  const template = workflow.match(
    /title: `\$\{prefix\} \$\{name\}: \$\{counts\.errors\} error\(s\), \$\{counts\.warnings\} warning\(s\)`/,
  );
  assert.ok(
    template,
    'the checks.push title template must keep its shape (prefix, category name, error and warning counts); if it is reworded, update this pin and the extractPattern alternation in the same change',
  );
  const alternation = workflow.match(
    /\\d\+\\s\*\(critical\|high\|error\|warning\)/,
  );
  assert.ok(
    alternation,
    "extractPattern's count-word alternation must keep naming error and warning: the title template above emits those words, and the 'Same logic as console' comment describes a console copy whose alternation matches ITS vocabulary - each side must match its own",
  );
});
