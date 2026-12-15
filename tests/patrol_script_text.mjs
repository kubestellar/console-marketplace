// Reads the startup-failure patrol script AS ONE TEXT after the #1382
// per-mode split: the dispatcher (scripts/startup_failure_patrol.sh,
// which still owns the `case "$mode"` dispatch and the unknown-mode
// error string) followed by the shared library
// (scripts/patrol-modes/patrol_lib.sh) and every mode body
// (scripts/patrol-modes/<mode>.sh, sorted by name). The pre-split
// monolith was exactly these parts in this order, so every pin that
// matched the monolith's text matches the concatenation: a pin holds
// the mode body it names, and a pin that names the dispatch holds the
// dispatcher. Suites that pin the DISPATCH ITSELF (the mode-registry
// derivation gate) read scripts/startup_failure_patrol.sh directly
// and must not use this helper.
import { readFileSync, readdirSync } from 'node:fs';

const base = new URL('../scripts/', import.meta.url);

export function readPatrolScript() {
  const dispatcher = readFileSync(new URL('startup_failure_patrol.sh', base), 'utf8');
  const lib = readFileSync(new URL('patrol-modes/patrol_lib.sh', base), 'utf8');
  const modesDir = new URL('patrol-modes/', base);
  const modeFiles = readdirSync(modesDir)
    .filter((f) => f.endsWith('.sh') && f !== 'patrol_lib.sh')
    .sort();
  const modes = modeFiles.map((f) => readFileSync(new URL(`patrol-modes/${f}`, base), 'utf8'));
  return [dispatcher, lib, ...modes].join('\n');
}
