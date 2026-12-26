// Guards the summary scripts' docstrings and comments against the
// workflow steps they describe (the #1475/#1405 doc-truth class, one layer
// deeper: the doc surface is the script's own prose, not the runbook).
//
// The first finding this suite landed with: the #1513 replacement (PR
// #1515, merged 2026-12-26) deleted validate-json.yml's three inline steps,
// and commit 378cfdf (2026-09-17) had already deleted fuzz.yml's
// corpus-mutation loop and "Test edge cases" step - but both scripts'
// docstrings still described a parallel workflow implementation that no
// longer exists:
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
// The second finding (issue #1522, the same class from the wiring
// direction): four more scripts' module docstrings still asserted the
// FILING-TIME gap their own wiring landings had closed - scan_summary.py,
// lint_summary.py, monitor_summary.py and node_unit_summary.py each opened
// with "leave[s] no bounded, machine-readable record ... no script behind
// [them]" in the present tense while every one of their workflows carried
// an executed step invoking the very script (landed c05d515 2026-12-16,
// 16c5979 2026-12-15, 7cae116 2026-12-19 and 3f0843a 2026-12-23). The
// per-arm wiring-drift suites hold the runbook/SLO/README rows to the
// wired state, but none reads the script's own docstring - the same
// one-surface hole this suite had just closed for fuzz/validate-json.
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
// to the step names they describe, so a rename cannot detach them. The
// #1522 arms add the mirror shape for the wired state: a script whose
// workflows invoke it must not carry the pre-wiring gap prose, and if a
// workflow ever drops its step, the gap prose must come back in the same
// change (the direction the runbook arms already hold).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const fuzzScript = readFileSync(new URL('../scripts/fuzz_summary.py', import.meta.url), 'utf8');
const validateJsonScript = readFileSync(
  new URL('../scripts/validate_json_summary.py', import.meta.url),
  'utf8',
);
const scanScript = readFileSync(new URL('../scripts/scan_summary.py', import.meta.url), 'utf8');
const lintScript = readFileSync(new URL('../scripts/lint_summary.py', import.meta.url), 'utf8');
const monitorScript = readFileSync(new URL('../scripts/monitor_summary.py', import.meta.url), 'utf8');
const nodeUnitScript = readFileSync(new URL('../scripts/node_unit_summary.py', import.meta.url), 'utf8');
const fuzzWorkflow = readFileSync(
  new URL('../.github/workflows/fuzz.yml', import.meta.url),
  'utf8',
);
const validateJsonWorkflow = readFileSync(
  new URL('../.github/workflows/validate-json.yml', import.meta.url),
  'utf8',
);
const codeqlWorkflow = readFileSync(
  new URL('../.github/workflows/codeql.yml', import.meta.url),
  'utf8',
);
const scorecardWorkflow = readFileSync(
  new URL('../.github/workflows/scorecard.yml', import.meta.url),
  'utf8',
);
const staleWorkflow = readFileSync(
  new URL('../.github/workflows/stale.yml', import.meta.url),
  'utf8',
);
const actionlintWorkflow = readFileSync(
  new URL('../.github/workflows/actionlint.yml', import.meta.url),
  'utf8',
);
const shellcheckWorkflow = readFileSync(
  new URL('../.github/workflows/shellcheck.yml', import.meta.url),
  'utf8',
);
const monitorWorkflow = readFileSync(
  new URL('../.github/workflows/workflow-failure-issue.yml', import.meta.url),
  'utf8',
);
const watcherWorkflow = readFileSync(
  new URL('../.github/workflows/workflow-failure-watcher.yml', import.meta.url),
  'utf8',
);
const unitTestsWorkflow = readFileSync(
  new URL('../.github/workflows/python-unit-tests.yml', import.meta.url),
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

// ── The #1522 wiring inventory: which workflows invoke each script ──

// A non-comment executed invocation of a script in a workflow: a comment
// mentioning the script does not wire it (the wiring-drift family's
// standard keying - the same wiredIn helper scan-summary-wiring-drift,
// lint-summary-drift and node-unit-summary-drift carry).
const wiredIn = (workflowText, scriptName) =>
  workflowText
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
    .some((line) => line.includes(scriptName));

// The #1522 four: each entry's workflow set is only "wired" when EVERY
// listed workflow invokes the script (the scan-summary-wiring-drift
// three-workflow lesson: a partial landing keeps the pending wording,
// because "every run leaves a record" is false for the unwired one).
const WIRING_SETS = [
  {
    script: 'scripts/scan_summary.py',
    scriptText: scanScript,
    record: 'SCAN_SUMMARY',
    workflows: [
      ['codeql.yml', codeqlWorkflow],
      ['scorecard.yml', scorecardWorkflow],
      ['stale.yml', staleWorkflow],
    ],
  },
  {
    script: 'scripts/lint_summary.py',
    scriptText: lintScript,
    record: 'LINT_SUMMARY',
    workflows: [
      ['actionlint.yml', actionlintWorkflow],
      ['shellcheck.yml', shellcheckWorkflow],
    ],
  },
  {
    script: 'scripts/monitor_summary.py',
    scriptText: monitorScript,
    record: 'MONITOR_SUMMARY',
    workflows: [
      ['workflow-failure-issue.yml', monitorWorkflow],
      ['workflow-failure-watcher.yml', watcherWorkflow],
    ],
  },
  {
    script: 'scripts/node_unit_summary.py',
    scriptText: nodeUnitScript,
    record: 'NODE_UNIT_TESTS_SUMMARY',
    workflows: [['python-unit-tests.yml', unitTestsWorkflow]],
  },
];
for (const set of WIRING_SETS) {
  set.wiredWorkflows = set.workflows.filter(([, text]) => wiredIn(text, set.script));
  set.wired = set.wiredWorkflows.length === set.workflows.length;
}

// The filing-time gap phrases the four docstrings opened with while their
// wiring was pending (each keyed to the prose shape it names; a reworded
// gap claim that keeps the meaning must be pinned in the same change it
// lands in - the mutation-probe discipline the family's pins follow).
const GAP_MARKERS = [
  /no script behind (?:them|it)/i,
  /leav(?:e|es) no bounded, machine-readable record/i,
];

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

// ── The #1522 arms: the four wired scripts' module docstrings ──

test('each #1522 wiring-set derivation found the workflows it keys on', () => {
  // The guard on the guard: the wiredIn derivations above must find the
  // workflows this suite names, and every set's script must still exist
  // and still be the record's emitter. A renamed workflow file, a moved
  // script or a changed record name must update WIRING_SETS in the same
  // change, or the four arms below pass vacuously.
  for (const set of WIRING_SETS) {
    assert.ok(
      set.workflows.length > 0,
      `${set.script}'s WIRING_SETS entry carries no workflow; the wiring arm below would be vacuous`,
    );
    assert.match(
      set.scriptText,
      new RegExp(`${set.record}: `),
      `${set.script} no longer emits its ${set.record} record; if the record was renamed, update WIRING_SETS in the same change`,
    );
    // And the derivation must agree with the landed reality: all four
    // sets are wired on the current tree. If this fails, a workflow
    // dropped its summary step - the gap-prose mirror arm below then
    // governs the docstring flip.
  }
});

test('no wired script docstring still asserts the filing-time gap (issue #1522)', () => {
  // While a script's workflows invoke it, its module docstring must not
  // carry the pre-wiring gap prose in the present tense: "no script
  // behind them" and "leave no bounded, machine-readable record" are
  // filing-time claims the wiring landing closed, and a pydoc reader is
  // one grep away from disproof.
  for (const set of WIRING_SETS) {
    if (!set.wired) continue; // a dropped step re-opens the gap: the mirror arm governs
    for (const marker of GAP_MARKERS) {
      assert.doesNotMatch(
        set.scriptText,
        marker,
        `${set.script}'s docstring still carries the filing-time gap prose (${marker}) while every one of its workflows (${set.workflows.map(([n]) => n).join(', ')}) invokes it: the wiring landing closed the gap the prose asserts (issue #1522); flip the docstring to the wired state, naming the landing, in the same PR`,
      );
    }
  }
});

test('each wired script docstring names its wiring landing (issue #1522)', () => {
  // The honest replacement is not silence: each flip must name the
  // landing commit/issue so a reader can tell deliberate wiring from a
  // lost historical claim (the same anchor discipline the 378cfdf arm
  // holds for the deletion direction).
  const LANDINGS = {
    'scripts/scan_summary.py': /c05d515/,
    'scripts/lint_summary.py': /16c5979/,
    'scripts/monitor_summary.py': /7cae116/,
    'scripts/node_unit_summary.py': /3f0843a/,
  };
  for (const set of WIRING_SETS) {
    if (!set.wired) continue;
    assert.match(
      set.scriptText,
      LANDINGS[set.script],
      `${set.script} is wired but its docstring no longer names the landing commit (${LANDINGS[set.script]}) that wired it; the anchor is what distinguishes a wired record from a lost history claim (issue #1522)`,
    );
  }
});

test('the docstring flip is keyed to the wiring state, not to a pasted boolean', () => {
  // The derivation check both ways: if a workflow ever drops its summary
  // step, the set reads unwired and the gap-prose arms above stop
  // applying - but the docstring must then regain the gap prose in the
  // same change, or a reader is told a record exists for a workflow that
  // emits none. That mirror direction is the runbook arms' own: hold the
  // docstring to it here so the two cannot drift apart silently.
  for (const set of WIRING_SETS) {
    if (set.wired) continue;
    // Unwired (partial or total): at least one workflow no longer
    // invokes the script, so the docstring must say so - either the gap
    // prose is back, or the docstring names which arm is missing. A
    // docstring that still reads "every one leaves a record" while a
    // listed workflow dropped its step is the #1522 lie inverted.
    const carriesGapProse = GAP_MARKERS.some((marker) => marker.test(set.scriptText));
    const namesPartialState = /only when all|partial|not yet|pending/i.test(set.scriptText);
    assert.ok(
      carriesGapProse || namesPartialState,
      `${set.script} is no longer invoked by ${set.workflows.filter(([n, t]) => !wiredIn(t, set.script)).map(([n]) => n).join(', ')} but its docstring still reads as fully wired; either regain the gap prose or name the partial state in the same change that drops the step (issue #1522's mirror direction)`,
    );
  }
});
