import { useEffect, useMemo, useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { NOTARY_DEMO_DATA } from './demoData'
import type { CardDataOptions } from '../../../test/cardTestHelpers'
import { mockCardComponents, mockClusterBadgeModule, mockSkeletonModule } from '../../../test/cardTestHelpers'

interface DisplayRow extends Record<string, unknown> {
  cluster: string
}

const mockUseDemoMode = vi.fn()
const mockUseGlobalFilters = vi.fn()
const mockUseCardLoadingState = vi.fn()
const mockUseCardData = vi.fn()

vi.mock('../ui/Skeleton', () => mockSkeletonModule('notary-skeleton'))

vi.mock('../../../lib/ui/ClusterBadge', () => mockClusterBadgeModule())

vi.mock('../../../lib/cards/CardComponents', () => ({
  ...mockCardComponents('notary'),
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
          data-testid="notary-sort"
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
  useCardData: (rows: unknown) => mockUseCardData(rows),
}))

vi.mock('../../../lib/cards/cardLoadingState', () => ({
  useCardLoadingState: () => mockUseCardLoadingState(),
}))

vi.mock('./useNotaryStatus', () => ({
  useNotaryStatus: () => ({
    data: NOTARY_DEMO_DATA,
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

// Real `useTranslation().t` is referentially stable across renders; keep the
// stub stable too so memoised row mapping keyed on `t` is not invalidated.
const stableT = (key: string) => key

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: stableT,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}))

import { NotaryStatus } from './index'

function createCardDataResult(rows: DisplayRow[]) {
  return {
    items: rows,
    totalItems: rows.length,
    currentPage: 1,
    totalPages: 1,
    itemsPerPage: 5,
    setItemsPerPage: vi.fn(),
    goToPage: vi.fn(),
    needsPagination: false,
    filters: {
      localClusterFilter: [],
      toggleClusterFilter: vi.fn(),
      clearClusterFilter: vi.fn(),
      availableClusters: [...new Set(rows.map(row => row.cluster))],
      showClusterFilter: false,
      setShowClusterFilter: vi.fn(),
      clusterFilterRef: { current: null },
    },
    sorting: {
      sortBy: 'cluster',
      setSortBy: vi.fn(),
      sortDirection: 'asc',
      setSortDirection: vi.fn(),
    },
    containerRef: { current: null },
    containerStyle: {},
  }
}

function useInteractiveCardData<T extends DisplayRow>(
  items: T[],
  options: CardDataOptions<T> = {},
) {
  const [sortDirection] = useState<'asc' | 'desc'>(
    options.sort?.defaultDirection ?? 'asc',
  )
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 1

  const visibleItems = useMemo(() => {
    const comparator = options.sort?.comparators?.[options.sort?.defaultField ?? 'cluster']
    if (!comparator) return items
    return [...items].sort((a, b) =>
      sortDirection === 'desc' ? comparator(b, a) : comparator(a, b),
    )
  }, [items, options.sort?.comparators, options.sort?.defaultField, sortDirection])

  useEffect(() => {
    setCurrentPage(1)
  }, [items])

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
    setItemsPerPage: vi.fn(),
    goToPage: (page: number) => setCurrentPage(Math.min(Math.max(page, 1), totalPages)),
    needsPagination: visibleItems.length > itemsPerPage,
    filters: {
      localClusterFilter: [],
      toggleClusterFilter: vi.fn(),
      clearClusterFilter: vi.fn(),
      availableClusters: [...new Set(items.map(item => item.cluster))],
      showClusterFilter: false,
      setShowClusterFilter: vi.fn(),
      clusterFilterRef: { current: null },
    },
    sorting: {
      sortBy: options.sort?.defaultField ?? 'cluster',
      setSortBy: vi.fn(),
      sortDirection,
      setSortDirection: vi.fn(),
    },
    containerRef: { current: null },
    containerStyle: {},
  }
}

describe('NotaryStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseDemoMode.mockReturnValue({ isDemoMode: true })
    mockUseGlobalFilters.mockReturnValue({ selectedClusters: [] })
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: false,
      showEmptyState: false,
    })
    mockUseCardData.mockImplementation((rows: DisplayRow[]) => createCardDataResult(rows))
  })

  it('renders demo data and forwards demo state to the loading helper', () => {
    render(<NotaryStatus />)

    expect(mockUseCardLoadingState).toHaveBeenCalled()
    expect(screen.getByText('eks-prod-us-east-1')).toBeTruthy()
    expect(screen.getByTestId('notary-pagination')).toBeTruthy()
  })

  it('renders the shared controls header wired to the card hook state', () => {
    // The #1079 controls-parity adoption: the card must render the shared
    // ResourceControlsHeader (which renders the mocked CardControlsHeader)
    // with the hook's cluster-filter and sort state. Without the adoption
    // the mocked CardControlsHeader never renders, so these queries fail.
    const setSortBy = vi.fn()
    mockUseCardData.mockImplementation((rows: DisplayRow[]) => ({
      ...createCardDataResult(rows),
      setItemsPerPage: vi.fn(),
      filters: {
        localClusterFilter: ['eks-prod-us-east-1'],
        toggleClusterFilter: vi.fn(),
        clearClusterFilter: vi.fn(),
        availableClusters: ['eks-prod-us-east-1', 'gke-staging', 'aks-dev-eu'],
        showClusterFilter: false,
        setShowClusterFilter: vi.fn(),
        clusterFilterRef: { current: null },
      },
      sorting: {
        sortBy: 'cluster',
        setSortBy,
        sortDirection: 'asc',
        setSortDirection: vi.fn(),
      },
    }))

    render(<NotaryStatus />)

    // The cluster-count chip renders when a local cluster filter is active.
    expect(screen.getByText('1/3')).toBeTruthy()

    // The sort options the card declares reach the shared header's select.
    const sortSelect = screen.getByTestId('notary-sort')
    expect(sortSelect).toBeTruthy()
    fireEvent.change(sortSelect, { target: { value: 'cluster' } })
    expect(setSortBy).toHaveBeenCalledWith('cluster')
  })

  it('filters cluster rows before pagination when a global cluster is selected', () => {
    mockUseGlobalFilters.mockReturnValue({ selectedClusters: ['gke-staging'] })

    render(<NotaryStatus />)

    const filteredRows = mockUseCardData.mock.calls[0]?.[0] as DisplayRow[]
    expect(filteredRows).toHaveLength(1)
    expect(filteredRows[0]?.cluster).toBe('gke-staging')
  })

  it('renders the aggregated signed, unsigned, and cluster totals', () => {
    render(<NotaryStatus />)

    expect(screen.getByText('60')).toBeTruthy()
    expect(screen.getByText('10')).toBeTruthy()
    expect(screen.getByText('3')).toBeTruthy()
  })

  it('paginates cluster rows through the shared card hook footer', () => {
    mockUseCardData.mockImplementation((rows: DisplayRow[]) =>
      useInteractiveCardData(rows, {
        sort: {
          defaultField: 'cluster',
          defaultDirection: 'asc',
          comparators: {
            cluster: (a: DisplayRow, b: DisplayRow) => a.cluster.localeCompare(b.cluster),
          },
        },
      }),
    )

    render(<NotaryStatus />)

    expect(screen.getByText('aks-dev-eu')).toBeTruthy()
    expect(screen.getByText('notaryStatus.notInstalledShort')).toBeTruthy()

    fireEvent.click(screen.getByTestId('notary-next-page'))

    expect(screen.getByText('eks-prod-us-east-1')).toBeTruthy()
    expect(screen.getByTestId('notary-page-indicator').textContent).toContain('2/')
  })

  it('omits the signed % bar and uses signedPct=0 when the filtered set has zero signed and zero unsigned images', () => {
    // aks-dev-eu carries signedImages=0 + unsignedImages=0 in the demo
    // fixture. Filtering to that cluster reduces totals to 0, which
    // exercises the `signedPct = ... : 0` else-arm of the ternary at
    // index.tsx:99-106 and hides the signed % bar via the
    // `totalSigned + totalUnsigned > 0` guard on line 176.
    mockUseGlobalFilters.mockReturnValue({ selectedClusters: ['aks-dev-eu'] })

    render(<NotaryStatus />)

    const filteredRows = mockUseCardData.mock.calls[0]?.[0] as DisplayRow[]
    expect(filteredRows).toHaveLength(1)
    expect(filteredRows[0]?.cluster).toBe('aks-dev-eu')

    // The signed-percent i18n key must NOT render when the guard hides
    // the bar. If either it or its "N total" sibling renders, the
    // totalSigned+totalUnsigned>0 guard has been unintentionally
    // loosened.
    expect(screen.queryByText('notaryStatus.signedPct')).toBeNull()
    expect(screen.queryByText(/^0 total$/)).toBeNull()
  })

  it('renders the empty state when the loading helper reports no data', () => {
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: false,
      showEmptyState: true,
    })

    render(<NotaryStatus />)

    expect(screen.getByText('notaryStatus.notInstalled')).toBeTruthy()
  })

  it('renders the skeleton branch when the loading helper reports showSkeleton=true', () => {
    // The skeleton return at index.tsx:106 is a separate code path from
    // the normal render and the empty-state render. The pre-existing
    // tests only exercise showSkeleton=false, so the skeleton return
    // was never entered — a refactor that broke it (e.g. removed the
    // early return, or forgot to render placeholders while data loads)
    // would ship silently. Lock the arm.
    mockUseCardLoadingState.mockReturnValue({
      showSkeleton: true,
      showEmptyState: false,
    })

    render(<NotaryStatus />)

    // The mocked Skeleton renders as <div data-testid="notary-skeleton" />;
    // the skeleton return path renders several of them (title, badge,
    // 3 metric tiles, and per-row rectangles). Assert at least one is
    // present AND that neither the normal-render aggregates nor the
    // empty-state key are visible.
    expect(screen.getAllByTestId('notary-skeleton').length).toBeGreaterThan(0)
    // Normal-render aggregate (60 signed images) must not appear in
    // the skeleton branch.
    expect(screen.queryByText('60')).toBeNull()
    // Empty-state i18n key must not appear either.
    expect(screen.queryByText('notaryStatus.notInstalled')).toBeNull()
  })

  it("renders the 'morePolicies' overflow chip when an installed cluster has more than 2 trust policies", () => {
    // No cluster in NOTARY_DEMO_DATA has >2 trust policies, so the
    // `slice(0, 2)` cap and the overflow chip at index.tsx:224-232 are
    // unreachable through the demo fixture. Inject a synthetic row via
    // mockUseCardData to exercise the >2 branch and lock the
    // `length - 2` count arithmetic.
    const overflowRow = {
      id: 'overflow-cluster',
      cluster: 'overflow-cluster',
      installed: true,
      signedImages: 5,
      unsignedImages: 0,
      trustPolicies: [
        { name: 'policy-a', registryScopes: ['r.io/a/*'], signatureVerification: 'strict' as const },
        { name: 'policy-b', registryScopes: ['r.io/b/*'], signatureVerification: 'strict' as const },
        { name: 'policy-c', registryScopes: ['r.io/c/*'], signatureVerification: 'strict' as const },
        { name: 'policy-d', registryScopes: ['r.io/d/*'], signatureVerification: 'strict' as const },
        { name: 'policy-e', registryScopes: ['r.io/e/*'], signatureVerification: 'strict' as const },
      ],
    }
    mockUseCardData.mockImplementation(() => createCardDataResult([overflowRow]))

    render(<NotaryStatus />)

    // First two policy chips render.
    expect(screen.getByText('policy-a')).toBeTruthy()
    expect(screen.getByText('policy-b')).toBeTruthy()
    // Third+ policy names must NOT render as chips — the cap is
    // supposed to keep only the first two.
    expect(screen.queryByText('policy-c')).toBeNull()
    expect(screen.queryByText('policy-d')).toBeNull()
    expect(screen.queryByText('policy-e')).toBeNull()
    // The overflow i18n key renders — implicitly guards `length - 2`
    // (t() is mocked to echo the key, so an incorrect count parameter
    // would not show up in the DOM text, but the key's presence
    // proves the `length > 2` branch fired at all).
    expect(screen.getByText('notaryStatus.morePolicies')).toBeTruthy()
  })

  it('renders the empty-policies message for an installed cluster with zero trust policies', () => {
    // The empty-policies message at index.tsx:233-237 is nested inside
    // the outer `{row.installed && (...)}` conditional. In the fixture
    // only aks-dev-eu has trustPolicies=[], but it is installed=false,
    // so the outer conditional short-circuits and this branch is
    // unreachable. Inject a synthetic installed+empty row to lock the
    // arm.
    const installedNoPoliciesRow = {
      id: 'zero-policies-cluster',
      cluster: 'zero-policies-cluster',
      installed: true,
      signedImages: 3,
      unsignedImages: 1,
      trustPolicies: [],
    }
    mockUseCardData.mockImplementation(() => createCardDataResult([installedNoPoliciesRow]))

    render(<NotaryStatus />)

    // The empty-policies message renders.
    expect(screen.getByText('notaryStatus.trustPolicyCount')).toBeTruthy()
    // The "not installed" short badge must NOT render — the row is
    // installed, so we should be inside the `installed && (...)` arm.
    expect(screen.queryByText('notaryStatus.notInstalledShort')).toBeNull()
  })
})
