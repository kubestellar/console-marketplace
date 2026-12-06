"""Console-installer integrity contract for registry.json entries.

Console's marketplace installer (``web/src/hooks/useMarketplace/actions.ts``
in kubestellar/console) requires every registry entry to carry a ``sha256``
field: a missing or blank one throws ``MissingIntegrityError`` before the
download starts, and the downloaded payload is verified against it after
the fetch (console #16844, closing console #16662). That contract went live
in June 2026, but the marketplace registry never adopted the field — all
77 entries shipped without it, so every install click in production console
failed with "Failed to install" while every marketplace gate stayed green:
the render-smoke spec seeds post-install state directly (localStorage plus
the ``kc-add-card-from-marketplace`` event) instead of driving
``installItem()``, and console's e2e mock registry carries no ``sha256``
either.

``check_registry_sha256`` (checks_schema.py) enforces the producer half of
that contract at PR time. This module pins its behaviour:

  * an entry without ``sha256`` errors;
  * a malformed (non-64-hex) digest errors;
  * a digest that does not match the working-tree file errors;
  * a correct digest passes and is counted in the OK line;
  * a malformed ``downloadUrl`` defers to ``check_registry_consistency``
    instead of crashing here;
  * the live tree satisfies the contract (77/77 in the OK line).
"""
from __future__ import annotations

import hashlib
import json
import os
import sys

import pytest

from tests.conftest import load_validate_marketplace
from tests.repo_paths import REGISTRY_PATH, REPO_ROOT

_mod = load_validate_marketplace()

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
from validate_marketplace_lib import checks_schema as _lib

check_registry_sha256 = _mod.check_registry_sha256
Results = _mod.Results

PIN = "56de485a64b85316429ad5d82db018a12c1df2fd"
PRESET_BODY = json.dumps(
    {"format": "kc-card-preset-v1", "card_type": "pods", "title": "Pods"}
)
PRESET_SHA = hashlib.sha256(PRESET_BODY.encode()).hexdigest()


def _pinned_url(rel):
    return (f"https://raw.githubusercontent.com/kubestellar/"
            f"console-marketplace/{PIN}/{rel}")


def _make_base(tmp_path, entries, tree_files=None):
    """Write a registry.json plus working-tree files into a temp marketplace."""
    base = tmp_path / "marketplace"
    base.mkdir()
    registry = {"items": [], "presets": entries,
                "updatedAt": "2026-01-01T00:00:00Z"}
    (base / "registry.json").write_text(json.dumps(registry))
    for rel, content in (tree_files or {}).items():
        p = base / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content)
    return base


def _entry(**overrides):
    entry = {
        "id": "sample-preset",
        "name": "Sample",
        "description": "A sample entry.",
        "author": "kubestellar",
        "version": "1.0.0",
        "downloadUrl": _pinned_url("card-presets/sample-preset.json"),
        "sha256": PRESET_SHA,
        "tags": ["sample"],
        "cardCount": 1,
        "type": "card-preset",
    }
    entry.update(overrides)
    return entry


def _run(base):
    results = Results()
    check_registry_sha256(str(base), results)
    return results


def test_entry_with_correct_hash_passes(tmp_path):
    base = _make_base(
        tmp_path,
        [_entry()],
        tree_files={"card-presets/sample-preset.json": PRESET_BODY},
    )
    results = _run(base)
    assert results.errors == []
    assert any(
        cat == "registry-sha256" and "1 registry entries" in msg
        for cat, msg in results.passes
    ), results.passes


def test_entry_without_sha256_errors(tmp_path):
    # Console rejects the install client-side (MissingIntegrityError) when
    # the field is absent — this is the exact production break the check
    # exists to catch.
    base = _make_base(
        tmp_path,
        [_entry(sha256=None)],
        tree_files={"card-presets/sample-preset.json": PRESET_BODY},
    )
    base_reg = json.loads((base / "registry.json").read_text())
    del base_reg["presets"][0]["sha256"]
    (base / "registry.json").write_text(json.dumps(base_reg))
    results = _run(base)
    assert [cat for cat, _ in results.errors] == ["registry-sha256"]
    assert "missing or malformed sha256" in results.errors[0][1]


def test_entry_with_malformed_hash_errors(tmp_path):
    base = _make_base(
        tmp_path,
        [_entry(sha256="not-a-hash")],
        tree_files={"card-presets/sample-preset.json": PRESET_BODY},
    )
    results = _run(base)
    assert [cat for cat, _ in results.errors] == ["registry-sha256"]
    assert "missing or malformed sha256" in results.errors[0][1]


def test_entry_with_uppercase_hash_errors(tmp_path):
    # verifyIntegrity lowercases before comparing, but the registry is the
    # producer contract: keep the committed shape canonical lowercase hex.
    base = _make_base(
        tmp_path,
        [_entry(sha256=PRESET_SHA.upper())],
        tree_files={"card-presets/sample-preset.json": PRESET_BODY},
    )
    results = _run(base)
    assert [cat for cat, _ in results.errors] == ["registry-sha256"]


def test_entry_with_wrong_hash_errors(tmp_path):
    base = _make_base(
        tmp_path,
        [_entry(sha256="0" * 64)],
        tree_files={"card-presets/sample-preset.json": PRESET_BODY},
    )
    results = _run(base)
    assert [cat for cat, _ in results.errors] == ["registry-sha256"]
    assert "does not match the working-tree file" in results.errors[0][1]


def test_malformed_download_url_does_not_crash(tmp_path):
    # A downloadUrl the path extractor cannot parse is
    # check_registry_consistency's error; the sha256 check must defer
    # (still require the field) without raising and without an OK line
    # (nothing was hashed).
    base = _make_base(tmp_path, [_entry(downloadUrl="https://example.com/x")])
    results = _run(base)
    assert results.errors == []
    assert not any(cat == "registry-sha256" for cat, _ in results.passes)


def test_missing_tree_file_defers_to_registry_consistency(tmp_path):
    # The file-existence error belongs to check_registry_consistency;
    # a present-and-shaped sha256 must not double-report here.
    base = _make_base(tmp_path, [_entry()], tree_files={})
    results = _run(base)
    assert results.errors == []


def test_live_registry_satisfies_console_contract():
    """The real tree: every entry carries a sha256 matching its pinned file.

    This is the red-first guard for the production break — before the
    registry carried the field, this failed with 77 errors.
    """
    registry = json.loads(REGISTRY_PATH.read_text())
    entries = registry.get("items", []) + registry.get("presets", [])
    assert entries, "registry.json has no entries"

    bad = []
    for entry in entries:
        digest = entry.get("sha256")
        if not isinstance(digest, str) or len(digest) != 64:
            bad.append((entry.get("id"), "missing-or-malformed"))
            continue
        url = entry.get("downloadUrl", "")
        rel = url.split("/console-marketplace/")[1]
        rel = rel.split("/", 1)[1]  # drop the ref segment
        path = REPO_ROOT / rel
        if not path.is_file():
            bad.append((entry.get("id"), "file-missing"))
            continue
        actual = hashlib.sha256(path.read_bytes()).hexdigest()
        if actual != digest:
            bad.append((entry.get("id"), "hash-mismatch"))
    assert not bad, f"entries failing console's installer contract: {bad}"

    # And the gate reports the same verdict over the live tree.
    results = Results()
    check_registry_sha256(str(REPO_ROOT), results)
    assert results.errors == []
    ok = [msg for cat, msg in results.passes if cat == "registry-sha256"]
    assert ok and f"{len(entries)} registry entries" in ok[0], results.passes


def test_malformed_registry_json_returns_silently(tmp_path):
    # An unparseable registry.json is check_json_syntax's error; this
    # check stays quiet rather than crashing.
    base = tmp_path / "mp"
    base.mkdir()
    (base / "registry.json").write_text("{not json")
    results = Results()
    check_registry_sha256(str(base), results)
    assert results.errors == []
    assert results.passes == []


def test_cli_static_mode_runs_the_check(tmp_path):
    """The PR gate (static mode) must run the check, not only the nightly."""
    base = _make_base(
        tmp_path,
        [_entry(sha256="0" * 64)],
        tree_files={"card-presets/sample-preset.json": PRESET_BODY},
    )
    sys.argv = ["validate-marketplace", "--mode", "static",
                "--marketplace-path", str(base)]
    with pytest.raises(SystemExit) as exc:
        _mod.main()
    assert exc.value.code != 0
