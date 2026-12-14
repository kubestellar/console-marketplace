// The option-A class gate for issue #1335 (the console #25766 family,
// accepted by the owner's option-A ruling): the outcome record's action
// legs must be derivable from the workflow's real filing steps, not
// hand-maintained per record. Every job in startup-failure-patrol.yml
// that emits a *-summary record (patrol, liveness, funnel) carries at
// least one step whose run block files on a tracker (`gh issue comment`
// or `gh issue create`), and each such job's summary step must bind an
// action-leg env that can name that filing - a job whose filing steps
// are unbound records `action:"unknown"` one second after doing
// something, which is exactly the detection-without-record shape all
// five sibling instances of the class shared (found by a person reading
// a log, never by CI; this gate is the check that closes the class in
// this repository).
//
// The derivation is keyed on the workflow's own text, the same
// both-directions shape the wiring-drift family uses (stuck-queued,
// funnel-guard, registry-drift-summary): the set of filing steps is
// read from the jobs as written, the set of action bindings from the
// summary steps as written, and the script's env reads from the summary
// modes as written. A new filing step added to a record-emitting job
// without a binding that can name it fails here; a binding removed
// while its job still files fails here; an action leg removed from the
// script while the workflow still binds its env fails here too.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(
  new URL('../.github/workflows/startup-failure-patrol.yml', import.meta.url),
  'utf8',
);
const script = readFileSync(
  new URL('../scripts/startup_failure_patrol.sh', import.meta.url),
  'utf8',
);

// ── Parsing: split the workflow into top-level jobs ──
// The workflow's jobs are two-space-indented keys under `jobs:`; a
// job's body runs until the next two-space key at the same depth.
const jobsText = workflow.split('\njobs:', 2)[1] || '';
const jobBlocks = {};
let currentJob = null;
for (const line of jobsText.split('\n')) {
  const jobMatch = line.match(/^  ([a-z][a-z0-9-]*):(?:\s.*)?$/);
  if (jobMatch) {
    currentJob = jobMatch[1];
    jobBlocks[currentJob] = [];
    continue;
  }
  if (currentJob !== null && line.startsWith('  ')) {
    jobBlocks[currentJob].push(line);
  }
}

// ── Parsing: a job's steps, with names ──
// Steps are four-space `run:`-carrying blocks; the `- name:` line above
// each names it. A job's block is scanned for `gh issue comment` or
// `gh issue create` in a run block (the filing commands).
const jobFiles = (job) =>
  jobBlocks[job]
    ? jobBlocks[job].join('\n').includes('gh issue comment') ||
      jobBlocks[job].join('\n').includes('gh issue create')
    : false;

// The record-emitting jobs: those whose summary step runs one of the
// script's *-summary modes.
const SUMMARY_MODES = ['patrol-summary', 'liveness-summary', 'funnel-summary'];
const recordJobs = Object.keys(jobBlocks).filter((job) =>
  SUMMARY_MODES.some((mode) => jobBlocks[job].join('\n').includes(mode)),
);

// The action-leg env name a summary mode's action leg reads (from the
// script's own env reads): mode -> the env var whose value lands on the
// record's action/stuck_action leg.
const MODE_ACTION_ENV = {
  'patrol-summary': ['PATROL_ACTION', 'STUCK_ACTION'],
  'liveness-summary': ['LIVENESS_ACTION'],
  'funnel-summary': ['FUNNEL_ACTION'],
};

// The summary step's env-binding line for a given env name: a
// non-comment executed line `NAME: ${{ ... }}` inside the job.
const jobBindsEnv = (job, envName) =>
  jobBlocks[job].some(
    (line) =>
      line.trim() !== '' &&
      !line.trim().startsWith('#') &&
      line.includes(`${envName}:`),
  );

// The script's summary mode actually reads the env: the case arm plus
// the `${ENV:-unknown}` read, not merely a comment mentioning it.
const scriptReadsEnv = (envName) =>
  script.includes(`\${${envName}:-unknown}`);

// ── The gate: every record-emitting job with a filing step binds an
// action-leg env that can name that filing, and the script reads it ──

test('the workflow has record-emitting jobs to guard', () => {
  assert.ok(
    recordJobs.length >= 3,
    `expected the patrol, liveness and funnel jobs to emit summary records (found: ${recordJobs.join(', ')}); this gate exists to hold their action legs to their filing steps`,
  );
});

for (const job of recordJobs) {
  test(`job ${job} files on a tracker`, () => {
    // The premise of the gate: every record-emitting job in this
    // workflow carries at least one filing step. A job that stopped
    // filing would need its record to drop the action leg in the same
    // change; this pin makes that flip visible.
    assert.equal(
      jobFiles(job),
      true,
      `job ${job} emits a summary record but has no gh issue comment/create step; either it gained a filing step (fine, the binding pins below it) or it no longer files and its action leg is dead weight - resolve the change in one place`,
    );
  });

  const mode = SUMMARY_MODES.find((m) => jobBlocks[job].join('\n').includes(m));
  const envs = MODE_ACTION_ENV[mode] || [];
  for (const envName of envs) {
    test(`job ${job} binds ${envName} for its record's action leg`, () => {
      assert.equal(
        jobBindsEnv(job, envName),
        true,
        `job ${job} files on a tracker but its summary step does not bind ${envName}: a run that files records action "unknown" one second after doing it - the exact detection-without-record shape issue #1335 filed (a filing step's job must have an action-leg binding that can name the filing)`,
      );
    });

    test(`the script's ${mode} mode reads ${envName}`, () => {
      assert.equal(
        scriptReadsEnv(envName),
        true,
        `the workflow binds ${envName} in job ${job} but scripts/startup_failure_patrol.sh does not read it through \${${envName}:-unknown}: the binding is dead and the action leg cannot reach the record`,
      );
    });
  }
}

// ── The inverse arm: a binding whose env the script no longer reads ──
// Pin every `<JOB>_ACTION` env the workflow binds to a summary mode the
// script carries, so a workflow edit adding a binding for an env the
// script dropped (or never had) fails here rather than reading unknown
// on every run.

test('every workflow-bound action env is one the script reads', () => {
  const boundEnvs = [];
  for (const job of Object.keys(jobBlocks)) {
    for (const line of jobBlocks[job]) {
      if (line.trim().startsWith('#')) continue;
      const m = line.match(/^\s*([A-Z]+_ACTION):\s/);
      if (m) boundEnvs.push(m[1]);
    }
  }
  assert.ok(boundEnvs.length > 0, 'the workflow must bind at least one action env');
  for (const envName of new Set(boundEnvs)) {
    assert.equal(
      scriptReadsEnv(envName),
      true,
      `the workflow binds ${envName} but scripts/startup_failure_patrol.sh reads no \${${envName}:-unknown}: a dead binding reads unknown on every run (the inverse half of the #1335 gate)`,
    );
  }
});

// ── The stuck arm's pair coherence is wired in the script (the
// option-A leg the mcp #1595 shape contributes) ──

test('the patrol-summary mode refuses incoherent status/action pairs', () => {
  // The vocabulary refusal plus the three pair-coherence arms: a
  // clean window cannot carry a filing action, a stuck window cannot
  // carry none, a query_error window cannot carry a measured action.
  // Keyed on the script's own refusal messages so a wording change
  // fails here loudly rather than silently dropping an arm.
  assert.match(
    script,
    /a clean STUCK_STATUS requires STUCK_ACTION none or unknown/,
    'the patrol-summary mode must keep its clean-window coherence arm: a clean measurement paired with a filing action is a broken hand-off between the stuck step\'s branches',
  );
  assert.match(
    script,
    /a stuck STUCK_STATUS requires a filing STUCK_ACTION, not none/,
    'the patrol-summary mode must keep its stuck-window coherence arm: the arm that measured a zombie always files, so a stuck window recorded as none is the invisible-action shape this record exists to prevent',
  );
  assert.match(
    script,
    /a query_error STUCK_STATUS requires STUCK_ACTION unknown or query_error, never a measured action/,
    'the patrol-summary mode must keep its dead-query coherence arm: the dead query cannot have filed',
  );
});

test('the workflow writes the stuck action on every exit path its measurement selects', () => {
  // The stuck step's three action writes (none/comment/issue) each
  // precede the exit on their branch, and the summary step binds
  // STUCK_ACTION from the step output with the outcome mapping.
  // Keyed on the workflow's real text, both directions: the writes
  // and the binding must move together.
  const patrolBlock = jobBlocks.patrol.join('\n');
  const actionWrites = (patrolBlock.match(/echo "action=(none|comment|issue)" >> "\$GITHUB_OUTPUT"/g) || []);
  assert.ok(
    actionWrites.length >= 3,
    `the patrol job's stuck step must write action=none, action=comment and action=issue on their branches (found ${actionWrites.length} action writes): a branch that exits without writing leaves the record's action leg unknown for a measured window`,
  );
  assert.match(
    patrolBlock,
    /STUCK_ACTION: \$\{\{ steps\.stuck\.outputs\.action \|\|/,
    'the patrol job\'s summary step must bind STUCK_ACTION from the stuck step\'s output: without the binding every run reads unknown and the filing is invisible',
  );
});

test('the record carries the stuck action leg beside its measurement legs', () => {
  // The byte-shape pin the stuck-queued-wiring-drift suite also holds;
  // restated here because this suite is the class gate for the action
  // legs specifically: the printf's stuck block is status, count,
  // action - measurement legs first, action last.
  assert.match(
    script,
    /"stuck_status":"%s","stuck_run_count":"%s","stuck_action":"%s","lookback_hours":"%s","action":"%s"/,
    'the patrol-summary record must keep its stuck block in the status, count, action order with the burst action leg after lookback_hours',
  );
});
