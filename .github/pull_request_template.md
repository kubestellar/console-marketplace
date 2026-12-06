> **Adding or changing a card preset, card family, dashboard, or theme?** Read
> [`CONTRIBUTING.md`](CONTRIBUTING.md#preset-review-rubric) first — the
> [preset review rubric](CONTRIBUTING.md#preset-review-rubric) is the review
> checklist your PR will be measured against (card type, live fetcher or
> written rationale, demo-data parity, controls parity, i18n keys, screenshot).

### 📌 Fixes

Fixes #<issue-number> (Use "Fixes", "Closes", or "Resolves" for automatic closing)

---

### 📝 Summary of Changes

- Short description of what was changed

---

### Rubric self-check

<!-- Only the rows that apply to your change; a metadata-only edit needs rows 1 and 5. Full list: CONTRIBUTING.md#preset-review-rubric -->

- [ ] **Card type is real** — `card_type` exists in console's `card-registry-manifest.json`
- [ ] **Live fetcher or written static rationale** — a new card family ships `use*Status.ts` beside `demoData.ts`; a preset-only entry states why in this PR body
- [ ] **Demo data parity** — `demoData.ts` parses to the same shape the fetcher returns
- [ ] **Controls parity** — row-listing cards use `ResourceControlsHeader` (or `CardControlsHeader`/`CardControlsRow`), or carry an `UNIFIED_CONTROLS_SKIP` entry with a tracking issue and reason
- [ ] **i18n keys** — user-visible strings go through `t()` with keys in `web/src/locales/en/cards.json`
- [ ] **Screenshot** — the PR body shows the card/dashboard/theme rendering

---

### Local validation

<!-- CI runs the quality gate on every PR; catching issues locally first is faster. -->

- [ ] `python3 scripts/validate_marketplace.py --mode static` passes locally

---

### Sign-off

- [ ] I have signed my commits (DCO — `git commit -s`)
