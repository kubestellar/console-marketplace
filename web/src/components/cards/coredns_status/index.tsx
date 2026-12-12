import { Radio } from 'lucide-react'
import { Skeleton } from '../ui/Skeleton'
import { ClusterBadge } from '../../../lib/ui/ClusterBadge'
import { CardSearchInput } from '../../../lib/cards/CardComponents'
import { useCardShell } from '../../../lib/cards/useCardShell'
import { ICON_COLOR_CLASS } from '../shared/colorClasses'
import { ResourceControlsHeader } from '../shared/ResourceControlsHeader'
import { ResourceListWithPagination } from '../shared/ResourceListWithPagination'
import { useResourceControls } from '../shared/useResourceControls'
import { type CoreDNSDemoServer, type CoreDNSDemoData } from './demoData'
import { useCoreDNSStatus } from './useCoreDNSStatus'
import { SORT_OPTIONS_KEYS, type SortByOption } from './types'

export type { CoreDNSDemoServer }
export type { SortByOption as CoreDNSSortByOption }

interface CoreDNSDisplayRow extends CoreDNSDemoServer {
  id: string
}

// Maps this card's own status vocabulary onto the shared colour-name keys in
// `ICON_COLOR_CLASS` instead of re-declaring the Tailwind literals locally
// (the "unknown" status intentionally has no entry here — it falls through
// to the same `text-muted-foreground` fallback as any unrecognised status,
// matching pre-existing behavior).
const STATUS_COLOR_KEY: Record<string, string> = {
  running: 'green',
  degraded: 'yellow',
  down: 'red',
}

function toDisplayRows(raw: CoreDNSDemoData): CoreDNSDisplayRow[] {
  return raw.servers.map(server => ({
    ...server,
    id: `${server.cluster}/${server.name}`,
  }))
}

const hasAnyData = (raw: CoreDNSDemoData) => raw.servers.length > 0 || raw.zones.length > 0

export function CoreDNSStatus() {
  const {
    t,
    showSkeleton,
    showEmptyState,
    raw: rawData,
    card,
  } = useCardShell<CoreDNSDemoData, CoreDNSDisplayRow, SortByOption>({
    useStatus: useCoreDNSStatus,
    toRows: toDisplayRows,
    hasAnyData,
    cardOptions: {
      filter: { searchFields: ['name', 'namespace', 'version', 'status'] },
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
        <div className="flex gap-2">
          <Skeleton variant="rounded" height={52} className="flex-1" />
          <Skeleton variant="rounded" height={52} className="flex-1" />
        </div>
        <Skeleton variant="rounded" height={36} />
        <Skeleton variant="rounded" height={56} />
        <Skeleton variant="rounded" height={56} />
      </div>
    )
  }

  if (showEmptyState) {
    return (
      <div className="h-full flex flex-col items-center justify-center min-h-card text-muted-foreground">
        <Radio className="w-8 h-8 mb-2 opacity-40" />
        <p className="text-sm">{t('corednsStatus.noServers')}</p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-card content-loaded overflow-hidden">
      {/* Aggregate metrics */}
      <div className="flex gap-2 mb-4">
        <div className="flex-1 p-2 rounded-lg bg-secondary/30 text-center">
          <p className="text-xs text-muted-foreground">{t('corednsStatus.totalQueries')}</p>
          <span className="text-sm font-semibold">{rawData.totalQueries.toLocaleString()}</span>
        </div>
        <div className="flex-1 p-2 rounded-lg bg-secondary/30 text-center">
          <p className="text-xs text-muted-foreground">{t('corednsStatus.overallCacheHitRate')}</p>
          <span className="text-sm font-semibold">
            {Math.round(rawData.overallCacheHitRate * 100)}%
          </span>
        </div>
      </div>

      <ResourceControlsHeader {...controls} />

      <div className="mb-3">
        <CardSearchInput
          value={search}
          onChange={setSearch}
          placeholder={t('corednsStatus.searchPlaceholder')}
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
            title={row.uptime}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium truncate">{row.name}</span>
              <ClusterBadge cluster={row.cluster} />
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className={ICON_COLOR_CLASS[STATUS_COLOR_KEY[row.status]] ?? 'text-muted-foreground'}>
                {row.status}
              </span>
              <span className="text-muted-foreground/50">·</span>
              <span>{row.version}</span>
              <span className="text-muted-foreground/50">·</span>
              <span>{Math.round(row.queriesPerSecond)} qps</span>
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
