/**
 * Shared types and constants for the CoreDNS status card.
 *
 * Extracted from index.tsx so the sort-option types can be reused by the
 * container component and its tests without pulling in the full component
 * (the `kubeflow_status`/`openkruise_status` `types.ts` shape).
 */

export type SortByOption = 'status' | 'name' | 'uptime'
export type SortTranslationKey =
  | 'common:common.status'
  | 'common:common.name'
  | 'cards:corednsStatus.uptime'

export const SORT_OPTIONS_KEYS: ReadonlyArray<{
  value: SortByOption
  labelKey: SortTranslationKey
}> = [
  { value: 'status', labelKey: 'common:common.status' },
  { value: 'name', labelKey: 'common:common.name' },
  { value: 'uptime', labelKey: 'cards:corednsStatus.uptime' },
]
