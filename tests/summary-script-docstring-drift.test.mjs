// Guards the two summary scripts' docstrings and comments against the
// workflow steps they describe (the #1475/#1405 doc-truth class, one layer
// deeper: the doc surface is the script's own prose, not the runbook).
//
// The finding this suite lands with: the #1513 replacement (PR #1515,
// merged 2026-12-26) deleted validate-json.yml's three inline steps, and
// commit 378cfdf (2026-09-17) had already deleted fuzz.yml's corpus-mutation
// loop and "Test edge cases" step - but both scripts' docstrings still
// described a parallel workflow implementation that no longer exists:
//
//   - scripts/validate_json_summary.py said it "runs the same three checks
//     the workflow already runs" while the summary step is the job's ONLY
//     check step (the #1515 replacement made the script the check, not a
//     mirror of one);
//   - scripts/fuzz_summary.py said it "re-implements the corpus-mutation
//     testing and edge-case testing fuzz.yml already runs", that its
//     EDGE_CASES list is "identical to the ones fuzz.yml's 'Test edge
//     cases' step already exercises", and that its EXPECTED_JSON_ERRORS
//     family is what "fuzz.yml's mutation loop already" treats as expected
//     - all three describing steps 378cfdf deleted;
//   - scripts/fuzz_summary.py's --fuzzer-status help still said "the
//     workflow would supply it once wired", a pre-wiring instruction the
//     scan-summary runbook had to be corrected of in issue #1405 ("while
//     wired, the runbook teaches no pre-wiring phrasing") - the same lie
//     in a --help string, one surface no suite read.
//
// No suite held any of this: the per-arm drift suites
// (fuzz-validate-json-wiring-drift, validate-json-inline-third-copy-drift)
// pin the WORKFLOW side (step presence, if: always(), script invocation)
// and the runbook/SLO/README rows, but neither reads the scripts' own
// docstrings, and the pytest suites (test_fuzz_summary.py,
// test_validate_json_summary.py) exercise behavior against fixtures, never
// prose. A reader of the module docstring (the first thing `pydoc` and
// every IDE shows) met a workflow architecture the tree replaced.
//
// The derivation: each script's prose claims are held to the workflow
// files' actual step inventory, derived at run time in both directions -
// while the described steps are ABSENT from the workflow, the present-tense
// "already runs/exercises" claims about them must be absent from the
// script; if a step the prose names ever comes back, the historical
// framing must not silently claim it never existed. The phrases are keyed
// to the step names they describe, so a rename cannot detach them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const fuzzScript = readFileSync(new URL('../scripts/fuzz_summary.py', import.meta.url), 'utf8');
const validateJsonScript = readFileSync(
  new URL('../scripts/validate_json_summary.py', import.meta.url),
  'utf8',
);
const fuzzWorkflow = readFileSync(
  new URL('../.github/workflows/fuzz.yml', import.meta.url),
  'utf8',
);
const validateJsonWorkflow = readFileSync(
  new URL('../.github/workflows/validate-json.yml', import.meta.url),
  'utf8',
);

// ── The step inventory, derived from the workflow files ──

// A step exists when its `- name:` line is present at the job's step
// indent (the same two-space list-dash shape the wiring-drift suite's
// stepBlock keys on; a deeper indent belongs to another key).
function stepExists(workflowText, stepName) {
  return workflowText
    .split('\n')
    .some((line) => line.trim() === `- name: ${stepName}`);
}

const validateJsonInlineSteps = [
  'Validate registry.json',
  'Validate dashboard files',
  'Validate dashboard format',
];
const validateJsonInlinePresent = validateJsonInlineSteps.filter((n) =>
  stepExists(validateJsonWorkflow, n),
);
// The replacement state (#1513): all three gone in one edit, the summary
// step kept - the same shape the inline-third-copy suite's flip arm holds.
const validateJsonReplaced = validateJsonInlinePresent.length === 0;

const fuzzEdgeCaseStepPresent = stepExists(fuzzWorkflow, 'Test edge cases');
// The corpus-mutation loop lived inside the pre-378cfdf "Run fuzzing
// tests" step body (the "Testing with real JSON files" for-loop); the
// current step's body carries only the atheris invocation.
const fuzzMutationLoopPresent = /Testing with real JSON files/.test(fuzzWorkflow);

// ── validate_json_summary.py: the only-arm framing ──

test("the validate-json script's docstring does not claim the workflow runs the checks in parallel steps", () => {
  // While the three inline steps are gone (derived), the script IS the
  // job's check; "the same three checks the workflow already runs" taught
  // a reader to expect parallel steps the tree no longer carries.
  if (!validateJsonReplaced) return; // steps exist: the historical framing was honest then
  assert.doesNotMatch(
    validateJsonScript,
    /the same three checks the workflow already runs/,
    "scripts/validate_json_summary.py still says it runs 'the same three checks the workflow already runs' but the #1513 replacement (PR #1515) deleted those steps: the summary step is the job's only check, not a mirror of parallel ones; rewrite the docstring to the only-arm framing and keep this pin in the same PR",
  );
  // The honest replacement: the docstring must name the replacement so a
  // reader learns why there are no parallel steps (the doc-truth
  // direction: silence about the deletion is the same drift one edit
  // later).
  assert.match(
    validateJsonScript,
    /#1513/,
    "the three inline steps are gone (derived) but validate_json_summary.py's docstring never names the #1513 replacement that deleted them; a reader meeting 'the job's only check arm' with no history cannot tell deliberate replacement from lost steps",
  );
});

test("the validate-json script's Wired-in block names its step as the job's only arm while the replacement holds", () => {
  if (!validateJsonReplaced) return;
  // The Wired-in paragraph must state the only-step state it documents
  // (the phrase the correction landed with; a rewording must keep an
  // equivalent statement, and dropping it while the state holds is the
  // #1405 half-updated class).
  assert.match(
    validateJsonScript,
    /is the job's only (?:step|check arm)/,
    "the three inline steps are gone (derived) but validate_json_summary.py's Wired-in paragraph no longer states that its step is the job's only step/check arm; keep the only-arm statement in the same PR that rewords it",
  );
});

// ── fuzz_summary.py: the deleted-steps framing ──

test("the fuzz script's prose does not claim steps the workflow no longer carries", () => {
  // While the corpus-mutation loop and the edge-case step are gone
  // (derived), the script's prose must not describe them in the present
  // tense as things fuzz.yml "already runs"/"already exercises".
  if (fuzzMutationLoopPresent || fuzzEdgeCaseStepPresent) return;
  assert.doesNotMatch(
    fuzzScript,
    /fuzz\.yml['"] already runs/,
    "scripts/fuzz_summary.py still says it re-implements testing 'fuzz.yml already runs' but commit 378cfdf deleted the corpus-mutation loop from the Run fuzzing tests step: this script is where that testing lives, not a mirror of a workflow step; rewrite the docstring in the same PR",
  );
  assert.doesNotMatch(
    fuzzScript,
    /already exercises/,
    "scripts/fuzz_summary.py still says its edge-case list is 'identical to the ones fuzz.yml's Test edge cases step already exercises' but 378cfdf deleted that step; the list is the only copy now, not a twin",
  );
  assert.doesNotMatch(
    fuzzScript,
    /mutation loop\) already/,
    "scripts/fuzz_summary.py still describes EXPECTED_JSON_ERRORS as what 'fuzz.yml's mutation loop already' treats as expected, but that loop is gone from the workflow; this module's own mutation testing is the reference now",
  );
});

test("the fuzz script's corpus comment does not cite a pasted workflow glob the workflow no longer carries", () => {
  // The CORPUS_GLOBS comment claimed to 'match the corpus glob already
  // used by fuzz.yml' while the workflow's only corpus is this script's
  // (the mutation loop that carried the pasted glob is gone).
  if (fuzzMutationLoopPresent) return;
  assert.doesNotMatch(
    fuzzScript,
    /matching the corpus glob already used by fuzz\.yml/,
    "scripts/fuzz_summary.py's CORPUS_GLOBS comment still claims to match 'the corpus glob already used by fuzz.yml', but the workflow no longer carries a corpus glob (the pre-378cfdf mutation loop did); this list is the repo's only corpus",
  );
});

// ── The pre-wiring phrasing (#1405 class, in a --help string) ──

test("the fuzz script's --fuzzer-status help teaches no pre-wiring phrasing", () => {
  // The wiring has been live since 378cfdf: the run-fuzzing step supplies
  // the status through its output. 'would supply it once wired' was a
  // pre-wiring instruction surviving in argparse help text - the same
  // half-updated class issue #1405 corrected in the scan runbook, one
  // surface further in. Pinned absent unconditionally: the step output is
  // the wired contract, and if the wiring ever unwires, the
  // fuzz-validate-json-wiring-drift suite flips the SLO/README/runbook
  // surfaces, and this help must flip with them rather than silently
  // keeping a false either-tense claim.
  assert.doesNotMatch(
    fuzzScript,
    /once wired/,
    "scripts/fuzz_summary.py's --fuzzer-status help still says 'the workflow would supply it once wired' (a pre-wiring instruction; the run-fuzzing step has supplied the status output since 378cfdf) - the #1405 'no pre-wiring phrasing while wired' rule, applied to the --help surface; rewrite it to the wired tense",
  );
  // And the wired-tense replacement must stay: the help must name where
  // the value actually comes from (the run-fuzzing step's status output).
  assert.match(
    fuzzScript,
    /run-fuzzing step supplies/,
    "the --fuzzer-status help no longer names the run-fuzzing step as the value's source; the wired contract (step output feeds --fuzzer-status) must stay stated where a --help reader looks",
  );
});

// ── The docstring must keep naming the deletion (doc-truth direction) ──

test("the fuzz script's docstring names the 378cfdf deletion it corrects", () => {
  if (fuzzMutationLoopPresent && fuzzEdgeCaseStepPresent) return;
  // The honest framing lands with a history anchor: a reader of the
  // module docstring learns not just what the script does but why the
  // workflow has no such steps. Dropping the anchor while the steps stay
  // deleted re-opens the ambiguity the correction closed.
  assert.match(
    fuzzScript,
    /378cfdf/,
    "the pre-378cfdf steps are gone (derived) but fuzz_summary.py's docstring no longer names 378cfdf as the commit that deleted them; the deletion anchor is what distinguishes deliberate replacement from lost steps",
  );
});

// ── The derivation guard (a vacuous derivation is a green lie) ──

test('the step-name derivation found the steps it keys on', () => {
  // If a workflow refactor renamed every step this derivation keys on,
  // the arms above would pass vacuously while the prose still makes
  // claims. The current tree's step names must be found; a rename must
  // update stepExists keys in this suite in the same change.
  const summaryStepFound = stepExists(
    validateJsonWorkflow,
    'Validate JSON observability summary',
  );
  const fuzzSummaryStepFound = stepExists(
    fuzzWorkflow,
    'Fuzzing observability summary',
  );
  assert.ok(
    summaryStepFound,
    "the derivation cannot find the 'Validate JSON observability summary' step in validate-json.yml; if it was renamed, update stepExists's key in this suite in the same change",
  );
  assert.ok(
    fuzzSummaryStepFound,
    "the derivation cannot find the 'Fuzzing observability summary' step in fuzz.yml; if it was renamed, update stepExists's key in this suite in the same change",
  );
  // The two scripts themselves must still exist and still be the recorded
  // emitters (the wiring-drift suite holds the invocation side).
  assert.match(fuzzScript, /FUZZ_SUMMARY: /);
  assert.match(validateJsonScript, /VALIDATE_JSON_SUMMARY: /);
});

// ── Wiring-derived docstring drift arms (#1522) ──

const GAP_MARKERS = /no script behind|leaves? no bounded|not yet wired/i;

const WIRED_SUMMARY_ARMS = [
  {
    scriptPath: 'scripts/scan_summary.py',
    workflows: [
      '.github/workflows/codeql.yml',
      '.github/workflows/scorecard.yml',
      '.github/workflows/stale.yml',
    ],
    anchor: /c05d515/,
    summaryPrefix: /SCAN_SUMMARY: /,
  },
  {
    scriptPath: 'scripts/lint_summary.py',
    workflows: [
      '.github/workflows/actionlint.yml',
      '.github/workflows/shellcheck.yml',
    ],
    anchor: /16c5979/,
    summaryPrefix: /LINT_SUMMARY: /,
  },
  {
    scriptPath: 'scripts/monitor_summary.py',
    workflows: [
      '.github/workflows/workflow-failure-issue.yml',
      '.github/workflows/workflow-failure-watcher.yml',
    ],
    anchor: /7cae116/,
    summaryPrefix: /MONITOR_SUMMARY: /,
  },
  {
    scriptPath: 'scripts/node_unit_summary.py',
    workflows: ['.github/workflows/python-unit-tests.yml'],
    anchor: /3f0843a/,
    summaryPrefix: /NODE_UNIT_TESTS_SUMMARY: /,
  },
];

function extractModuleDocstring(source) {
  const match = source.match(/^(?:#![^\n]*\n)?"""([\s\S]*?)"""/);
  return match ? match[1] : '';
}

function wiredIn(workflowText, scriptPath) {
  return workflowText
    .split('\n')
    .some((line) => !line.trimStart().startsWith('#') && line.includes(`python3 ${scriptPath}`));
}

for (const arm of WIRED_SUMMARY_ARMS) {
  test(`${arm.scriptPath} docstring matches its live workflow wiring (#1522)`, () => {
    const scriptText = readFileSync(new URL(`../${arm.scriptPath}`, import.meta.url), 'utf8');
    const docstring = extractModuleDocstring(scriptText);
    assert.ok(docstring.length > 0, `expected a module docstring in ${arm.scriptPath}`);
    assert.match(scriptText, arm.summaryPrefix);

    const wiredCount = arm.workflows.filter((wf) =>
      wiredIn(readFileSync(new URL(`../${wf}`, import.meta.url), 'utf8'), arm.scriptPath),
    ).length;

    assert.equal(
      wiredCount,
      arm.workflows.length,
      `expected every workflow in ${arm.workflows.join(', ')} to invoke ${arm.scriptPath}`,
    );
    assert.doesNotMatch(
      docstring,
      GAP_MARKERS,
      `${arm.scriptPath} docstring still carries pre-wiring gap prose while all workflows invoke it`,
    );
    assert.match(
      docstring,
      arm.anchor,
      `${arm.scriptPath} docstring should cite its wiring landing commit (${arm.anchor})`,
    );
  });
}
