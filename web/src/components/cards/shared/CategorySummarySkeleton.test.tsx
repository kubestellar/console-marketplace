/**
 * Direct unit tests for the shared `CategorySummarySkeleton` loading-state
 * placeholder (extracted from the byte-identical KubeflowStatus /
 * OpenKruiseStatus copies in PR #983), pinning the DOM shape the two cards
 * show while their category-filterable status data loads: the outer card
 * column, a header row, one search-bar-height block, the three-slot summary
 * badge row, and three list rows.
 *
 * Until this file, the skeleton had no direct test: the kubeflow and
 * openkruise suites render it through each card's `showSkeleton` branch
 * with `Skeleton` stubbed to a testid div, so the structural contract (how
 * many skeleton blocks, in what arrangement) was asserted nowhere. The
 * real `Skeleton` stub in `../ui/Skeleton` emits `data-testid="skeleton"`
 * with `data-variant` and inline width/height, which is what these
 * assertions read.
 */
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'

import { CategorySummarySkeleton } from './CategorySummarySkeleton'

describe('CategorySummarySkeleton', () => {
  it('renders the full-height card column as its outer container', () => {
    const { container } = render(<CategorySummarySkeleton />)

    expect(container.firstChild).toHaveClass(
      'h-full',
      'flex',
      'flex-col',
      'min-h-card',
    )
  })

  it('renders exactly the nine skeleton blocks of the pre-extraction markup', () => {
    // 1 header title + 1 header button + 1 search bar + 3 summary badges
    // + 3 list rows = 9, the shape both cards showed while loading (the
    // component docstring's "header + search bar + 3 summary-metric boxes
    // + 3 list rows").
    const { container } = render(<CategorySummarySkeleton />)
    const skeletons = container.querySelectorAll('[data-testid="skeleton"]')

    expect(skeletons).toHaveLength(9)
  })

  it('places the header row (text title + rounded button) at the top', () => {
    const { container } = render(<CategorySummarySkeleton />)
    const skeletons = [
      ...container.querySelectorAll('[data-testid="skeleton"]'),
    ]

    expect(skeletons[0].getAttribute('data-variant')).toBe('text')
    expect(skeletons[0]).toHaveStyle({ width: '140px', height: '20px' })
    expect(skeletons[1].getAttribute('data-variant')).toBe('rounded')
    expect(skeletons[1]).toHaveStyle({ width: '80px', height: '28px' })
  })

  it('renders the search-bar block full width between header and badges', () => {
    const { container } = render(<CategorySummarySkeleton />)
    const searchBlock = container.querySelectorAll(
      '[data-testid="skeleton"]',
    )[2] as HTMLElement

    expect(searchBlock.getAttribute('data-variant')).toBe('rounded')
    expect(searchBlock).toHaveStyle({ height: '32px' })
    expect(searchBlock).toHaveClass('mb-4')
  })

  it('renders three equal-width summary badge blocks in one row', () => {
    const { container } = render(<CategorySummarySkeleton />)
    const badgeBlocks = [
      ...container.querySelectorAll('[data-testid="skeleton"]'),
    ].slice(3, 6)

    expect(badgeBlocks).toHaveLength(3)
    for (const block of badgeBlocks) {
      expect(block.getAttribute('data-variant')).toBe('rounded')
      expect(block).toHaveStyle({ height: '52px' })
      expect(block).toHaveClass('flex-1')
    }
  })

  it('renders the three 60px list rows stacked with spacing', () => {
    const { container } = render(<CategorySummarySkeleton />)
    const listRows = [
      ...container.querySelectorAll('[data-testid="skeleton"]'),
    ].slice(6)

    expect(listRows).toHaveLength(3)
    const listContainer = listRows[0].parentElement!
    expect(listContainer).toHaveClass('space-y-2')
    for (const row of listRows) {
      expect(row).toHaveStyle({ height: '60px' })
    }
  })
})
