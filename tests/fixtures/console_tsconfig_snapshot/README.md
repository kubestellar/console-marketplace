# Console tsconfig golden snapshot

This `tsconfig.json` is a verbatim copy of `kubestellar/console`'s
`web/tsconfig.json` at the commit pinned in
`.github/actions/checkout-console-pin/action.yml`:

```
d363e2a81a14610ed818b5cb2b16ca82c9be7d3d
```

## Why this exists

See [kubestellar/console-marketplace#1429](https://github.com/kubestellar/console-marketplace/issues/1429):
`tsconfig.marketplace.json` is a self-contained copy of console's
`web/tsconfig.json` `compilerOptions` (its header comment says "Keep in sync
with console's web/tsconfig.json if its compilerOptions change"), but
nothing enforced that contract: the typecheck CI job runs `tsc --noEmit`
against the marketplace copy without ever comparing the two, and the
pytest job that runs the `tests/**/*.test.mjs` drift suites has no console
checkout at all. So a console strictness change (a new `noImplicit*` flag,
a `target`/`lib` bump) lands in console's build and silently does NOT land
here - the same hand-synced-cross-repo-copy drift class as #991.

This snapshot is the repo's established pattern for exactly this problem
(the registry snapshot, `tests/fixtures/console_registry_snapshot/`,
established for #953): pin the cross-repo source at the shared pin SHA and
let a drift suite compare the copy against it, so both directions fail:

- a console option change lands in console, the pin is bumped, the
  snapshot regenerated, and the marketplace copy still carries the old
  value -> `tests/tsconfig-compiler-options-drift.test.mjs` fails naming
  the key;
- the marketplace copy is edited by hand with no console change ->
  the same suite fails, so the copy cannot silently fork from the pinned
  source.

## Regenerating

Only regenerate this snapshot when intentionally re-pinning to a newer
console commit (i.e. together with a bump of
`.github/actions/checkout-console-pin/action.yml`'s `ref`). Regenerating it
for any other reason defeats its purpose as a pinned baseline.

```bash
# from the repo root, with a local checkout of console at the new pin:
git -C /path/to/console show <new-pin-sha>:web/tsconfig.json \
   > tests/fixtures/console_tsconfig_snapshot/tsconfig.json
```

Then update the pin SHA in this README and in
`tests/tsconfig-compiler-options-drift.test.mjs`'s pin-consistency arm, and
update `tsconfig.marketplace.json`'s `compilerOptions` to match the new
snapshot (the structural keys the allowlist names - `typeRoots` added,
`paths` absent - stay excluded), all in the same PR.
