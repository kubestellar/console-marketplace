# Session: scanner/registry-docstrings-1435 (issue #1435)

- Doc-only fix, no behavior change: the single-sha module docstring claimed
  "77/77 entries pin to a single SHA (no main-tracking entries)" and doubled
  as a "regression guard against reintroducing the mixed sha+main state";
  the entry-invariants comment enumerated cncf-prometheus/cncf-kubescape/
  cncf-keda as the main-tracking set. Both name a registry state that ended
  2026-12-13: those three were re-pinned (4759bb92) and the actual dwell set
  is gpu-reservations + nodes-overview.
- Re-spelled both sites per the issue's recommendation: the dwell window is
  the documented submission steady-state, the mixed state is not a
  regression the test guards (it is green in it), and the current set is
  named once as "(today: ...)" with an explicit pointer to read the
  registry, not the comment.
- Deliberately did NOT re-hardcode a count (the issue's "77 entries" had
  already drifted to 79 by the time of this fix: 77 SHA + 2 main).
- The cncf-* names in tests/test_smoke_sample_completeness.py are the full
  preset id list, not pin-state claims; left alone.
- This is the re-spelling fallback the declined #1283 named for instances
  without an incident; no gate proposal.
