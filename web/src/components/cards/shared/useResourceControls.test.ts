/**
 * Direct unit tests for the shared `useResourceControls` hook
 * (landed with the #1079 controls-parity adoption, PR #1327), pinning the
 * `ResourceControlsBindings` contract every adopting card relies on:
 * the filters slice passes through verbatim, the sort options are mapped
 * through the card's `t` function, and the header's `string` select feeds
 * narrow `SortByOption` values back through the `as SortByOption` bridge
 * at exactly one point.
 *
 * Until this file, the hook had no direct test: the six card suites
 * exercise it only through each card's rendered output, so a hook-level
 * regression (a dropped pass-through field, a sort option mapped through
 * the wrong key) would have to be caught one card at a time.
 */
import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { useResourceControls } from './useResourceControls'
import type { CardControlsSlice } from './useResourceControls'

type SortByOption = 'status' | 'name' | 'uptime'

const SORT_OPTIONS_KEYS: ReadonlyArray<{
  value: SortByOption
  labelKey: string
}> = [
  { value: 'status', labelKey: 'common:common.status' },
  { value: 'name', labelKey: 'common:common.name' },
  { value: 'uptime', labelKey: 'cards:example.uptime' },
]

/** The `useCardShell().card` slice shape the hook consumes (see the
 * `CardControlsSlice` docstring: `Pick<useCardData, 'itemsPerPage' |
 * 'setItemsPerPage'>` plus the `filters` and `sorting` sub-objects). */
function makeCardSlice(
  overrides: Partial<CardControlsSlice<SortByOption>> = {},
): CardControlsSlice<SortByOption> {
  return {
    itemsPerPage: 10,
    setItemsPerPage: vi.fn(),
    filters: {
      localClusterFilter: ['cluster-a'],
      toggleClusterFilter: vi.fn(),
      clearClusterFilter: vi.fn(),
      availableClusters: ['cluster-a', 'cluster-b'],
      showClusterFilter: false,
      setShowClusterFilter: vi.fn(),
      clusterFilterRef: { current: null },
    },
    sorting: {
      sortBy: 'status',
      setSortBy: vi.fn(),
      sortDirection: 'asc',
      setSortDirection: vi.fn(),
    },
    ...overrides,
  }
}

describe('useResourceControls', () => {
  it('maps each sort option through the t function by its label key', () => {
    const t = vi.fn((key: string) => `translated:${key}`)

    const { result } = renderHook(() =>
      useResourceControls(makeCardSlice(), SORT_OPTIONS_KEYS, t),
    )

    expect(result.current.sortOptions).toEqual([
      { value: 'status', label: 'translated:common:common.status' },
      { value: 'name', label: 'translated:common:common.name' },
      { value: 'uptime', label: 'translated:cards:example.uptime' },
    ])
  })

  it('passes the filters slice through to the bindings untouched', () => {
    const card = makeCardSlice()

    const { result } = renderHook(() =>
      useResourceControls(card, SORT_OPTIONS_KEYS, (key: string) => key),
    )

    expect(result.current.localClusterFilter).toBe(card.filters.localClusterFilter)
    expect(result.current.availableClusters).toBe(card.filters.availableClusters)
    expect(result.current.toggleClusterFilter).toBe(card.filters.toggleClusterFilter)
    expect(result.current.clearClusterFilter).toBe(card.filters.clearClusterFilter)
    expect(result.current.showClusterFilter).toBe(card.filters.showClusterFilter)
    expect(result.current.setShowClusterFilter).toBe(card.filters.setShowClusterFilter)
    expect(result.current.clusterFilterRef).toBe(card.filters.clusterFilterRef)
  })

  it('carries the page-size and sorting state onto the bindings', () => {
    const card = makeCardSlice({
      itemsPerPage: 25,
      sorting: {
        sortBy: 'name',
        setSortBy: vi.fn(),
        sortDirection: 'desc',
        setSortDirection: vi.fn(),
      },
    })

    const { result } = renderHook(() =>
      useResourceControls(card, SORT_OPTIONS_KEYS, (key: string) => key),
    )

    expect(result.current.itemsPerPage).toBe(25)
    expect(result.current.setItemsPerPage).toBe(card.setItemsPerPage)
    expect(result.current.sortBy).toBe('name')
    expect(result.current.sortDirection).toBe('desc')
    expect(result.current.setSortDirection).toBe(card.sorting.setSortDirection)
  })

  it('routes the header select changes through the card setSortBy', () => {
    const setSortBy = vi.fn()
    const card = makeCardSlice({
      sorting: {
        sortBy: 'status',
        setSortBy,
        sortDirection: 'asc',
        setSortDirection: vi.fn(),
      },
    })

    const { result } = renderHook(() =>
      useResourceControls(card, SORT_OPTIONS_KEYS, (key: string) => key),
    )

    // The header's select is a plain `string` control; the hook is the one
    // point its values cross back into the card's narrow SortByOption union.
    result.current.onSortChange('uptime')
    expect(setSortBy).toHaveBeenCalledWith('uptime')
    expect(setSortBy).toHaveBeenCalledTimes(1)
  })

  it('reuses one sortOptions identity across renders for the same inputs', () => {
    // sortOptions is the only useMemo in the hook; a new array per render
    // would re-mount the header's select options on every card state change.
    // The identity holds while the deps hold, so keep the same t reference
    // across renders (a card's t from useTranslation is referentially stable
    // per language; an inline arrow would invalidate the memo each render).
    const stableT = (key: string) => key
    const { result, rerender } = renderHook(() =>
      useResourceControls(makeCardSlice(), SORT_OPTIONS_KEYS, stableT),
    )

    const first = result.current.sortOptions
    rerender()
    expect(result.current.sortOptions).toBe(first)
  })
})
