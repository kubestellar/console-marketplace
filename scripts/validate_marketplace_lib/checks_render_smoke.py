"""Render-smoke membership ratchet for the marketplace quality gate.

``e2e/console-render-smoke/smoke-sample.json`` is the only test that
live-renders a registry entry inside a real console build
(``console-render-smoke.yml``), and its membership is maintained by
hand. A PR that makes a preset render-smoke-eligible (registers its
``card_type`` in console via a pin bump, or drops a stale
``_placeholder`` flag) merges green with the sample silently skipping
it, and the miss surfaces only when someone re-runs the
cross-reference by hand — exactly how the four instances of the class
were found (#1013: 11 missed, #1064: 21 missed, #1136: 31 missed one
day after the gate proposal was filed, #1146: 2 missed one day after
the reconciliation PR merged). Two of the four causing PRs
(#1146) shipped their own regression tests for the placeholder half
while nothing gated the sample half.

This module closes the sample half as a ratchet, per the maintainer
decision on #1117 (2026-12-08): record the baseline now, fail only on
increases, warning-only for one release window then enforce. The
polarity follows the accepted homebrew-tap#816 ruling on the same
class shape (hand-maintained-list membership): mandatory-by-default
with an explicit, named exclusion as the escape hatch.

Scope: a ``card-preset`` registry entry is ELIGIBLE when its preset
file's ``card_type`` resolves in the golden console registry snapshot
(``tests/fixtures/console_registry_snapshot/expected.json``, pinned to
the same console commit ``.github/actions/checkout-console-pin``
checks out — the same source ``tests/test_ts_parsing_golden.py`` and
the ``#1136``/``#1146`` invariant tests use, so no new checkout
dependency) and the preset does not carry ``_placeholder: true``.
Eligible entries MUST be sampled; placeholder presets MUST NOT be
(sampled placeholders reintroduce the #1008 failure mode: they render
empty and fail the spec). An entry whose card type is not registered
anywhere (e.g. the marketplace-local ``kubeflow_status`` component)
is out of scope — the sample's own header assigns those to this
repo's vitest suite, and the ``#1093`` warning in
``check_card_type_existence`` already tracks the unimplemented
direction.

The check runs in every mode (static included) so the fast
``marketplace-quality.yml`` job gates it on preset-only PRs, which
``python-unit-tests.yml``'s path filters do not cover.
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone

# Fixed, committed paths — never user input.
SAMPLE_RELPATH = os.path.join("e2e", "console-render-smoke", "smoke-sample.json")
BASELINE_RELPATH = os.path.join(
    "e2e", "console-render-smoke", "smoke-ratchet.json"
)
SNAPSHOT_RELPATH = os.path.join(
    "tests", "fixtures", "console_registry_snapshot", "expected.json"
)

# Named exclusions: preset ids exempt from the mandatory-membership rule.
# An entry must name a tracking issue and carry a reason, so every opt-out
# is a diff line a reviewer can question (the #816 escape-hatch shape).
# Empty at the 2026-12-08 landing: the eligible-but-unsampled set the
# baseline records is empty, so nothing needs waiving.
RATCHET_EXCLUSIONS = {
    # "cncf-example": ("#NNNN", "reason the preset is not sampled"),
}

# ISO date the ratchet starts failing instead of warning (the "one
# release window" of the #1117 decision). The repository cuts no
# releases, so the window is measured from the gate's landing date:
# one release of the marketplace registry (a 30-day window, the same
# horizon check_registry_staleness uses for registry.json itself).
# Delete the warning arm and this constant together once the date
# passes — the gate then holds the floor with no waivers.
ENFORCE_FROM = "2027-01-09"


def _load_json(path):
    """Read a JSON file, returning ``(data, error_message)``.

    Mirrors ``ts_parsing.load_json``'s contract without importing it:
    the error message is prefixed with the path so a finding names the
    file to fix, and ``None`` data means the caller records it.
    """
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh), None
    except OSError as exc:
        return None, f"{path}: {exc}"
    except json.JSONDecodeError as exc:
        return None, f"{path}: invalid JSON ({exc})"


def _console_types(base, results):
    """Return console-registered card types from the golden snapshot.

    The snapshot is a committed fixture, so this never shells out or
    needs a console checkout. A missing or unreadable snapshot is a
    warning, not an error: the render-smoke eligibility arm skips
    visibly rather than failing a PR on a fixture it cannot read (the
    same degrade-not-crash convention ``get_all_console_card_types``
    uses for unreadable registry sources).
    """
    data, err = _load_json(os.path.join(base, SNAPSHOT_RELPATH))
    if err or not isinstance(data, dict):
        results.warn(
            "render-smoke-ratchet",
            f"golden console registry snapshot unreadable ({err}) — "
            f"membership ratchet cannot classify card types; see "
            f"{SNAPSHOT_RELPATH} and CONTRIBUTING.md § Bumping the "
            f"console pin",
        )
        return None
    types = set()
    for key in (
        "parse_card_registry",
        "parse_card_descriptors",
        "parse_sub_registry_categories",
    ):
        values = data.get(key, [])
        if isinstance(values, list):
            types.update(str(v) for v in values)
    return types


def _enforcement_active(today=None, enforce_from=None):
    """Whether the ratchet's enforcement date has arrived.

    ``today`` is injectable for tests; production reads the wall clock
    once. ``enforce_from`` defaults to this module's ``ENFORCE_FROM``
    but is resolved at call time (never captured in a default
    argument) so a test that rebinds the shim's re-exported copy — the
    same late-binding contract ``validate_marketplace.py``'s ``main()``
    gives every check callable — changes what the run actually reads.
    A malformed value is treated as not-yet-active so a typo degrades
    to the warning arm instead of crashing the gate.
    """
    if today is None:
        today = datetime.now(timezone.utc).date()
    if enforce_from is None:
        enforce_from = ENFORCE_FROM
    try:
        return today >= datetime.strptime(enforce_from, "%Y-%m-%d").date()
    except ValueError:
        return False


def check_render_smoke_membership(base, results, enforce_from=None,
                                   today=None):
    """Gate: eligible card-presets must be in the render-smoke sample.

    Ratchet semantics (#1117 decision): the committed baseline records
    the eligible-but-unsampled count at landing (zero); a run fails
    only when the count INCREASES past it, and only once the
    enforcement date passes — before that the same finding is a
    warning. Removing unsampled presets is always encouraged (lower
    the baseline in the same PR) and never fails.

    ``enforce_from`` and ``today`` are injectable for tests (the same
    shape ``check_duplication``'s ``run=`` parameter uses); production
    reads this module's ``ENFORCE_FROM`` and the wall clock. They are
    resolved at call time, never captured in a default argument, so a
    test that rebinds the shim's re-exported copy of ``ENFORCE_FROM``
    changes what the run actually reads.
    """
    if enforce_from is None:
        enforce_from = ENFORCE_FROM
    sample_path = os.path.join(base, SAMPLE_RELPATH)
    if not os.path.isfile(sample_path):
        # Synthetic/partial checkout: nothing to gate. A real checkout
        # always has the sample (the spec itself loads it); test
        # fixtures that build partial marketplaces do not, and a skip
        # must be visible rather than an error (same convention as
        # check_duplication and check_workflow_concurrency).
        results.note("render-smoke-ratchet",
                     f"{SAMPLE_RELPATH} not found — skipping")
        return
    sample_data, err = _load_json(sample_path)
    if err or not isinstance(sample_data, dict):
        # Present but unreadable: the spec would fail the same way at
        # load time, so this is the finding, not a skip.
        results.error(
            "render-smoke-ratchet",
            f"render-smoke sample unreadable ({err}) — the spec would "
            f"fail the same way at load time; fix the JSON first",
        )
        return
    sampled = sample_data.get("card-preset", [])
    if not isinstance(sampled, list):
        results.error(
            "render-smoke-ratchet",
            f"{SAMPLE_RELPATH}: 'card-preset' is not a list",
        )
        return
    sampled_ids = {str(i) for i in sampled}

    console_types = _console_types(base, results)
    if console_types is None:
        return

    # Registry entries, from the same loader render_smoke_summary uses.
    from .checks_schema import get_registry_entries

    registry_data, reg_err = _load_json(os.path.join(base, "registry.json"))
    if reg_err or not isinstance(registry_data, dict):
        # check_registry_consistency already reports registry.json
        # problems as errors; a second error here would duplicate them.
        return
    entries = get_registry_entries(registry_data)

    eligible_unsampled = []
    wrongly_sampled = []
    for entry in entries:
        if not isinstance(entry, dict) or entry.get("type") != "card-preset":
            continue
        entry_id = entry.get("id")
        if not isinstance(entry_id, str):
            continue
        if entry_id in RATCHET_EXCLUSIONS:
            issue, reason = RATCHET_EXCLUSIONS[entry_id]
            results.note(
                "render-smoke-ratchet",
                f"`{entry_id}` skips the membership ratchet ({issue}: "
                f"{reason})",
            )
            continue
        # Locate the preset payload the spec itself would render, using
        # the single per-type path mapping the registry checks share.
        preset_path = None
        for rel in (
            os.path.join("presets", f"{entry_id}.json"),
            os.path.join("card-presets", f"{entry_id}.json"),
        ):
            candidate = os.path.join(base, rel)
            if os.path.isfile(candidate):
                preset_path = candidate
                break
        if preset_path is None:
            # check_registry_consistency already errors on a registry
            # entry with no file; re-reporting it here would duplicate.
            continue
        preset, preset_err = _load_json(preset_path)
        if preset_err or not isinstance(preset, dict):
            # Same duplication rule: the schema arms own malformed
            # preset files.
            continue
        card_type = preset.get("card_type")
        if not isinstance(card_type, str) or not card_type:
            # Missing card_type is preset-schema's error to report.
            continue
        is_placeholder = preset.get("_placeholder") is True
        if is_placeholder:
            if entry_id in sampled_ids:
                wrongly_sampled.append(
                    f"`{entry_id}` carries `_placeholder: true` but is "
                    f"in the sample — it renders empty and fails the "
                    f"spec (#1008); remove it from {SAMPLE_RELPATH}"
                )
            continue
        if card_type in console_types and entry_id not in sampled_ids:
            eligible_unsampled.append(f"`{entry_id}` (card type `{card_type}`)")

    for finding in sorted(wrongly_sampled):
        results.error("render-smoke-ratchet", finding)

    baseline_path = os.path.join(base, BASELINE_RELPATH)
    baseline_data, baseline_err = _load_json(baseline_path)
    if baseline_err or not isinstance(baseline_data, dict):
        results.error(
            "render-smoke-ratchet",
            f"ratchet baseline unreadable ({baseline_err}) — commit "
            f"{{\"eligible_unsampled\": {len(eligible_unsampled)}}} to "
            f"{BASELINE_RELPATH} to record the current state",
        )
        return
    baseline = baseline_data.get("eligible_unsampled")
    if not isinstance(baseline, int) or baseline < 0:
        results.error(
            "render-smoke-ratchet",
            f"{BASELINE_RELPATH}: 'eligible_unsampled' must be a "
            f"non-negative integer, got {json.dumps(baseline)}",
        )
        return

    if not eligible_unsampled and not wrongly_sampled:
        results.ok(
            "render-smoke-ratchet",
            f"every render-smoke-eligible card-preset is sampled "
            f"({len(sampled_ids)} sampled, baseline {baseline})",
        )
        return

    if len(eligible_unsampled) > baseline:
        message = (
            f"{len(eligible_unsampled)} render-smoke-eligible "
            f"card-preset(s) missing from {SAMPLE_RELPATH} "
            f"(baseline {baseline}): "
            + "; ".join(sorted(eligible_unsampled))
            + " — add them to the sample's 'card-preset' list so the "
            f"render smoke workflow live-renders them, or record a "
            f"named exclusion in checks_render_smoke.py; lower "
            f"\"eligible_unsampled\" in {BASELINE_RELPATH} when the "
            f"count drops"
        )
        if _enforcement_active(today=today, enforce_from=enforce_from):
            results.error("render-smoke-ratchet", message)
        else:
            results.warn(
                "render-smoke-ratchet",
                message
                + f" (warning-only until {enforce_from} per the #1117 "
                f"ratchet decision, then it fails the gate)",
            )
    elif eligible_unsampled:
        # At or below the baseline: within the recorded window, but the
        # debt stays visible so the next reconciliation PR lowers the
        # baseline instead of the count silently resetting.
        results.note(
            "render-smoke-ratchet",
            f"{len(eligible_unsampled)} eligible card-preset(s) "
            f"unsampled, at or below baseline {baseline}: "
            + "; ".join(sorted(eligible_unsampled))
            + f" — reconcile and lower \"eligible_unsampled\" in "
            f"{BASELINE_RELPATH} in the same PR",
        )
