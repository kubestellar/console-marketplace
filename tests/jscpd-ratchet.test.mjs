// scripts/jscpd-ratchet.mjs (added by #1031, wired into the quality gate by
// #1041) had zero test coverage: the Python wrapper that invokes it
// (tests/test_validate_marketplace_duplication.py) always mocks the
// subprocess call, so the ratchet's own pass/fail/notice branches were never
// exercised anywhere. These tests cover evaluateRatchet() directly.
import assert from 'node:assert/strict';
import test from 'node:test';

import { evaluateRatchet, runRatchet } from '../scripts/jscpd-ratchet.mjs';

// runRatchet() is the file I/O + subprocess + temp-dir-cleanup glue around
// evaluateRatchet(). It was never exercised anywhere: the Python wrapper
// (tests/test_validate_marketplace_duplication.py) always stubs out this
// whole file's contents before invoking it as a subprocess. These tests
// inject fakes for spawnSync/readFileSync/mkdtempSync/rmSync so the glue
// itself is covered without shelling out to npx/jscpd.
test('runRatchet reads the baseline, runs jscpd, parses the report, and cleans up the temp dir', () => {
  const calls = [];
  const { exitCode, lines } = runRatchet({
    mkdtempSync: (prefix) => {
      calls.push(['mkdtempSync', prefix]);
      return '/tmp/jscpd-fake';
    },
    spawnSync: (cmd, args, opts) => {
      calls.push(['spawnSync', cmd, args, opts]);
      return { error: undefined };
    },
    readFileSync: (path) => {
      calls.push(['readFileSync', path]);
      if (path === 'jscpd-baseline.json') return JSON.stringify({ clones: 10 });
      return JSON.stringify({ statistics: { total: { clones: 12 } } });
    },
    rmSync: (path, opts) => {
      calls.push(['rmSync', path, opts]);
    },
  });

  assert.equal(exitCode, 1);
  assert.ok(lines.some((line) => line.includes('12 clone(s) found, baseline 10')));
  assert.deepEqual(calls[0], ['readFileSync', 'jscpd-baseline.json']);
  assert.equal(calls.at(-1)[0], 'rmSync');
  assert.equal(calls.at(-1)[1], '/tmp/jscpd-fake');
});

// The npx fetch must name an exact version, not the mutable package name:
// `npx --yes jscpd` resolves whatever the registry serves as latest and runs
// it in the PR quality gate (issue #1084). This fails if the version suffix
// is dropped or JSCPD_VERSION stops matching an exact x.y.z.
test('runRatchet fetches jscpd at an exact pinned version, never a mutable name', () => {
  const spawnArgs = [];
  runRatchet({
    mkdtempSync: () => '/tmp/jscpd-pin-check',
    spawnSync: (cmd, args, opts) => {
      spawnArgs.push(args);
      return { error: undefined };
    },
    readFileSync: (path) => {
      if (path === 'jscpd-baseline.json') return JSON.stringify({ clones: 10 });
      return JSON.stringify({ statistics: { total: { clones: 10 } } });
    },
    rmSync: () => {},
  });

  assert.equal(spawnArgs.length, 1);
  const packageSpec = spawnArgs[0][1]; // args: ['--yes', '<spec>', ...]
  assert.match(packageSpec, /^jscpd@\d+\.\d+\.\d+$/, `expected an exact jscpd@x.y.z pin, got ${packageSpec}`);
});

test('runRatchet re-throws the spawnSync error and still cleans up the temp dir', () => {
  const rmCalls = [];
  assert.throws(
    () =>
      runRatchet({
        mkdtempSync: () => '/tmp/jscpd-fake-2',
        spawnSync: () => ({ error: new Error('npx not found') }),
        readFileSync: () => JSON.stringify({ clones: 10 }),
        rmSync: (path) => rmCalls.push(path),
      }),
    /npx not found/,
  );
  assert.deepEqual(rmCalls, ['/tmp/jscpd-fake-2']);
});

test('evaluateRatchet fails when clones exceed the baseline', () => {
  const { exitCode, lines } = evaluateRatchet(12, 10);

  assert.equal(exitCode, 1);
  assert.ok(lines.some((line) => line.includes('12 clone(s) found, baseline 10')));
  assert.ok(lines.some((line) => line.startsWith('::error::') && line.includes('12 clones > baseline 10')));
});

test('evaluateRatchet notices (but does not fail) when clones drop below the baseline', () => {
  const { exitCode, lines } = evaluateRatchet(8, 10);

  assert.equal(exitCode, 0);
  assert.ok(lines.some((line) => line.startsWith('::notice::') && line.includes('lower "clones" in jscpd-baseline.json to 8')));
});

test('evaluateRatchet passes quietly when clones match the baseline', () => {
  const { exitCode, lines } = evaluateRatchet(10, 10);

  assert.equal(exitCode, 0);
  assert.ok(!lines.some((line) => line.startsWith('::error::') || line.startsWith('::notice::')));
});

// --- main() CLI glue, covered by running the real script as a subprocess ---
//
// The tests above import the module, so the `import.meta.url === ...` guard
// keeps main() from running and its console/exit wiring stayed uncovered for a
// time (#1057's recorded gap: 85.06% line / 66.67% function after the
// runRatchet extraction, which is why .github/workflows/python-unit-tests.yml
// ran the node suites "Informational-only (no --fail-under gate)"). The three
// subprocess tests below close that gap, so the exemption's premise no longer
// holds: the workflow now gates this suite at 100% over scripts/** (#1264's
// workflow half). main()
// decides three observable things those import-based tests cannot reach: ::error:: lines
// go to stderr while every other line goes to stdout, and a non-zero
// exitCode becomes the process exit status. A regression in that routing
// (an ::error:: line swallowed into stdout, or a failed ratchet exiting 0)
// would break the quality gate's log-reading and its "Fail on errors" step
// with nothing red anywhere, because the Python wrapper
// (tests/test_validate_marketplace_duplication.py) always stubs the whole
// file's contents before invoking it.
//
// The subprocess runs in a temp cwd holding only a jscpd-baseline.json (the
// script resolves both its baseline and its --config argument relative to
// cwd), with a fake `npx` first on PATH that writes a jscpd-report.json
// carrying FAKE_CLONES clones into whatever --output dir it was given - the
// same stub shape kubestellar/homebrew-tap's test_jscpd_ratchet.mjs uses.
// No network, no real jscpd, no repo state mutated.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RATCHET_SCRIPT = resolve(__dirname, '../scripts/jscpd-ratchet.mjs');

// One shared fake-npx directory per process: the fake binary reads its
// clone count from FAKE_CLONES, so every case reuses the same PATH prefix.
const fakeNpxDir = mkdtempSync(join(tmpdir(), 'jscpd-ratchet-fake-npx-'));
const fakeNpx = join(fakeNpxDir, 'npx');
writeFileSync(
  fakeNpx,
  `#!/usr/bin/env node
const { writeFileSync } = require('fs');
const { join } = require('path');
const args = process.argv.slice(2);
const outDir = args[args.indexOf('--output') + 1];
const clones = Number(process.env.FAKE_CLONES || '0');
writeFileSync(join(outDir, 'jscpd-report.json'), JSON.stringify({ statistics: { total: { clones } } }));
`,
);
chmodSync(fakeNpx, 0o755);

test('main() at the baseline: exit 0, clone count on stdout, no annotation', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'jscpd-ratchet-cli-'));
  try {
    writeFileSync(join(cwd, 'jscpd-baseline.json'), JSON.stringify({ clones: 10 }));
    const result = spawnSync(process.execPath, [RATCHET_SCRIPT], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${fakeNpxDir}:${process.env.PATH}`, FAKE_CLONES: '10' },
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /jscpd ratchet: 10 clone\(s\) found, baseline 10/);
    assert.doesNotMatch(result.stdout, /::error::/);
    assert.doesNotMatch(result.stdout, /::notice::/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('main() over the baseline: exit 1, the ::error:: annotation on stderr', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'jscpd-ratchet-cli-'));
  try {
    writeFileSync(join(cwd, 'jscpd-baseline.json'), JSON.stringify({ clones: 10 }));
    const result = spawnSync(process.execPath, [RATCHET_SCRIPT], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${fakeNpxDir}:${process.env.PATH}`, FAKE_CLONES: '12' },
    });
    // The failed ratchet must exit non-zero: validate_marketplace's
    // check_duplication keys its error on the exit status, not the text.
    assert.equal(result.status, 1);
    // The count line is stdout, the ::error:: line is stderr - the routing
    // the CI log and the "Fail on errors" step's grep both depend on.
    assert.match(result.stdout, /jscpd ratchet: 12 clone\(s\) found, baseline 10/);
    assert.match(result.stderr, /^::error::Duplication increased: 12 clones > baseline 10\./m);
    assert.doesNotMatch(result.stdout, /::error::/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('main() under the baseline: exit 0, the ::notice:: ratchet hint on stdout', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'jscpd-ratchet-cli-'));
  try {
    writeFileSync(join(cwd, 'jscpd-baseline.json'), JSON.stringify({ clones: 10 }));
    const result = spawnSync(process.execPath, [RATCHET_SCRIPT], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${fakeNpxDir}:${process.env.PATH}`, FAKE_CLONES: '8' },
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.match(result.stdout, /jscpd ratchet: 8 clone\(s\) found, baseline 10/);
    assert.match(result.stdout, /::notice::Duplication decreased; lower "clones" in jscpd-baseline\.json to 8/);
    assert.doesNotMatch(result.stderr, /::notice::/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

// The temp dirs the script itself creates (mkdtempSync inside runRatchet)
// are cleaned by its finally block; the fake-npx directory lives for the
// whole process, so remove it after the last case rather than per-test.
test('fake npx directory teardown', () => {
  rmSync(fakeNpxDir, { recursive: true, force: true });
});
