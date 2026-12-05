"""Cross-file consistency checks for the console pin SHA (issue #1114).

The commit that CI sparse-checkouts ``kubestellar/console`` at is recorded
in THREE places that must agree:

1. ``.github/actions/checkout-console-pin/action.yml`` — the ``ref:`` on
   the ``actions/checkout`` step inside the composite action. This is the
   value every workflow (``ts-unit-tests.yml``, ``marketplace-quality.yml``,
   ``marketplace-auto-qa.yml``, ``console-render-smoke.yml``,
   ``console-registry-drift.yml``) actually checks out, ever since the pin
   was centralized there.
2. ``tests/fixtures/console_registry_snapshot/expected.json`` — the
   ``console_pin`` provenance marker of the golden snapshot that
   ``tests/test_ts_parsing_golden.py`` pins ``ts_parsing.py``'s regex
   behaviour against.
3. ``tests/fixtures/console_registry_snapshot/README.md`` — the same SHA in
   a fenced code block, as the human-facing provenance and the anchor of
   the regeneration procedure.

Nothing else asserts these agree. ``test_ts_parsing_golden.py`` reads only
``expected.json`` and the snapshot files, never ``action.yml``, so a pin
bump that updates the action but forgets the snapshot leaves the golden
suite green against a stale snapshot while CI checks out the new pin — the
snapshot silently stops pinning anything real, and the drift first surfaces
as a spurious "card type not found in console registry" failure on an
unrelated PR (#953's failure mode).

Written in the same style as ``test_registry_repo_consistency.py``: pure
stdlib, discrete tests over the committed files, failure messages that name
the fix procedure rather than just the mismatch.
"""
from __future__ import annotations

import json
import re
import unittest

from tests.repo_paths import REPO_ROOT

ACTION_YML = (
    REPO_ROOT / ".github" / "actions" / "checkout-console-pin" / "action.yml"
)
SNAPSHOT_DIR = REPO_ROOT / "tests" / "fixtures" / "console_registry_snapshot"
EXPECTED_JSON = SNAPSHOT_DIR / "expected.json"
SNAPSHOT_README = SNAPSHOT_DIR / "README.md"

# A full 40-hex-digit commit SHA.
_SHA_RE = re.compile(r"\b([0-9a-f]{40})\b")

# The composite action pins console via `ref: <sha>  # bump: ...` on the
# actions/checkout step. Match the ref value, not the trailing comment.
_ACTION_REF_RE = re.compile(r"^\s*ref:\s*([0-9a-f]{40})\s*#", re.MULTILINE)


def _action_pin() -> str:
    """Return the console pin SHA recorded in the composite action."""
    text = ACTION_YML.read_text(encoding="utf-8")
    match = _ACTION_REF_RE.search(text)
    if match is None:
        raise AssertionError(
            f"{ACTION_YML.relative_to(REPO_ROOT)} no longer carries a "
            "`ref: <40-hex-sha>` line on its actions/checkout step. The "
            "console pin moved; update this test alongside wherever the "
            "pin now lives."
        )
    return match.group(1)


def _expected_json_pin() -> str:
    """Return the console_pin provenance marker in expected.json."""
    data = json.loads(EXPECTED_JSON.read_text(encoding="utf-8"))
    pin = data.get("console_pin")
    if not pin:
        raise AssertionError(
            f"{EXPECTED_JSON.relative_to(REPO_ROOT)} has no 'console_pin' "
            "key. The golden snapshot lost its provenance marker; restore "
            "it with the SHA the snapshot was regenerated at."
        )
    return pin


def _readme_pin() -> str:
    """Return the SHA in the snapshot README's provenance code block."""
    text = SNAPSHOT_README.read_text(encoding="utf-8")
    shas = _SHA_RE.findall(text)
    if not shas:
        raise AssertionError(
            f"{SNAPSHOT_README.relative_to(REPO_ROOT)} no longer records "
            "the console pin SHA in its provenance code block. The "
            "regeneration procedure lost its anchor; restore the SHA block."
        )
    if len(set(shas)) > 1:
        raise AssertionError(
            f"{SNAPSHOT_README.relative_to(REPO_ROOT)} records multiple "
            f"distinct SHAs ({sorted(set(shas))}); the provenance block is "
            "internally inconsistent."
        )
    return shas[0]


class TestConsolePinConsistency(unittest.TestCase):
    """The console pin SHA must agree across all three of its sites."""

    def test_action_yaml_carries_a_pin(self):
        # Guard the guard: the composite action must still pin console at a
        # full commit SHA (not a branch name), or every consumer silently
        # tracks a moving ref.
        self.assertRegex(_action_pin(), r"^[0-9a-f]{40}$")

    def test_expected_json_pin_matches_action_yaml(self):
        self.assertEqual(
            _expected_json_pin(),
            _action_pin(),
            "tests/fixtures/console_registry_snapshot/expected.json's "
            "'console_pin' does not match the ref pinned in "
            ".github/actions/checkout-console-pin/action.yml. The golden "
            "snapshot is stale: regenerate it per the snapshot README "
            "('Regenerating' section) together with the action.yml ref "
            "bump, in the same PR.",
        )

    def test_snapshot_readme_pin_matches_action_yaml(self):
        self.assertEqual(
            _readme_pin(),
            _action_pin(),
            "tests/fixtures/console_registry_snapshot/README.md's "
            "provenance SHA does not match the ref pinned in "
            ".github/actions/checkout-console-pin/action.yml. Update the "
            "README's code block in the same PR as the pin bump (see "
            "CONTRIBUTING.md § Bumping the console pin).",
        )

    def test_all_three_sites_agree(self):
        # The summary invariant, so a failure here reads as one headline
        # rather than requiring the reader to correlate two pairwise
        # failures to notice all three diverged.
        pins = {
            "action.yml ref": _action_pin(),
            "expected.json console_pin": _expected_json_pin(),
            "snapshot README": _readme_pin(),
        }
        self.assertEqual(
            len(set(pins.values())),
            1,
            f"the console pin SHA disagrees across its sites: {pins}. "
            "Bump all three together per CONTRIBUTING.md § Bumping the "
            "console pin (action.yml ref, then regenerate the snapshot and "
            "its expected.json/README provenance).",
        )


if __name__ == "__main__":
    unittest.main()
