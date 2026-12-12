/**
 * Shared types and constants for the Notary status card.
 *
 * Extracted from index.tsx so the sort-option types can be reused by the
 * container component and its tests without pulling in the full component
 * (the `kubeflow_status`/`openkruise_status` `types.ts` shape).
 */

export type SortByOption = 'cluster' | 'signedImages'
export type SortTranslationKey =
  | 'common:common.cluster'
  | 'cards:notaryStatus.signed'

export const SORT_OPTIONS_KEYS: ReadonlyArray<{
  value: SortByOption
  labelKey: SortTranslationKey
}> = [
  { value: 'cluster', labelKey: 'common:common.cluster' },
  { value: 'signedImages', labelKey: 'cards:notaryStatus.signed' },
]
