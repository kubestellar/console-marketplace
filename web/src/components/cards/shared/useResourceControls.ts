import { useMemo, type Ref } from 'react'
import type { CardLimit } from '../../../lib/cards/CardComponents'
import type { useCardData } from '../../../lib/cards/cardHooks'

/**
 * The `useCardShell().card` slice, narrowed to what the shared
 * `ResourceControlsHeader` consumes. Generic over the card's own sort-key
 * union (`SortByOption`) so a card whose `setSortBy` accepts a narrow union
 * still satisfies the slice; the wrapper widens values back through
 * `onSortChange` at the single point the header's `string` select feeds them.
 */
export type CardControlsSlice<SortByOption extends string = string> = Pick<
  ReturnType<typeof useCardData<Record<string, unknown>, SortByOption>>,
  'itemsPerPage' | 'setItemsPerPage'
> & {
  filters: {
    localClusterFilter: string[]
    toggleClusterFilter: (cluster: string) => void
    clearClusterFilter: () => void
    availableClusters: string[]
    showClusterFilter: boolean
    setShowClusterFilter: (open: boolean) => void
    clusterFilterRef: Ref<HTMLDivElement>
  }
  sorting: {
    sortBy: SortByOption
    setSortBy: (field: SortByOption) => void
    sortDirection: 'asc' | 'desc'
    setSortDirection: (direction: 'asc' | 'desc') => void
  }
}

/** Props `ResourceControlsHeader` takes, derived from the slice above. */
export interface ResourceControlsBindings {
  localClusterFilter: string[]
  availableClusters: string[]
  toggleClusterFilter: (cluster: string) => void
  clearClusterFilter: () => void
  showClusterFilter: boolean
  setShowClusterFilter: (open: boolean) => void
  clusterFilterRef?: Ref<HTMLDivElement>
  itemsPerPage: CardLimit
  setItemsPerPage: (limit: CardLimit) => void
  sortBy: string
  sortOptions: Array<{ value: string; label: string }>
  onSortChange: (value: string) => void
  sortDirection: 'asc' | 'desc'
  setSortDirection: (direction: 'asc' | 'desc') => void
}

/**
 * Derives the `ResourceControlsHeader` prop bundle from the card hook's
 * `card` slice plus the card's declared sort options, the one part that is
 * each card's own data (`SORT_OPTIONS_KEYS` + its `t` function).
 *
 * Every card that adopts the shared header wires the same ~14 props from
 * the same three `card` sub-objects; before this hook each adoption site
 * repeated that wiring verbatim, which the jscpd ratchet counts as new
 * clones. The header's select is a plain `string` control, so the card's
 * narrow `SortByOption` values cross through one `as SortByOption` cast
 * here, the same bridge every pre-existing adoption site carried inline.
 */
export function useResourceControls<
  SortByOption extends string,
  Card extends CardControlsSlice<SortByOption>,
>(
  card: Card,
  sortOptionsKeys: ReadonlyArray<{ value: SortByOption; labelKey: string }>,
  t: (key: string) => string,
): ResourceControlsBindings {
  const sortOptions = useMemo(
    () =>
      sortOptionsKeys.map(opt => ({
        value: opt.value,
        label: String(t(opt.labelKey)),
      })),
    [sortOptionsKeys, t],
  )

  return {
    ...card.filters,
    itemsPerPage: card.itemsPerPage,
    setItemsPerPage: card.setItemsPerPage,
    sortBy: card.sorting.sortBy,
    sortOptions,
    onSortChange: value => card.sorting.setSortBy(value as SortByOption),
    sortDirection: card.sorting.sortDirection,
    setSortDirection: card.sorting.setSortDirection,
  }
}
