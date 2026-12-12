import { useEffect, useMemo, useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { BUILDPACKS_DEMO_DATA } from './demoData'
import type { CardDataOptions } from '../../../test/cardTestHelpers'
import { mockCardComponents, mockClusterBadgeModule, mockSkeletonModule } from '../../../test/cardTestHelpers'

interface BuildpacksImage extends Record<string, unknown> {
  cluster: string
}

const mockUseDemoMode = vi.fn()
const mockUseGlobalFilters = vi.fn()
const mockUseCardLoadingState = vi.fn()
const mockUseCardData = vi.fn()

vi.mock('../ui/Skeleton', () => mockSkeletonModule('buildpacks-skeleton'))

vi.mock('../../../lib/ui/ClusterBadge', () => mockClusterBadgeModule())

vi.mock('../../../lib/cards/CardComponents', () => ({
  ...mockCardComponents('buildpacks'),
  // The #1079 controls-parity adoption renders ResourceControlsHeader, whose
  // inner CardControlsHeader carries the sort/limit controls; assert on them
  // with a richer stub the way the kubeflow suite does.
  CardControlsHeader: ({
    selectedClusterCount,
    totalClusterCount,
    cardControls,
  }: {
    selectedClusterCount?: number
    totalClusterCount?: number
    cardControls?: {
      sortBy: string
      sortDirection: 'asc' | 'desc'
      sortOptions: Array<{ value: string; label: string }>
      onSortChange: (value: string) => void
      onSortDirectionChange: (direction: 'asc' | 'desc') => void
    }
  }) => (
    <div>
      {selectedClusterCount !== undefined && selectedClusterCount > 0 && (
        <span>{selectedClusterCount}/{totalClusterCount}</span>
      )}
      {cardControls && (
        <select
          data-testid="buildpacks-sort"
          value={cardControls.sortBy}
          onChange={event => cardControls.onSortChange(event.target.value)}
        >
          {cardControls.sortOptions.map(option => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </div>
  ),
}))

vi.mock('../../../lib/cards/cardHooks', () => ({
  useCardData: (items: unknown) => mockUseCardData(items),
}))

vi.mock('../../../lib/cards/cardLoadingState', () => ({
  useCardLoadingState: () => mockUseCardLoadingState(),
}))

vi.mock('./useBuildpacksStatus', () => ({
  useBuildpacksStatus: () => ({
    data: BUILDPACKS_DEMO_DATA,
    isLoading: false,
    isRefreshing: false,
    isFailed: false,
    isDemoFallback: true,
  }),
}))

vi.mock('../../../hooks/useDemoMode', () => ({
  useDemoMode: () => mockUseDemoMode(),
}))

vi.mock('../../../hooks/useGlobalFilters', () => ({
  useGlobalFilters: () => mockUseGlobalFilters(),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}))

import { BuildpacksStatus } from './index'

function createCardDataResult(items: BuildpacksImage[]) {
  return {
    items,
    totalItems: items.length,
    currentPage: 1,
    totalPages: 1,
    itemsPerPage: 5,
    goToPage: vi.fn(),
    needsPagination: false,
    setItemsPerPage: vi.fn(),
    filters: {
      search: '',
      setSearch: vi.fn(),
      localClusterFilter: [],
      toggleClusterFilter: vi.fn(),
      clearClusterFilter: vi.fn(),
      availableClusters: ['eks-prod-us-east-1', 'gke-staging', 'aks-dev-eu'],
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
    containerRef: { current: null },
    containerStyle: {},
  }
}

function useInteractiveCardData<T extends BuildpacksImage>(
  items: T[],
  options: CardDataOptions<T> = {},
) {
  const searchFields = options.filter?.searchFields ?? []
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState(options.sort?.defaultField ?? 'status')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>(
    options.sort?.defaultDirection ?? 'asc',
  )
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 1

  const visibleItems = useMemo(() => {
    const query = search.trim().toLowerCase()
    const searched = !query
      ? items
      : items.filter(item =>
          searchFields.some(field =>
            String(item[field] ?? '').toLowerCase().includes(query),
          ),
        )

    const comparator = options.sort?.comparators?.[sortBy]
    if (!comparator) return searched

    return [...searched].sort((a, b) =>
      sortDirection === 'desc' ? comparator(b, a) : comparator(a, b),
    )
  }, [items, search, searchFields, sortBy, sortDirection, options.sort?.comparators])

  useEffect(() => {
    setCurrentPage(1)
  }, [items, search, sortBy, sortDirection])

  const totalPages = Math.max(1, Math.ceil(visibleItems.length / itemsPerPage))
  const safePage = Math.min(currentPage, totalPages)
  const pageItems = visibleItems.slice(
    (safePage - 1) * itemsPerPage,
    safePage * itemsPerPage,
  )

  return {
    items: pageItems,
    totalItems: visibleItems.length,
    currentPage: safePage,
    totalPages,
    itemsPerPage,
    goToPage: (page: number) => setCurrentPage(Math.min(Math.max(page, 1), totalPages)),
    needsPagination: visibleItems.length > itemsPerPage,
    setItemsPerPage: vi.fn(),
    filters: {
      search,
      setSearch,
      localClusterFilter: [],
      toggleClusterFilter: vi.fn(),
      clearClusterFilter: vi.fn(),
      availableClusters: [...new Set(items.map(item => item.cluster))],
      showClusterFilter: false,
      setShowClusterFilter: vi.fn(),
      clusterFilterRef: { current: null },
    },
    sorting: {
      sortBy,
      setSortBy,
      sortDirection,
      setSortDirection,
    },
    containerRef: { current: null },
    containerStyle: {},
  }
}

describe('BuildpacksStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseDemoMode.mockReturnValue({ isDemoMode: true })
    mockUseGlobalFilters.mockReturnValue({ selectedClusters: [] })
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: false,
      showEmptyState: false,
    })
    mockUseCardData.mockImplementation((items: BuildpacksImage[]) => createCardDataResult(items))
  })

  it('renders demo data with buildpack images', () => {
    render(<BuildpacksStatus />)

    expect(mockUseCardLoadingState).toHaveBeenCalled()
    expect(screen.getByText('frontend-app')).toBeTruthy()
    expect(screen.getByTestId('buildpacks-pagination')).toBeTruthy()
  })

  it('renders the shared controls header wired to the card hook state', () => {
    // The #1079 controls-parity adoption: the card must render the shared
    // ResourceControlsHeader (which renders the mocked CardControlsHeader)
    // with the hook's cluster-filter and sort state. Without the adoption
    // the mocked CardControlsHeader never renders, so these queries fail.
    const setSortBy = vi.fn()
    const setSortDirection = vi.fn()
    mockUseCardData.mockImplementation((items: BuildpacksImage[]) => ({
      ...createCardDataResult(items),
      filters: {
        ...createCardDataResult(items).filters,
        localClusterFilter: ['eks-prod-us-east-1'],
      },
      sorting: {
        sortBy: 'status',
        setSortBy,
        sortDirection: 'asc',
        setSortDirection,
      },
    }))

    render(<BuildpacksStatus />)

    // The cluster-count chip renders when a local cluster filter is active.
    expect(screen.getByText('1/3')).toBeTruthy()

    // The sort options the card declares reach the shared header's select.
    const sortSelect = screen.getByTestId('buildpacks-sort')
    expect(sortSelect).toBeTruthy()
    fireEvent.change(sortSelect, { target: { value: 'name' } })
    expect(setSortBy).toHaveBeenCalledWith('name')
  })

  it('filters images by global cluster selection', () => {
    mockUseGlobalFilters.mockReturnValue({ selectedClusters: ['gke-staging'] })

    render(<BuildpacksStatus />)

    const filteredItems = mockUseCardData.mock.calls[0]?.[0] as BuildpacksImage[]
    expect(filteredItems.length).toBeGreaterThan(0)
    expect(filteredItems.every(item => item.cluster === 'gke-staging')).toBe(true)
  })

  it('searches buildpack images through the card hook', () => {
    mockUseCardData.mockImplementation((items: BuildpacksImage[]) =>
      useInteractiveCardData(items, {
        filter: {
          searchFields: ['name', 'namespace', 'builder', 'status'],
        },
        sort: {
          defaultField: 'status',
          defaultDirection: 'asc',
          comparators: {
            status: (a: BuildpacksImage, b: BuildpacksImage) => 0,
            name: (a: BuildpacksImage, b: BuildpacksImage) =>
              String(a.name ?? '').localeCompare(String(b.name ?? '')),
          },
        },
      }),
    )

    render(<BuildpacksStatus />)

    fireEvent.change(screen.getByTestId('buildpacks-search'), {
      target: { value: 'payments' },
    })

    expect(screen.getByText('payments-api')).toBeTruthy()
    expect(screen.queryByText('frontend-app')).toBeNull()
  })

  it('renders the skeleton state when loading', () => {
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: true,
      showEmptyState: false,
    })

    render(<BuildpacksStatus />)

    expect(screen.getAllByTestId('buildpacks-skeleton').length).toBeGreaterThan(0)
  })

  it('renders empty state when no data available', () => {
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: false,
      showEmptyState: true,
    })

    render(<BuildpacksStatus />)

    expect(screen.getByText('buildpacksStatus.noImages')).toBeTruthy()
  })
})
