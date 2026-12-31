"""Real-tree ratchet gate: render smoke sample membership completeness (#1117).

``e2e/console-render-smoke/smoke-sample.json`` is the only test that
live-renders a registry entry inside a real (pinned) console build, and
its membership is a hand-edited JSON list. Nothing failed when a
renderable preset was added without extending it, which is why the same
drift shipped four times:

- #1013 (2026-10-23): 11 safely-renderable presets never live-rendered,
  fixed by PR #1014;
- #1064 (2026-11-18): 21 console-registered, non-placeholder presets
  skipped behind a stale blanket ``*_status`` exclusion, fixed by #1065;
- the proposal itself (2026-12-05): #1136 un-flagged 31 CNCF presets one
  day later and the sample was not extended (fixed by PR #1150);
- #1146 (2026-12-07): 2 more presets became eligible and were missed
  again one day after the reconciliation merged (fixed by PR #1177).

Each miss was found by hand, never by CI. The maintainer ruling on #1117
approved this gate as a ratchet (policy rule ``ci-ratchet``): "approve as
a ratchet: record the baseline now, fail only on increases, warning-only
for one release then enforce". PRs #1150 and #1177 brought the sample to
full coverage before the gate landed, so the recorded baseline has zero
known gaps: the warning-only period is vacuous and the completeness
assertion enforces from the first release without blocking any existing
work, which is the ruling's intent.

Polarity is mandatory-with-escape-hatch (the ruling on the same class in
kubestellar/homebrew-tap#816): every ``card-preset`` registry entry is
either sampled, a marketplace-side ``_placeholder: true`` preset awaiting
implementation, or provably unrenderable at the pin (card type absent
from console's registry — a named exclusion that may be sampled or not,
since this repo's own vitest suite is its only possible live coverage).
Failure messages name the two files to edit — the sample, and the golden
snapshot's regeneration procedure when the classification source is
stale — mirroring the accepted homebrew-tap#816 gate's error contract.

The sample also carries a ``dashboard`` and a ``theme`` list, and the
same ratchet covers them (#1376's folded variant of the #1117 class):
every ``dashboard``/``theme`` registry entry must be sampled too. Unlike
card-presets, no classification is needed — a dashboard or theme entry
is renderable by definition (its file exists and passes the schema
checks; a dashboard's card types are separately gated by
``check_card_type_existence``), so the arms below are plain completeness
assertions with no placeholder or unregistered escape hatch. All three
historical misses were preset-side, so these arms start from a tree that
already holds full coverage (4/4 dashboards, 2/2 themes at the 2026-12-15
baseline) and enforce from the first release, the same vacuous-warning
shape the card-preset arms landed with.
"""
from __future__ import annotations

import json

from tests.repo_paths import (
    CARD_PRESETS,
    DASHBOARDS,
    PRESETS,
    REPO_ROOT,
    THEMES,
    load_registry,
    snapshot_console_types,
)

_SAMPLE_PATH = REPO_ROOT / "e2e" / "console-render-smoke" / "smoke-sample.json"

# The two files every failure message names (homebrew-tap#816 error
# contract): where to edit the membership, and what to do when the
# classification source may be stale.
_SAMPLE_FILE = "e2e/console-render-smoke/smoke-sample.json"
_SNAPSHOT_README = "tests/fixtures/console_registry_snapshot/README.md"

# The ratchet baseline recorded at the ruling (2026-12-08): the sample's
# ``card-preset`` membership at that date, which PRs #1150 and #1177 had
# already brought to full coverage (every console-registered,
# non-placeholder card-preset sampled). Per the ruling this is the floor:
# a renderable preset the baseline covers may never silently leave the
# sample. The constant is an audit record, not a second gate — the
# completeness assertion below subsumes it — so it never needs pruning
# for the tests to pass; keep it accurate (see
# test_baseline_floor_ids_are_real_card_preset_entries) when a console
# re-pin legitimately removes coverage.
BASELINE_SAMPLED_IDS = frozenset({
    "cluster-overview",
    "cncf-argo",
    "cncf-artifact-hub",
    "cncf-backstage",
    "cncf-buildpacks",
    "cncf-cert-manager",
    "cncf-chaos-mesh",
    "cncf-cilium",
    "cncf-cloud-custodian",
    "cncf-cloudevents",
    "cncf-cni",
    "cncf-containerd",
    "cncf-contour",
    "cncf-coredns",
    "cncf-cortex",
    "cncf-crio",
    "cncf-crossplane",
    "cncf-cubefs",
    "cncf-dapr",
    "cncf-dragonfly",
    "cncf-envoy",
    "cncf-etcd",
    "cncf-falco",
    "cncf-flatcar",
    "cncf-fluentd",
    "cncf-fluid",
    "cncf-flux",
    "cncf-grpc",
    "cncf-harbor",
    "cncf-helm",
    "cncf-in-toto",
    "cncf-istio",
    "cncf-jaeger",
    "cncf-karmada",
    "cncf-keda",
    "cncf-keycloak",
    "cncf-knative",
    "cncf-kserve",
    "cncf-kubernetes",
    "cncf-kubescape",
    "cncf-kubevela",
    "cncf-kubevirt",
    "cncf-kyverno",
    "cncf-lima",
    "cncf-linkerd",
    "cncf-longhorn",
    "cncf-nats",
    "cncf-opa",
    "cncf-opencost",
    "cncf-openfeature",
    "cncf-openfga",
    "cncf-openkruise",
    "cncf-opentelemetry",
    "cncf-openyurt",
    "cncf-prometheus",
    "cncf-rook",
    "cncf-spiffe",
    "cncf-spire",
    "cncf-strimzi",
    "cncf-thanos",
    "cncf-tikv",
    "cncf-tuf",
    "cncf-vitess",
    "cncf-volcano",
    "cncf-wasmcloud",
    "pod-health-monitor",
    "warning-event-stream",
})


def _snapshot_console_types() -> set[str]:
    """Console's registered card types at the pin, gate-shaped.

    Delegates to :func:`tests.repo_paths.snapshot_console_types`: the
    manifest-first union the quality gate itself classifies against, so
    this ratchet's renderable set cannot disagree with the gate's
    verdict on a preset (the regex union alone classified the 19
    ``makeUnifiedEntry``-registered types, ``node_status`` among them,
    as console-unregistered while the gate rendered them).
    """
    return snapshot_console_types()


def _sampled_card_preset_ids() -> set[str]:
    """Ids currently listed in the render smoke sample's card-preset list."""
    sample = json.loads(_SAMPLE_PATH.read_text())
    return set(sample.get("card-preset") or [])


def _classify_card_presets(console_types: set[str]) -> tuple[set[str], set[str]]:
    """Split registry card-preset ids into (placeholders, renderable).

    A preset whose file carries ``_placeholder: true`` is a placeholder
    (#499 contract). Otherwise, when its ``card_type`` resolves in the
    golden console registry snapshot it is renderable in the pinned
    console build. Anything else — a card type console does not register
    at the pin — is a named exclusion: the sample may carry it or not,
    and this gate asserts nothing (those presets can only be live-covered
    by this repo's own vitest suite, never by the console build).
    """
    preset_files = {f.stem: f for f in CARD_PRESETS + PRESETS}
    placeholders: set[str] = set()
    renderable: set[str] = set()
    registry = load_registry()
    for section in ("items", "presets"):
        for entry in registry.get(section, []):
            if entry.get("type") != "card-preset":
                continue
            preset_file = preset_files.get(entry.get("id", ""))
            if preset_file is None:
                # An entry with no preset file is registry-consistency's
                # error to report, not this gate's.
                continue
            preset = json.loads(preset_file.read_text())
            card_type = preset.get("card_type")
            if not card_type:
                # Missing card_type is preset-schema's error to report.
                continue
            if preset.get("_placeholder") is True:
                placeholders.add(entry["id"])
            elif card_type in console_types:
                renderable.add(entry["id"])
    return placeholders, renderable


def test_no_renderable_card_preset_is_missing_from_the_sample():
    """The completeness direction: a preset console can render at the pin
    must be live-rendered by the smoke sample (issue #1117's MUST)."""
    console_types = _snapshot_console_types()
    assert console_types, "golden console snapshot is empty — regenerate it"

    _placeholders, renderable = _classify_card_presets(console_types)
    sampled = _sampled_card_preset_ids()
    missing = renderable - sampled

    baselined = sorted(missing & BASELINE_SAMPLED_IDS)
    never_sampled = sorted(missing - BASELINE_SAMPLED_IDS)
    sections = []
    if baselined:
        sections.append(
            "coverage decreased relative to the baseline recorded at the "
            "2026-12-08 ruling on #1117 (renderable presets the ratchet "
            "floor already covered): " + ", ".join(baselined)
        )
    if never_sampled:
        sections.append(
            "console-registered, non-placeholder presets added since the "
            "baseline was recorded were never sampled: "
            + ", ".join(never_sampled)
        )
    assert not sections, (
        "every console-registered, non-placeholder card-preset must be in "
        "the render smoke sample — an implemented card left out of it "
        "ships with no automated confirmation that it renders in console "
        "(the drift class #1013, #1064 and #1117 itself kept re-shipping). "
        "Add the ids above to the `card-preset` list in "
        f"{_SAMPLE_FILE}; if a card_type looks wrongly unclassified, the "
        "golden console registry snapshot may be stale — regenerate it "
        f"per {_SNAPSHOT_README} (only together with a "
        ".github/actions/checkout-console-pin bump): "
        + "; ".join(sections)
    )


def test_no_placeholder_card_preset_is_in_the_sample():
    """A preset still awaiting implementation must not be live-rendered:
    its card type renders empty and fails the spec (#1008's failure
    mode)."""
    console_types = _snapshot_console_types()
    assert console_types, "golden console snapshot is empty — regenerate it"

    placeholders, _renderable = _classify_card_presets(console_types)
    sampled = _sampled_card_preset_ids()
    offenders = sorted(placeholders & sampled)
    assert not offenders, (
        "card-presets still carrying `_placeholder: true` must not be in "
        "the render smoke sample — a placeholder card type renders an "
        "empty card and fails the spec (the #1008 failure mode). Remove "
        f"them from the `card-preset` list in {_SAMPLE_FILE}; if the "
        "placeholder classification looks wrong, the golden console "
        "registry snapshot may be stale — regenerate it per "
        f"{_SNAPSHOT_README} (only together with a "
        ".github/actions/checkout-console-pin bump): "
        + ", ".join(offenders)
    )


def test_baseline_floor_ids_are_real_card_preset_entries():
    """Keep the recorded ratchet floor accurate: a baseline id that is no
    longer a card-preset registry entry (preset deleted, id renamed) is a
    stale record, not a covered preset — prune it so the constant keeps
    meaning what the ruling recorded."""
    registry = load_registry()
    card_preset_ids = {
        entry["id"]
        for section in ("items", "presets")
        for entry in registry.get(section, [])
        if entry.get("type") == "card-preset"
    }
    stale = sorted(BASELINE_SAMPLED_IDS - card_preset_ids)
    assert not stale, (
        "BASELINE_SAMPLED_IDS in tests/test_smoke_sample_completeness.py "
        "records ids that are no longer card-preset registry entries — "
        "prune them so the ratchet floor recorded at the 2026-12-08 "
        "ruling on #1117 stays an accurate record of the sample's "
        "membership: " + ", ".join(stale)
    )


# ── Dashboard and theme membership arms (#1376's folded variant) ──────
#
# The sample's `dashboard` and `theme` lists live under the same
# hand-maintained-file contract as the card-preset list, but the #1117
# proposal enumerated only preset-side instances, so the gate that landed
# (6ecccd2) asserts only `sample["card-preset"]`. A registry entry of
# either other type that ships unsampled has no live-render confirmation
# and nothing fails — the exact #1013/#1064/#1117 drift class for the two
# types outside the ruling's enumerated scope. Unlike card-presets, no
# renderability classification is needed: the registry-consistency check
# already errors on an entry with no file, and a dashboard's card types
# are separately gated by `check_card_type_existence`, so every
# `type: dashboard`/`type: theme` entry with a file on disk is renderable
# by definition and MUST be sampled.

_DASHBOARD_FILE_IDS = frozenset(path.parent.name for path in DASHBOARDS)
_THEME_FILE_IDS = frozenset(path.stem for path in THEMES)


def _registry_entry_ids(entry_type: str) -> set[str]:
    """Registry ids of one entry type across both sections (items + presets)."""
    registry = load_registry()
    return {
        entry["id"]
        for section in ("items", "presets")
        for entry in registry.get(section, [])
        if entry.get("type") == entry_type
    }


def _sampled_ids(entry_type: str) -> set[str]:
    """Ids currently listed in the render smoke sample for one entry type."""
    sample = json.loads(_SAMPLE_PATH.read_text())
    return set(sample.get(entry_type) or [])


def test_every_dashboard_entry_is_in_the_sample():
    """A dashboard registry entry must be live-rendered by the smoke
    sample: it is the only automated confirmation the dashboard renders
    in a real console build (#1376, the #1117 class for the other two
    types). A dashboard bundles N card types at once, so one missed
    membership entry ships N unrender-verified cards in a single green
    merge."""
    entry_ids = _registry_entry_ids("dashboard")
    assert entry_ids, "no dashboard entries in registry.json — unexpected tree"

    # Every dashboard entry must resolve to a file (registry consistency
    # errors on a missing one); the file-id set narrows the assertion to
    # entries whose dashboards/<id>/dashboard.json actually exists.
    resolvable = entry_ids & _DASHBOARD_FILE_IDS
    assert resolvable == entry_ids, (
        "dashboard registry entries with no dashboards/ID/dashboard.json "
        "on disk — the registry-consistency check owns that error; this "
        f"gate only sees the resolvable subset: {sorted(entry_ids - _DASHBOARD_FILE_IDS)}"
    )

    missing = sorted(resolvable - _sampled_ids("dashboard"))
    assert not missing, (
        "every dashboard registry entry must be in the render smoke "
        "sample — a dashboard left out of it ships with no automated "
        "confirmation that it renders in console, and one dashboard "
        "hides every card type it bundles at once (the drift class "
        "#1013, #1064 and #1117 kept re-shipping, for the types outside "
        "the ruling's enumerated scope; #1376). Add the ids above to the "
        f"`dashboard` list in {_SAMPLE_FILE}: " + ", ".join(missing)
    )


def test_every_theme_entry_is_in_the_sample():
    """A theme registry entry must be live-rendered by the smoke sample:
    the theme spec installs the theme and asserts it applies to the
    console root, so an unsampled theme ships with no automated
    confirmation its colors apply at all (#1376, the #1117 class for the
    other two types)."""
    entry_ids = _registry_entry_ids("theme")
    assert entry_ids, "no theme entries in registry.json — unexpected tree"

    resolvable = entry_ids & _THEME_FILE_IDS
    assert resolvable == entry_ids, (
        "theme registry entries with no themes/ID.json on disk — the "
        "registry-consistency check owns that error; this gate only sees "
        f"the resolvable subset: {sorted(entry_ids - _THEME_FILE_IDS)}"
    )

    missing = sorted(resolvable - _sampled_ids("theme"))
    assert not missing, (
        "every theme registry entry must be in the render smoke sample — "
        "a theme left out of it ships with no automated confirmation "
        "that it installs and applies in console (the drift class "
        "#1013, #1064 and #1117 kept re-shipping, for the types outside "
        "the ruling's enumerated scope; #1376). Add the ids above to the "
        f"`theme` list in {_SAMPLE_FILE}: " + ", ".join(missing)
    )


# ── Sample-list shape arms (the duplicate-id gap) ──────────────────────
#
# Every membership arm above converts its list to a set before comparing,
# and scripts/render_smoke_summary.py counts each list's raw length into
# ``sample_total``/``registry_coverage_pct``. A repeated id therefore
# passes every completeness arm unchanged (the set deduplicates it) while
# the record over-reports: ``registry_coverage_pct`` can exceed 100.0 and
# the Playwright run renders the same entry twice under the same test
# title, all green. Verified red-first on 2026-12-16 by duplicating one
# theme id locally: the completeness gate exits 0 and the summary record
# prints ``"sample_total": 79, "registry_entries_total": 78,
# "registry_coverage_pct": 101.3`` with ``overall_status: pass`` — the
# only silent data-shape defect the sample can carry (an orphan or
# wrong-type id fails the Playwright run itself at load time, and a
# misspelled list key empties a real list, which the membership arms
# catch). A duplicate ships broken data with a green build.

# The three list keys the spec's test.describe loops iterate and the
# summary script's SAMPLE_TYPES count. Anything else in the file is a
# comment key (``//``, ``//card-preset``, ``//dashboard``) or a typo the
# no-unknown-keys arm below rejects.
_SAMPLE_LIST_KEYS = ("dashboard", "card-preset", "theme")


def _load_sample() -> dict:
    """The parsed sample file, shared by the shape arms."""
    return json.loads(_SAMPLE_PATH.read_text())


def test_no_duplicate_ids_in_the_sample_lists():
    """A repeated id is over-reported coverage, not extra coverage: the
    membership arms deduplicate it while ``sample_total`` counts it twice,
    so ``registry_coverage_pct`` can read past 100.0 on a tree that looks
    fully covered (one duplicate hides another id's absence only when the
    count, not the set, is read — exactly what the runbook's
    how-to-read-the-record guidance tells a responder to do)."""
    sample = _load_sample()
    sections = []
    for key in _SAMPLE_LIST_KEYS:
        ids = sample.get(key) or []
        seen: set[str] = set()
        duplicates: list[str] = []
        for entry_id in ids:
            if entry_id in seen and entry_id not in duplicates:
                duplicates.append(entry_id)
            seen.add(entry_id)
        if duplicates:
            sections.append(f"`{key}`: {', '.join(duplicates)}")
    assert not sections, (
        "no id may appear twice in a render smoke sample list — a "
        "duplicate inflates sample_total and registry_coverage_pct past "
        "the real coverage (render_smoke_summary.py counts raw list "
        "length, and this gate's membership arms deduplicate, so nothing "
        "else fails) while the Playwright run renders the same entry "
        "twice under the same title, all green. Remove the repeated "
        f"ids from {_SAMPLE_FILE}: " + "; ".join(sections)
    )


def test_sample_lists_carry_only_known_keys():
    """The spec and the summary script read exactly the three list keys;
    a fourth key is dead data. The dangerous shape is the near-miss a
    hand edit produces (``card-presets`` beside ``card-preset``): the
    contributor believes they extended coverage, the real list is
    unchanged, and only the membership arms' eventual failure — if the
    new entry is renderable — reveals it, with no error naming the
    inert key. This arm names it."""
    sample = _load_sample()
    comment_keys = {key for key in sample if key.startswith("//")}
    unknown = sorted(
        key for key in sample if key not in _SAMPLE_LIST_KEYS and key not in comment_keys
    )
    assert not unknown, (
        "smoke-sample.json carries key(s) nothing reads — the Playwright "
        "spec and scripts/render_smoke_summary.py iterate exactly the "
        f"{'/'.join(_SAMPLE_LIST_KEYS)} lists, so a fourth key is inert "
        "data (the near-miss shape: a list edited under a misspelled "
        "key silently adds no coverage). Move the ids into the matching "
        f"list in {_SAMPLE_FILE}, or delete the dead key: "
        + ", ".join(unknown)
    )


def test_sample_list_ids_are_strings():
    """The spec resolves each id by strict string equality against
    ``registry.json`` ids (``entry.id === id``), so a non-string list
    entry (a stray number, a JSON ``true``) never resolves and the
    Playwright suite fails at load time — after the 30-minute console
    build the render-smoke workflow pays for. Catching it here costs one
    comparison per entry and fails in the fast pytest suite instead."""
    sample = _load_sample()
    sections = []
    for key in _SAMPLE_LIST_KEYS:
        offenders = [
            repr(entry_id)
            for entry_id in (sample.get(key) or [])
            if not isinstance(entry_id, str)
        ]
        if offenders:
            sections.append(f"`{key}`: {', '.join(offenders)}")
    assert not sections, (
        "every render smoke sample id must be a string — the spec's "
        "resolveEntry compares ids by strict equality, so a non-string "
        "entry fails the Playwright run at load time (after the workflow "
        "builds the pinned console). Fix or remove the non-string ids in "
        f"{_SAMPLE_FILE}: " + "; ".join(sections)
    )
