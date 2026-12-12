import { Package } from 'lucide-react'
import { Skeleton } from '../ui/Skeleton'
import { ClusterBadge } from '../../../lib/ui/ClusterBadge'
import { CardSearchInput } from '../../../lib/cards/CardComponents'
import { useCardShell } from '../../../lib/cards/useCardShell'
import { ICON_COLOR_CLASS } from '../shared/colorClasses'
import { ResourceControlsHeader } from '../shared/ResourceControlsHeader'
import { ResourceListWithPagination } from '../shared/ResourceListWithPagination'
import { useResourceControls } from '../shared/useResourceControls'
import { type BuildpacksDemoImage, type BuildpacksDemoData } from './demoData'
import { useBuildpacksStatus } from './useBuildpacksStatus'
import { SORT_OPTIONS_KEYS, type SortByOption } from './types'

export type { BuildpacksDemoImage }
export type { SortByOption as BuildpacksSortByOption }

interface BuildpacksDisplayRow extends BuildpacksDemoImage {
  id: string
}

// Maps this card's own status vocabulary onto the shared colour-name keys in
// `ICON_COLOR_CLASS` instead of re-declaring the Tailwind literals locally
// (the "unknown" status intentionally has no entry here — it falls through
// to the same `text-muted-foreground` fallback as any unrecognised status,
// matching pre-existing behavior).
const STATUS_COLOR_KEY: Record<string, string> = {
  succeeded: 'green',
  failed: 'red',
  building: 'yellow',
}

function toDisplayRows(raw: BuildpacksDemoData): BuildpacksDisplayRow[] {
  return raw.images.map(image => ({ ...image, id: `${image.cluster}/${image.name}` }))
}

const hasAnyData = (raw: BuildpacksDemoData) => raw.images.length > 0

export function BuildpacksStatus() {
  const {
    t,
    showSkeleton,
    showEmptyState,
    card,
  } = useCardShell<BuildpacksDemoData, BuildpacksDisplayRow, SortByOption>({
    useStatus: useBuildpacksStatus,
    toRows: toDisplayRows,
    hasAnyData,
    cardOptions: {
      filter: { searchFields: ['name', 'namespace', 'builder', 'status'] },
      sort: { defaultField: 'status', defaultDirection: 'asc' },
    },
  })

  const controls = useResourceControls(card, SORT_OPTIONS_KEYS, t)
  const {
    items: displayRows,
    totalItems,
    currentPage,
    totalPages,
    itemsPerPage,
    goToPage,
    needsPagination,
    filters: { search, setSearch },
    containerRef,
    containerStyle,
  } = card

  if (showSkeleton) {
    return (
      <div className="h-full flex flex-col min-h-card gap-2">
        <Skeleton variant="rounded" height={36} />
        <Skeleton variant="rounded" height={56} />
        <Skeleton variant="rounded" height={56} />
        <Skeleton variant="rounded" height={56} />
      </div>
    )
  }

  if (showEmptyState) {
    return (
      <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
        <Package className="w-8 h-8 mb-2 opacity-40" />
        <p className="text-sm">{t('buildpacksStatus.noImages')}</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card content-loaded overflow-hidden">
      <ResourceControlsHeader {...controls} />

      <div className="mb-3">
        <CardSearchInput
          value={search}
          onChange={setSearch}
          placeholder={t('buildpacksStatus.searchPlaceholder')}
        />
      </div>

      <ResourceListWithPagination
        containerRef={containerRef}
        containerStyle={containerStyle}
        items={displayRows}
        renderItem={row => (
          <div
            key={row.id}
            className="p-3 rounded-lg bg-secondary/30 hover:bg-secondary/50 transition-colors"
            title={row.image}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium truncate">{row.name}</span>
              <ClusterBadge cluster={row.cluster} />
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{row.namespace}</span>
              <span className="text-muted-foreground/50">·</span>
              <span className={ICON_COLOR_CLASS[STATUS_COLOR_KEY[row.status]] ?? 'text-muted-foreground'}>
                {row.status}
              </span>
            </div>
          </div>
        )}
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={totalItems}
        itemsPerPage={itemsPerPage}
        goToPage={goToPage}
        needsPagination={needsPagination}
      />
    </div>
  )
}
