// Guards CONTRIBUTING.md's "Re-pinning the registry" snippet (issue #1597):
// the section's `python3 - <<PY` heredoc carried double-escaped regexes
// (`raw\\.githubusercontent\\.com`, `\\g<1>`) from its landing (2d097a0)
// through 2026-12-31, and inside an UNQUOTED heredoc the shell passes those
// bytes to Python verbatim, where they match a literal backslash that no
// downloadUrl contains — so the documented "one mechanical step" rewrote
// zero entries, refreshed only `updatedAt`, and committed a registry that
// looked re-pinned while every downloadUrl stayed on the old ref. The
// snippet is the only documented producer of the shared SHA pin, so this
// suite runs its rewrite arm the way a contributor's shell would (extract
// the heredoc body, expand $SHA, execute it against a fixture registry)
// and fails unless every entry's downloadUrl actually moves to the pin.
//
// The same both-directions shape every doc-drift pin in this family uses
// (contributing-seed-example-drift, readme-inventory-counts-drift):
//   1. the doc side — the extracted snippet must rewrite all fixture
//      entries (the double-escape, or any future regex typo, drops to zero
//      rewrites and fails here, not on a maintainer's next re-pin);
//   2. the contract side — the snippet must keep refreshing sha256 and
//      updatedAt alongside the pin, because a snippet that only moves the
//      ref would land the exact integrity-gate red
//      tests/test_registry_single_sha_invariant.py exists to prevent.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const contributing = readFileSync(new URL('../CONTRIBUTING.md', import.meta.url), 'utf8');

// Locate the "Re-pinning the registry" section and its fenced bash block.
const header = contributing.indexOf('## Re-pinning the registry');
assert.ok(header !== -1, 'CONTRIBUTING.md must keep the "Re-pinning the registry" section');
const nextHeader = contributing.indexOf('\n## ', header + 1);
const section = contributing.slice(header, nextHeader === -1 ? undefined : nextHeader);
const fenceStart = section.indexOf('```bash\n');
const fenceEnd = section.indexOf('\n```', fenceStart);
assert.ok(fenceStart !== -1 && fenceEnd !== -1, 'the section must carry a fenced bash block');
const snippet = section.slice(fenceStart + '```bash\n'.length, fenceEnd);
assert.ok(snippet.includes('python3 - <<PY'), 'the snippet must keep its heredoc invocation');

test('the documented re-pin snippet rewrites every entry it is pasted against', () => {
  // A fixture tree shaped like the real one: one SHA-pinned item and one
  // main-dwelling preset, each with its file on disk so the snippet's
  // sha256 arm can read it.
  const dir = mkdtempSync(join(tmpdir(), 'repin-drift-'));
  try {
    mkdirSync(join(dir, 'dashboards/sre-overview'), { recursive: true });
    mkdirSync(join(dir, 'presets'), { recursive: true });
    writeFileSync(join(dir, 'dashboards/sre-overview/dashboard.json'), '{"kind":"dashboard"}\n');
    writeFileSync(join(dir, 'presets/cncf-kubeedge.json'), '{"format":"kc-card-preset-v1"}\n');
    writeFileSync(join(dir, 'registry.json'), JSON.stringify({
      version: '2.0.0',
      updatedAt: '2026-01-01T00:00:00Z',
      items: [{
        id: 'sre-overview',
        downloadUrl: 'https://raw.githubusercontent.com/kubestellar/console-marketplace/0123456789abcdef0123456789abcdef01234567/dashboards/sre-overview/dashboard.json',
        sha256: '0'.repeat(64),
      }],
      presets: [{
        id: 'cncf-kubeedge',
        downloadUrl: 'https://raw.githubusercontent.com/kubestellar/console-marketplace/main/presets/cncf-kubeedge.json',
        sha256: '0'.repeat(64),
      }],
    }, null, 2));

    // Run the documented snippet's Python body verbatim, with $SHA expanded
    // the way the unquoted heredoc would, from the fixture directory. The
    // snippet's `git`/`SHA=` tail needs a repo, so only the heredoc body
    // between the `<<PY` marker and the closing `PY` line is executed.
    const lines = snippet.split('\n');
    const heredocStart = lines.findIndex((l) => l.includes('<<PY'));
    const heredocEnd = lines.findIndex((l, i) => i > heredocStart && l.trim() === 'PY');
    assert.ok(heredocStart !== -1 && heredocEnd > heredocStart,
      'the snippet must keep its heredoc body');
    const NEW_PIN = 'fedcba9876543210fedcba9876543210fedcba98';
    const body = lines.slice(heredocStart + 1, heredocEnd).join('\n').replace(/\$SHA/g, NEW_PIN);
    execFileSync('python3', ['-c', body], { cwd: dir });

    const rewritten = JSON.parse(readFileSync(join(dir, 'registry.json'), 'utf8'));
    for (const entry of [...rewritten.items, ...rewritten.presets]) {
      assert.ok(
        entry.downloadUrl.includes(`/console-marketplace/${NEW_PIN}/`),
        `the snippet must rewrite ${entry.id} to the new pin (got ${entry.downloadUrl}): a double-escaped regex inside the unquoted heredoc matches a literal backslash no downloadUrl contains and rewrites nothing (issue #1597)`,
      );
      const path = entry.downloadUrl.split(`/${NEW_PIN}/`)[1];
      const digest = createHash('sha256')
        .update(readFileSync(join(dir, path)))
        .digest('hex');
      assert.equal(entry.sha256, digest, `the snippet must refresh sha256 for ${entry.id}`);
    }
    assert.notEqual(rewritten.updatedAt, '2026-01-01T00:00:00Z', 'the snippet must refresh updatedAt');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
