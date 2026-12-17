# Session: scanner/dash-installability-1434 (issue #1434)

- Gap: `check_installability` (scripts/validate_marketplace_lib/url_safety.py)
  resolved payload `card_type`s only for `type: card-preset` entries; the five
  `type: dashboard` entries got only non-emptiness checks, so a console
  card-type removal/rename degraded a dashboard into empty cards with every
  gate green.
- Fix: a `_check_dashboard_installability` arm reusing the check's existing
  machinery - SHA-pinned dashboards fetched through the shared
  `_fetch_installability_payload` helper (factored out of the preset loop to
  stay at the jscpd 10-clone baseline), `main`-tracking ones resolved against
  the working-tree `dashboards/<id>/dashboard.json` (the file `main` serves
  and the next re-pin hashes), so the submission-to-re-pin dwell window stays
  checked without a fetch.
- Red-first: a ghost-card_type dashboard payload produced zero installability
  findings on the original module; the fixed module errors with
  "cards[0] card_type 'ghost_card' not found in console card registry".
- Real-registry sanity: all 5 dashboards resolve against console's live
  361-type manifest; summary line reads "72 card-preset payloads and 5
  dashboard payloads verified installable".
- Local gates: 1086 pytest + 1 xfailed, 100% coverage over
  scripts/validate_marketplace_lib, 387 node drift assertions, both shell
  suites, jscpd ratchet at baseline 10, static mode 103 passed.
