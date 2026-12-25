// Guards the inline third copy of the dashboard/registry schema checks
// (issue #1513, the unlanded workflow half of the #789 dedup):
// `.github/workflows/validate-json.yml`'s "Validate dashboard format"
// step runs an inline Python heredoc that re-implements the checks whose
// canonical implementation lives in
// `scripts/validate_marketplace_lib/checks_schema.py` (shared by
// `scripts/validate_json_summary.py`). PR #790 landed the dedup for the
// two pushable sites and recorded the workflow half as deliberately not
// landed ("editing files under .github/workflows/ is rejected server-side
// for this automation tier"); #789 closed with that half open, and the
// half has since drifted further: issue #870's SHA-pinned downloadUrl fix
// never reached the inline copy, whose legacy `/main/(.+)$` regex silently
// skips every SHA-pinned entry (77 of 80 live entries at filing).
//
// Nothing else can see this copy. `check_workflow_inline_drift.py`
// compares copies only WITHIN workflows (the heredoc has no in-workflow
// twin), no drift suite reads the step's run block
// (`tests/fuzz-validate-json-wiring-drift.test.mjs` pins only the summary
// step's wiring), and the copy is a YAML-embedded string no test executes.
// The next schema fix that lands in the lib will again silently not apply
// to it.
//
// This suite holds the copy's known-divergent state in BOTH directions
// (the `check_workflow_inline_drift.py` KNOWN_DIVERGENCES ratchet shape,
// applied to a workflow-vs-lib pair):
//
//   1. while the three inline steps exist, each known divergence between
//      the inline heredoc and the canonical helpers must stay EXACTLY the
//      recorded one - the #870-class SHA-ref gap is pinned as a fact
//      (the copy's regex must match `/main/` only), so a future edit that
//      widens the copy's regex without deleting the steps fails here, as
//      does an edit that narrows the lib's regex while the copy keeps the
//      legacy form;
//   2. the canonical helpers the copy shadows must keep existing and keep
//      carrying the fixes the copy lacks (the SHA-ref regex's 40-hex arm,
//      the x/y/w/h position keys, the id path-safety guard, the
//      repo-escape guard), so a lib regression that narrows the canonical
//      checks to the inline copy's level fails here too;
//   3. the moment the three inline steps are REPLACED by the lib-backed
//      script (the issue's recommendation: the summary step already
//      exists, so the inline steps are deleted in the same edit), the
//      pins flip with the tree: the existence arms assert the replacement
//      instead, and the divergence arms stop applying. A tree where the
//      steps are gone but the suite still demands them, or vice versa,
//      fails loudly.
//
// The doc-truth direction: `runbooks/validate-json-ci-summary-gap.md`
// must keep recording the inline steps' state (present, and the live
// tracker for the remaining half) while they exist, and must not regain
// the pre-replacement "do not re-attempt this fix" wording after they
// are gone (that sentence described #621's summary-step fix, not #789's
// dedup half, but it reads as covering the whole workflow).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(
  new URL('../.github/workflows/validate-json.yml', import.meta.url),
  'utf8',
);
const checksSchema = readFileSync(
  new URL('../scripts/validate_marketplace_lib/checks_schema.py', import.meta.url),
  'utf8',
);
const summaryScript = readFileSync(
  new URL('../scripts/validate_json_summary.py', import.meta.url),
  'utf8',
);
const runbook = readFileSync(
  new URL('../runbooks/validate-json-ci-summary-gap.md', import.meta.url),
  'utf8',
);
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

// The inline heredoc's body: the python3 - <<'SCRIPT' step's payload,
// de-indented from its 10-column YAML indent. Derived from the file, never
// pasted, so a step rename or re-indent cannot silently detach the pins.
function inlineHeredoc(workflowText) {
  const start = workflowText.indexOf("python3 - <<'SCRIPT'");
  if (start < 0) return null;
  const bodyStart = workflowText.indexOf('\n', start) + 1;
  const end = workflowText.indexOf('\n          SCRIPT', bodyStart);
  const raw = workflowText.slice(bodyStart, end < 0 ? workflowText.length : end);
  return raw
    .split('\n')
    .map((line) => (line.startsWith(' '.repeat(10)) ? line.slice(10) : line))
    .join('\n');
}

// The three inline steps exist when each named step is still present with
// a run: body (the summary step's name is different, so it never counts).
function inlineStepsPresent() {
  const names = ['Validate registry.json', 'Validate dashboard files', 'Validate dashboard format'];
  const present = names.filter((n) =>
    workflow.split('\n').some((line) => line.trim() === `- name: ${n}`),
  );
  return { present, absent: names.filter((n) => !present.includes(n)) };
}

const inline = inlineHeredoc(workflow);
const steps = inlineStepsPresent();

// ── 1. The state the tree is in (present-half pins) ─────────────────────────

test('the inline heredoc is extracted from the workflow, not pasted', () => {
  // The extraction itself is the suite's foundation: if the heredoc moved
  // shape (a different delimiter, a different indent), every other arm
  // reports a wrong root cause. Positive control: the copy's imports.
  // State-gated the same way as the divergence arms: once the replacement
  // lands the heredoc is legitimately gone, and the flip arm below is
  // what then holds the job's shape.
  if (steps.absent.length > 0) return; // replaced: the flip arm covers it
  assert.ok(inline !== null, "the heredoc delimiter python3 - <<'SCRIPT' is gone from validate-json.yml while the inline steps remain: if the steps were replaced, this suite's state arms must flip in the same PR (issue #1513)");
  assert.match(inline, /^import glob, json, os, re, sys$/m);
});

test('while the inline steps exist, the runbook records their state and the open half', () => {
  // Doc-truth, the pre-replacement direction: the runbook must name all
  // three steps (its Scope Note already does) and must point at the live
  // tracker for the remaining dedup half, so a maintainer reading "do not
  // re-attempt this fix" has the open issue in hand.
  if (steps.absent.length > 0) return; // replaced: the flip arm below covers it
  for (const name of ['Validate registry.json', 'Validate dashboard files', 'Validate dashboard format']) {
    assert.ok(
      runbook.includes(name),
      `runbooks/validate-json-ci-summary-gap.md no longer names the inline step "${name}": the runbook is the copy's only doc surface; update it in the same PR that edits the step`,
    );
  }
  assert.ok(
    /issues\/1513|#1513\b/.test(runbook) || /issues\/1513|#1513\b/.test(workflow),
    'no surface cites issue #1513, the live tracker for the unlanded workflow half of the #789 dedup: the runbook must carry it while the inline steps exist',
  );
});

// ── 2. The recorded divergences stay exactly the recorded ones ──────────────

test('the recorded divergence: the inline copy still matches only the legacy /main/ ref', () => {
  if (steps.absent.length > 0) return; // replaced: nothing to pin
  // The #870-class gap, pinned as a fact. The copy's downloadUrl existence
  // check uses the legacy /main/(.+)$ regex only; the registry pins every
  // entry to a 40-hex commit SHA, so the check silently skips them all.
  // A future edit that widens the copy's regex (the half-fix) must fail
  // here so the maintainer lands the full replacement instead - a widened
  // inline copy is a fourth copy of the regex, one more site to keep
  // honest.
  assert.match(
    inline,
    /re\.search\(r"\/main\/\(\.\+\)\$"/,
    'the inline heredoc no longer carries the legacy /main/(.+)$ regex: if the copy was fixed in place, replace the three inline steps with scripts/validate_json_summary.py (issue #1513) and flip this suite\'s state arms in the same PR',
  );
  // And the copy must NOT carry the SHA-aware form the canonical helpers
  // use - the mirror of the same pin.
  assert.doesNotMatch(
    inline,
    /\[0-9a-f\]\{40\}/,
    'the inline heredoc now carries a 40-hex SHA arm: the copy was half-fixed in place instead of replaced; land the issue #1513 replacement and flip this suite in the same PR',
  );
});

test('the canonical regex keeps both ref forms the inline copy lacks', () => {
  // The mirror direction: a lib regression that narrows
  // registry_download_url_path back to the legacy form (making the
  // canonical check as blind as the inline copy) fails here. The 40-hex
  // arm is issue #870's fix; the alternation shape is what makes one
  // regex cover both live ref forms.
  assert.match(
    checksSchema,
    /raw\\\.githubusercontent\\\.com\/\[\^\/\]\+\/\[\^\/\]\+\/\(\?\:main\|\[0-9a-f\]\{40\}\)\//,
    'checks_schema.py\'s registry_download_url_path lost its 40-hex SHA arm (issue #870): the canonical downloadUrl existence check would silently skip every SHA-pinned entry, the exact defect the inline copy already carries',
  );
  // The summary script shares the helper rather than re-deriving the
  // regex (issue #789's pushable half): if it regains a private regex,
  // the third-copy class re-opens on a different site.
  assert.match(
    summaryScript,
    /from validate_marketplace_lib\.checks_schema import/,
    'scripts/validate_json_summary.py no longer imports the canonical helpers: a private re-derivation re-opens the #789 third-copy class on the summary site',
  );
});

test('the recorded divergence: the inline copy checks position only as a dict', () => {
  if (steps.absent.length > 0) return;
  // The #990-class gap: the copy accepts {"nope": 1} (no x/y/w/h keys,
  // no grid bounds) while static mode errors on it.
  assert.match(
    inline,
    /isinstance\(card\.get\("position"\), dict\)/,
    'the inline heredoc no longer checks position with the bare isinstance-dict form: if the copy was fixed in place, replace the steps instead (issue #1513) and flip this suite in the same PR',
  );
  assert.doesNotMatch(
    inline,
    /for key in \("x", "y", "w", "h"\)/,
    'the inline heredoc now checks position x/y/w/h keys: fixed in place instead of replaced; land the issue #1513 replacement and flip this suite in the same PR',
  );
  // The canonical check keeps them (issue #876 / #990's grid guard).
  assert.match(
    checksSchema,
    /for key in \("x", "y", "w", "h"\):/,
    'checks_schema.py lost the position x/y/w/h key loop (issue #876/#990): the canonical dashboard schema check would accept keyless positions, the exact defect the inline copy carries',
  );
});

test('the recorded divergence: the inline copy carries no id path-safety or repo-escape guard', () => {
  if (steps.absent.length > 0) return;
  // Issues #979/#980's guards exist only in the lib and summary script.
  assert.doesNotMatch(
    inline,
    /is_safe_registry_id|safe_repo_relative_path/,
    'the inline heredoc now calls the id path-safety or repo-escape guards: fixed in place instead of replaced; land the issue #1513 replacement and flip this suite in the same PR',
  );
  for (const guard of ['is_safe_registry_id', 'safe_repo_relative_path']) {
    assert.ok(
      checksSchema.includes(guard),
      `checks_schema.py lost the ${guard} guard: the canonical registry check would regress to the inline copy's unguarded form`,
    );
    assert.ok(
      summaryScript.includes(guard),
      `scripts/validate_json_summary.py no longer uses ${guard}: the summary step is the required check's only arm carrying this guard; losing it re-opens the traversal class on the job`,
    );
  }
});

// ── 3. The flip: the replacement state is held to its own shape ────────────

test('the replacement state (when the inline steps are gone) is asserted, not assumed', () => {
  // The flip arm: when a workflows-capable lane or a maintainer lands the
  // issue #1513 replacement (delete the three inline steps; the summary
  // step already exists), this arm demands the summary step stays wired
  // with if: always() and invokes the lib-backed script - so the
  // replacement cannot leave the job weaker than the inline steps were.
  if (steps.absent.length === 0) return; // still present: arms 1-2 cover it
  assert.ok(
    steps.absent.length === 3,
    `the inline steps were partially removed (${steps.present.map((n) => `"${n}"`).join(', ')} remain): remove all three in the same edit - a partial removal leaves the weakest copy as the required check's only arm (issue #1513)`,
  );
  assert.match(
    workflow,
    /name: Validate JSON observability summary/,
    'the summary step is gone while the inline steps were removed: the job must keep its lib-backed arm (issue #1513 replacement keeps the summary step and deletes only the inline steps)',
  );
  const summaryStep = workflow.slice(
    workflow.indexOf('name: Validate JSON observability summary'),
  );
  assert.match(
    summaryStep,
    /if: always\(\)/,
    'the summary step lost its if: always(): without it a red inline-era step would skip the job\'s only lib-backed arm',
  );
  assert.match(
    summaryStep,
    /python3 scripts\/validate_json_summary\.py/,
    'the summary step no longer invokes scripts/validate_json_summary.py: the job\'s only remaining check must stay the lib-backed script',
  );
  // And the runbook must have flipped with the tree: the "do not
  // re-attempt this fix" sentence described #621's already-landed
  // summary step, and the three-step enumeration in its Scope Note must
  // not outlive the steps.
  assert.ok(
    !/Validate dashboard format/.test(runbook),
    'the runbook still enumerates the removed inline steps: flip the doc in the same PR as the replacement (the lint-summary-drift doc-truth shape)',
  );
});

// ── 4. The README row keeps pointing at the runbook ─────────────────────────

test('the README runbooks row keeps the validate-json entry', () => {
  assert.match(
    readme,
    /validate-json-ci-summary-gap\.md/,
    'README.md lost its Operational Runbooks row for the validate-json summary runbook: the row is the entry point a responder greps for',
  );
});
