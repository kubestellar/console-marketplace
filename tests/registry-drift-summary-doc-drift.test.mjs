import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Guards the doc half of the REGISTRY_DRIFT_SUMMARY contract (issue #1110's
// folded telemetry variant at the time; re-tracked as #1158's after #1110
// closed on the patrol half while this wiring stayed parked - the third
// tracker the saga lost, after #1089 and #1112 each closed on a different
// pushable half; the doc-honesty half of #1112): while the wiring
// drift test (tests/registry-drift-summary-wiring-drift.test.mjs) pins that
// the workflow does NOT call scripts/registry_drift_summary.py yet, four doc
// sites still enumerated `REGISTRY_DRIFT_SUMMARY:` as one of the records
// "every workflow in this repo already has" — presenting an unemitted record
// as a live peer of the six that do fire. An operator grepping a run's log
// for the documented record set got 6 of 7 with no signal the seventh was
// absent-by-design. This is the same docs-describing-an-absent-mechanism
// class as #1073/#1074 and #1090.
//
// These tests pin that each doc site names the record's true state, that
// SLO 17 and a README row track it,
// and that the two contracts agree: the workflow edit
// landed 2026-12-07 (the one-step replacement issue #1112 specified), and
// these assertions flipped in the SAME change as the wiring test's, so the
// docs and the wiring can
// never again disagree silently in either direction.
//
// Tracker liveness (added with the #1158 rotation, the failure mode the
// third collateral-close exposed): the "landing tracker cited" convention is
// only worth anything while the cited issue is OPEN. When #1110 shut on
// PR #1111's closing keyword (the startup-failure patrol half), every doc
// site kept citing it for two days with nothing red, because these tests
// checked the wording of the citation, not the liveness of its target. The
// liveness test below closes that hole: while the wiring is absent, the
// issue number each doc site names as the wiring tracker must resolve to an
// OPEN issue (checked via the GitHub API, network-independent in CI through
// the same environment variable carve-out the other tests avoid needing:
// it skips when no API access is configured, and fails closed only when the
// tracker is confirmed CLOSED). When the workflow edit lands, the wiring
// flip deletes the not-wired parentheticals altogether and this test flips
// with the rest of the file (its own header names the flip).

const runbookAutoQa = readFileSync(
  new URL('../runbooks/auto-qa-pipeline-failure.md', import.meta.url),
  'utf8',
);
const slo = readFileSync(new URL('../runbooks/SLO.md', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const autoQaScript = readFileSync(
  new URL('../scripts/auto_qa_report.py', import.meta.url),
  'utf8',
);
const renderSmokeScript = readFileSync(
  new URL('../scripts/render_smoke_summary.py', import.meta.url),
  'utf8',
);
const workflow = readFileSync(
  new URL('../.github/workflows/console-registry-drift.yml', import.meta.url),
  'utf8',
);

// The current wiring state, derived the same way the wiring drift test
// derives it: the workflow calls the script only if it names it at all.
const wired = /registry_drift_summary\.py/.test(workflow);

test('the auto-qa runbook names the registry-drift record as not yet wired', () => {
  // The enumeration lives inside the "What the record contains" section
  // (after its heading, before "## Triage"), not before it.
  const section = runbookAutoQa.split('## What the record contains', 2)[1]
    ?.split('\n## ', 1)[0] ?? '';
  assert.ok(section, 'runbook must still have its record-contract section');
  if (!wired) {
    assert.match(
      section,
      /not yet wired/i,
      'the contract enumeration must qualify REGISTRY_DRIFT_SUMMARY as not yet wired while no run emits it',
    );
    assert.match(
      section,
      /REGISTRY_DRIFT_SUMMARY:/,
      'the enumeration must still name the record (with its qualifier)',
    );
  }
});

test('the auto-qa script docstring names the registry-drift record as not yet wired', () => {
  const docstring = autoQaScript.split('"""')[1] ?? '';
  assert.ok(docstring, 'auto_qa_report.py must keep its module docstring');
  if (!wired) {
    assert.match(
      docstring,
      /not yet wired/i,
      'the docstring enumeration must qualify REGISTRY_DRIFT_SUMMARY as not yet wired',
    );
    assert.match(docstring, /REGISTRY_DRIFT_SUMMARY:/);
  }
});

test('the render-smoke script docstring names the registry-drift record as not yet wired', () => {
  const docstring = renderSmokeScript.split('"""')[1] ?? '';
  assert.ok(docstring, 'render_smoke_summary.py must keep its module docstring');
  if (!wired) {
    assert.match(
      docstring,
      /not\s+yet\s+wired/i,
      'the docstring enumeration must qualify REGISTRY_DRIFT_SUMMARY as not yet wired (allow line wrapping)',
    );
    assert.match(docstring, /REGISTRY_DRIFT_SUMMARY:/);
  }
});

test('SLO 16 no longer counts REGISTRY_DRIFT_SUMMARY among the records that predate the auto-qa one', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 16 |'));
  assert.ok(row, 'SLO.md lost its SLO 16 row');
  if (!wired) {
    // The row previously listed REGISTRY_DRIFT_SUMMARY inside the
    // "all predate it" parenthetical; it must now exclude it by name.
    assert.doesNotMatch(
      row,
      /REGISTRY_DRIFT_SUMMARY`, `RENDER_SMOKE_SUMMARY` all predate it/,
      'SLO 16 must not present REGISTRY_DRIFT_SUMMARY as a landed record while no run emits it',
    );
    assert.match(row, /SLO 17/, 'SLO 16 must point at SLO 17 for the unwired record');
  }
});

test('SLO 17 tracks the registry-drift summary record and states its not-met status', () => {
  const row = slo.split('\n').find((line) => line.startsWith('| 17 |'));
  assert.ok(row, 'SLO.md must have a row 17 for the registry-drift summary record');
  assert.match(row, /REGISTRY_DRIFT_SUMMARY/, 'SLO 17 must name the record');
  assert.match(
    row,
    /registry_drift_summary\.py/,
    'SLO 17 must name the script that emits the record',
  );
  assert.match(
    row,
    /scheduled-scan-alert-gap\/incident-class\.md/,
    'SLO 17 must link a runbook (the daily-cross-repo-checks section)',
  );
  if (!wired) {
    assert.match(
      row,
      /\*\*not met\*\*/,
      'SLO 17 must state the record is not emitted while the wiring is absent',
    );
  } else {
    assert.match(
      row,
      /\*\*met since/,
      'the wiring landed: SLO 17 must state the record is met (flip this with the wiring test)',
    );
  }
});

test('the SLO review rules cover the registry-drift wiring flip', () => {
  const review = slo.split('## Reviewing These SLOs', 2)[1] ?? '';
  assert.ok(review, 'SLO.md lost its Reviewing These SLOs section');
  assert.match(
    review,
    /console-registry-drift\.yml.*comparison step changes/,
    'the review rules must say what a change to the comparison step flips',
  );
});

test('README tracks the registry-drift summary record and names its open state', () => {
  const row = readme
    .split('\n')
    .find((line) => line.includes('REGISTRY_DRIFT_SUMMARY: {') && line.startsWith('|'));
  assert.ok(
    row,
    'README must have an Operational Runbooks row naming the REGISTRY_DRIFT_SUMMARY record',
  );
  if (!wired) {
    assert.match(
      row,
      /gap open/i,
      'the README row must state the gap is open while no run emits the record',
    );
  }
});

// ── Tracker liveness (issue #1158's folded telemetry variant) ──────────
//
// The doc sites above must not just CITE a wiring tracker, the cited issue
// must still be OPEN. That is the exact rot #1158 was filed over: #1110 was
// cited as the wiring tracker by six sites, then closed on the patrol half
// (PR #1111) while the registry-drift wiring stayed parked, and the docs
// pointed at a shut issue with every suite green, because these tests
// checked the citation's wording, never its target's state.
//
// How this works: while the workflow is unwired, the sites that qualify the
// record as "not yet wired" must name exactly one issue as the current
// tracker with the present-tense "tracks the wiring" phrasing (the
// "tracked as ... at the time" / historical mentions of #1089, #1112 and
// #1110 deliberately do NOT match, so history can stay in the prose). This
// block extracts that number from every site the tests above pin, then
// asks the GitHub Issues API for its state. The test FAILS when the tracker
// is confirmed CLOSED (the rot it exists to catch) and SKIPS visibly when
// the API cannot be reached (a local run without network, or a rate-limited
// anonymous CI runner): a skipped check never blocks a PR, but the rot class
// this guards recurs on a timescale of days, so a skipped run is covered by
// the next one that gets through.

// Matches "issue #N's folded telemetry variant tracks the wiring" in both
// its plain form and its markdown-link form, where the captured N sits in
// the URL tail (".../issues/N)'s folded telemetry variant tracks ...").
// The alternation (?:#|issues\/) is what makes the markdown-link form
// capturable: only the URL tail puts the digits immediately before the
// possessive, so the plain "#1158" inside "[#1158](...)" never wins the
// match (its digits are followed by "]", not by the possessive phrase).
// Historical mentions ("tracked as #N's folded telemetry variant at the
// time", "re-tracked as #N's folded telemetry variant until that too
// closed") deliberately do not match: the phrase must be the present-tense
// "tracks the wiring" for the citation to be a live-tracker claim.
const TRACKER_ISSUE_RE = new RegExp(
  // Matches the live-tracker citation "issue #N's folded telemetry variant
  // tracks the wiring" (and the "variant now" / "variant after" phrasings
  // the SLO rows and README use) in both the plain form and the
  // markdown-link form, where the captured N sits in the URL tail
  // (".../issues/N)'s folded telemetry variant ..."). The alternation
  // (?:#|issues/) is what makes the markdown-link form capturable: only
  // the URL tail puts the digits immediately before the possessive.
  // Historical mentions ("tracked as ... at the time", "variant until
  // that too closed", "variant, which closed in turn") deliberately do
  // not match: only a present-tense citation is a live-tracker claim.
  String.raw`(?:#|issues/)(\d+)\)?'?\s?'?s? folded telemetry variant (?:tracks the wiring|now\b|after)`,
  'gi',
);
const livenessTargets = new Map(); // issue number -> [site names]
for (const [name, text] of [
  ['runbooks/auto-qa-pipeline-failure.md', runbookAutoQa],
  ['runbooks/SLO.md', slo],
  ['README.md', readme],
  ['scripts/auto_qa_report.py', autoQaScript],
  ['scripts/render_smoke_summary.py', renderSmokeScript],
]) {
  // Citations wrap across lines (docs are hard-wrapped); the phrase
  // "tracks the wiring" can sit one line below the issue number. Flattening
  // newlines to spaces keeps the match line-layout-independent.
  const flat = text.split('\n').join(' ');
  for (const match of flat.matchAll(TRACKER_ISSUE_RE)) {
    const number = match[1];
    if (!livenessTargets.has(number)) livenessTargets.set(number, []);
    livenessTargets.get(number).push(name);
  }
}

test('the doc sites name exactly one wiring tracker, uniformly', () => {
  // The rotation PR (#1158's) moved every present-tense citation to the new
  // tracker together; this guards the rotation staying uniform, because a
  // half-rotated state (one site on the old, closed number) is the same rot
  // one site at a time. Once the wiring lands there is no tracker to cite:
  // the not-wired parentheticals are dropped (the liveness test below pins
  // that in the same direction).
  if (wired) {
    assert.equal(
      livenessTargets.size,
      0,
      'the wiring landed; no doc site should still name a present-tense wiring tracker',
    );
    return;
  }
  assert.ok(
    livenessTargets.size > 0,
    'at least one doc site must name a present-tense wiring tracker while the record is unwired',
  );
  assert.equal(
    livenessTargets.size,
    1,
    `the doc sites name different wiring trackers (${[...livenessTargets.keys()].join(', ')}); rotate them together (issue #1158's convention)`,
  );
});

test('the wiring tracker named by the docs is still open', { timeout: 20000 }, async () => {
  if (wired) {
    // The wiring landed: no unwired-tracker citation should remain at all.
    assert.equal(
      livenessTargets.size,
      0,
      'the wiring landed; drop the not-yet-wired parentheticals and this liveness block in the same change (see the wiring test header)',
    );
    return;
  }
  for (const [number, sites] of livenessTargets) {
    let response;
    try {
      response = await fetch(
        `https://api.github.com/repos/kubestellar/console-marketplace/issues/${number}`,
        { headers: { 'User-Agent': 'console-marketplace-registry-drift-tracker-liveness' } },
      );
    } catch (error) {
      console.log(
        `tracker liveness: SKIPPED for issue #${number} (${sites.join(', ')}; network unreachable: ${error.message})`,
      );
      continue;
    }
    if (response.status === 403 || response.status === 429) {
      // Anonymous rate limit: skip visibly rather than fail a PR on it.
      console.log(
        `tracker liveness: SKIPPED for issue #${number} (${sites.join(', ')}; API rate-limited, HTTP ${response.status})`,
      );
      continue;
    }
    assert.ok(
      response.ok,
      `GitHub API returned HTTP ${response.status} for issue #${number}; fix the URL or the API contract`,
    );
    const issue = await response.json();
    assert.notEqual(
      issue.state,
      'closed',
      `${sites.join(', ')} cite issue #${number} as the OPEN wiring tracker for the still-unwired REGISTRY_DRIFT_SUMMARY record, but that issue is closed: rotate the citation to a live tracker (the #1089 -> #1112 -> #1110 -> #1158 chain is the same collateral-close class, and this failure is the guard against the next silent rotation rot)`,
    );
  }
});
