/**
 * Direct unit tests for the shared `ResourceControlsHeader` wrapper
 * (extracted from KubeflowStatus/OpenKruiseStatus in PR #1010), pinning the
 * prop-name translation between the card-hook field names and the
 * `CardControlsHeader` contract: selectedClusterCount/totalClusterCount
 * derive from the filter arrays, the clusterFilter object wires
 * onToggle/onClear to the hook's setters with minClusters: 1, cardControls
 * carries limit/sort state plus the change callbacks, and the caller's
 * clusterFilterRef becomes the dropdown's containerRef.
 *
 * Until this file, the wrapper had no direct test of its own: the card
 * suites render it with `CardControlsHeader` stubbed out, so a dropped
 * pass-through field (or a swapped onToggle/onClear wiring) could only be
 * caught indirectly, through a card-level assertion. The stub below
 * captures its props into a variable rather than a data attribute because
 * several of the interesting props are functions, which `JSON.stringify`
 * would drop.
 */
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'

import type { CardClusterFilterProps, CardControlsProps } from '../../../lib/cards/CardComponents'
import { ResourceControlsHeader } from './ResourceControlsHeader'

let capturedProps: {
  selectedClusterCount: number
  totalClusterCount: number
  clusterFilter: CardClusterFilterProps
  cardControls: CardControlsProps
} | null = null

vi.mock('../../../lib/cards/CardComponents', () => ({
  CardControlsHeader: (props: {
    selectedClusterCount: number
    totalClusterCount: number
    clusterFilter: CardClusterFilterProps
    cardControls: CardControlsProps
  }) => {
    capturedProps = props
    return <div data-testid="controls-header-stub" />
  },
}))

import { ResourceControlsHeader as _typeImport } from './ResourceControlsHeader'

const toggleClusterFilter = vi.fn()
const clearClusterFilter = vi.fn()
const setItemsPerPage = vi.fn()
const onSortChange = vi.fn()
const setSortDirection = vi.fn()

function makeProps(overrides: Record<string, unknown> = {}) {
  return {
    localClusterFilter: ['cluster-a', 'cluster-b'],
    availableClusters: ['cluster-a', 'cluster-b', 'cluster-c'],
    toggleClusterFilter,
    clearClusterFilter,
    showClusterFilter: true,
    setShowClusterFilter: vi.fn(),
    itemsPerPage: 10,
    setItemsPerPage,
    sortBy: 'status',
    sortOptions: [{ value: 'status', label: 'Status' }],
    onSortChange,
    sortDirection: 'asc',
    setSortDirection,
    ...overrides,
  }
}

function renderAndCapture(overrides: Record<string, unknown> = {}) {
  capturedProps = null
  render(<ResourceControlsHeader {...makeProps(overrides)} />)
  expect(capturedProps).not.toBeNull()
  return capturedProps!
}

describe('ResourceControlsHeader', () => {
  it('derives the cluster counts from the filter arrays', () => {
    const received = renderAndCapture()

    expect(received.selectedClusterCount).toBe(2)
    expect(received.totalClusterCount).toBe(3)
  })

  it('wires the clusterFilter object to the hook field names', () => {
    const received = renderAndCapture()

    expect(received.clusterFilter).toMatchObject({
      availableClusters: ['cluster-a', 'cluster-b', 'cluster-c'],
      selectedClusters: ['cluster-a', 'cluster-b'],
      isOpen: true,
      minClusters: 1,
    })
  })

  it('routes onToggle/onClear at the hook toggle/clear callbacks', () => {
    // The pre-extraction markup wired onToggle at toggleClusterFilter and
    // onClear at clearClusterFilter; a swap here would clear the filter
    // where a card user meant to toggle one cluster.
    const received = renderAndCapture()

    expect(received.clusterFilter.onToggle).toBe(toggleClusterFilter)
    expect(received.clusterFilter.onClear).toBe(clearClusterFilter)
  })

  it('carries the limit/sort state and change callbacks into cardControls', () => {
    const received = renderAndCapture()

    expect(received.cardControls.limit).toBe(10)
    expect(received.cardControls.onLimitChange).toBe(setItemsPerPage)
    expect(received.cardControls.sortBy).toBe('status')
    expect(received.cardControls.sortOptions).toEqual([{ value: 'status', label: 'Status' }])
    expect(received.cardControls.onSortChange).toBe(onSortChange)
    expect(received.cardControls.sortDirection).toBe('asc')
    expect(received.cardControls.onSortDirectionChange).toBe(setSortDirection)
  })

  it('passes the caller clusterFilterRef through as the dropdown containerRef', () => {
    const containerRef = { current: null }
    const received = renderAndCapture({ clusterFilterRef: containerRef })

    expect(received.clusterFilter.containerRef).toBe(containerRef)
  })

  it('leaves containerRef undefined when the caller passes no ref', () => {
    // clusterFilterRef is optional in ResourceControlsHeaderProps; the
    // underlying containerRef must be undefined, not a crash.
    const received = renderAndCapture()

    expect(received.clusterFilter.containerRef).toBeUndefined()
  })

  it('routes the open-state setters at the hook setShowClusterFilter', () => {
    const setShowClusterFilter = vi.fn()
    const received = renderAndCapture({ setShowClusterFilter })

    expect(received.clusterFilter.setIsOpen).toBe(setShowClusterFilter)
  })
})
