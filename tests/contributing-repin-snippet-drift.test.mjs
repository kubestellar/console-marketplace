// Guards CONTRIBUTING.md's "Re-pinning the registry" snippet against the
// silent no-op class (issue #1597): the section's python heredoc carried
// its regexes escaped one backslash too many (raw\\.githubusercontent\\.
// com and \\g<1> in the markdown source, which an unquoted heredoc hands
// python as raw literals matching a literal backslash), so the snippet as
// pasted rewrote ZERO downloadUrls, still exited 0, and committed
// registry.json with only the updatedAt timestamp moved - a re-pin that
// looks exactly like a re-pin while leaving every entry on the old ref.
// The escaping defect survived two edits to the section (2d097a0 and
// 1e6cedb) because no drift suite read the snippet's content:
// tests/registry-verdict-enum-drift.test.mjs checks only that the
// section's heading is cited from the runbook.
//
// The pin extracts the snippet's re.sub literals from the markdown the
// way an unquoted heredoc delivers them (single-quoted python raw
// literals pass through byte-for-byte; bash substitutes $-expansions but
// never strips backslashes), replicates python raw-literal regex
// semantics with the JS RegExp constructor (a raw '\\.' and a JS '\\.'
// both mean a literal dot; '\\\\.' both mean a literal backslash plus any
// char - the no-op form), and requires the rewrite to actually happen
// against a fixture downloadUrl. This holds the doc to the same standard
// tests/contributing-seed-example-drift.test.mjs holds the seeding
// section: a documented mechanical step must do what it says.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const contributing = readFileSync(
  new URL('../CONTRIBUTING.md', import.meta.url),
  'utf8',
);

const FIXTURE_URL =
  'https://raw.githubusercontent.com/kubestellar/console-marketplace/main/dashboards/x.json';
const PIN = 'deadbeef';

// Locate the "Re-pinning the registry" section and its bash block.
const header = contributing.indexOf('## Re-pinning the registry');
assert.ok(header !== -1, 'CONTRIBUTING.md must keep the re-pinning section header');
const sectionEnd = contributing.indexOf('## ', header + 1);
const section = contributing.slice(
  header,
  sectionEnd === -1 ? undefined : sectionEnd,
);
const blocks = [...section.matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1]);
assert.ok(blocks.length > 0, 'the re-pinning section must keep its bash snippet');

// Extract the python heredoc body the way bash would deliver it.
let heredoc = null;
for (const block of blocks) {
  const m = block.match(/python3 - <<PY\n([\s\S]*?)\nPY\n/);
  if (m) {
    heredoc = m[1];
    break;
  }
}
assert.ok(
  heredoc !== null,
  'the re-pinning snippet must keep its python3 - <<PY heredoc',
);

// The re.sub call's literals, as they sit in the markdown.
const patternMatch = heredoc.match(/re\.sub\(\s*r'([^']*)'/);
const replaceMatch = heredoc.match(/r'(\\g<(\d+)>)'\s*\+\s*pin/);
assert.ok(patternMatch !== null, 'the heredoc must carry the re.sub pattern literal');
assert.ok(replaceMatch !== null, 'the heredoc must carry the \\g<1> replacement literal');
const pattern = patternMatch[1];
// python's \g<1> group reference is JS's $1.
const jsReplacement = '$' + replaceMatch[2] + PIN;

test('the re-pin snippet rewrites the downloadUrl it documents (no silent no-op)', () => {
  let re;
  try {
    re = new RegExp(pattern);
  } catch (err) {
    assert.fail(`the documented re.sub pattern is not a valid regex: ${err.message}`);
  }
  const match = FIXTURE_URL.match(re);
  assert.ok(
    match !== null,
    'the documented re-pin pattern must match a registry downloadUrl; ' +
      `against ${FIXTURE_URL} it matched nothing - a double-escaped pattern ` +
      '(raw\\\\. in the markdown) matches a literal backslash, no url contains ' +
      'one, and the snippet becomes a silent no-op that commits only the ' +
      'updatedAt bump (issue #1597)',
  );
  const rewritten = FIXTURE_URL.replace(re, jsReplacement);
  assert.ok(
    rewritten.includes(`/${PIN}/`),
    `the documented re-pin snippet must rewrite the downloadUrl ref to the pin (got ${rewritten})`,
  );
  // The no-op form must stay a no-op under this same harness: pinning the
  // discriminating direction, not just the happy path.
  const doubleEscaped = pattern.replace(/\\\./g, '\\\\.');
  assert.strictEqual(
    FIXTURE_URL.match(new RegExp(doubleEscaped)),
    null,
    'the double-escaped form (the pre-fix shape) must not match - if it does, ' +
      'this harness lost the discrimination issue #1597 filed on',
  );
});

test('the re-pin snippet refreshes the sha256 beside the pin', () => {
  assert.ok(
    /sha256/.test(heredoc),
    'the re-pin heredoc must keep the sha256 refresh beside the pin (the integrity gate fails a content edit without it)',
  );
});
