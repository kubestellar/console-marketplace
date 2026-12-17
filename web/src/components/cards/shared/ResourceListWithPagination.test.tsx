/**
 * Direct unit tests for the shared `ResourceListWithPagination` wrapper
 * (extracted from KubeflowStatus/OpenKruiseStatus in PR #1010), pinning the
 * three behaviors the extraction promised to keep byte-identical:
 *
 *  - the list container carries `flex-1 space-y-2 overflow-y-auto` (the
 *    `space-y-2` row spacing the pre-extraction markup had) and the
 *    caller-supplied containerRef/style;
 *  - each item renders through the caller's renderItem (which must set its
 *    own key — the docblock's contract);
 *  - the pagination footer receives `itemsPerPage` coerced to a number
 *    (`typeof itemsPerPage === 'number' ? itemsPerPage : 10`) and
 *    `needsPagination && itemsPerPage !== 'unlimited'` — the two
 *    `'unlimited'` guards the per-card branch suites each had to re-pin
 *    individually.
 *
 * Until this file, the wrapper had no direct test: the per-card
 * `.unlimited-itemsPerPage-branch.test.tsx` suites cover the guard, but
 * only through each card's full render, so a regression would fail six
 * suites at once instead of pointing here.
 */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

import { ResourceListWithPagination } from './ResourceListWithPagination'

vi.mock('../../../lib/cards/CardComponents', () => ({
  CardPaginationFooter: (props: Record<string, unknown>) => (
    <div
      data-testid="pagination-footer-stub"
      data-props={JSON.stringify(props)}
    >
      <button
        type="button"
        data-testid="pagination-stub-next"
        onClick={() => (props.onPageChange as (page: number) => void)(2)}
      >
        next
      </button>
    </div>
  ),
}))

interface Row {
  id: string
  name: string
}

const rows: Row[] = [
  { id: 'row-1', name: 'first' },
  { id: 'row-2', name: 'second' },
]

function makeProps(overrides: Record<string, unknown> = {}) {
  return {
    containerRef: { current: null },
    items: rows,
    renderItem: (row: Row) => (
      <div key={row.id} data-testid={`row-${row.id}`}>
        {row.name}
      </div>
    ),
    currentPage: 1,
    totalPages: 1,
    totalItems: rows.length,
    itemsPerPage: 10,
    goToPage: vi.fn(),
    needsPagination: true,
    ...overrides,
  }
}

function renderedFooterProps(overrides: Record<string, unknown> = {}) {
  const props = makeProps(overrides)
  render(<ResourceListWithPagination {...props} />)
  const stub = screen.getByTestId('pagination-footer-stub')
  return JSON.parse(stub.getAttribute('data-props')!)
}

describe('ResourceListWithPagination', () => {
  it('renders every item through the caller-provided renderItem', () => {
    render(<ResourceListWithPagination {...makeProps()} />)

    expect(screen.getByTestId('row-row-1')).toHaveTextContent('first')
    expect(screen.getByTestId('row-row-2')).toHaveTextContent('second')
  })

  it('keeps the scroll container classes the extraction pinned', () => {
    const { container } = render(<ResourceListWithPagination {...makeProps()} />)

    const listDiv = container.firstChild as HTMLElement
    expect(listDiv).toHaveClass('flex-1', 'space-y-2', 'overflow-y-auto')
  })

  it('forwards the footer its page state verbatim', () => {
    const received = renderedFooterProps({
      currentPage: 2,
      totalPages: 4,
      totalItems: 33,
    })

    expect(received.currentPage).toBe(2)
    expect(received.totalPages).toBe(4)
    expect(received.totalItems).toBe(33)
    // goToPage is a function; JSON.stringify drops it, so assert the wiring
    // behaviorally in a dedicated test below (click path), not here.
  })

  it('passes a numeric itemsPerPage through to the footer unchanged', () => {
    const received = renderedFooterProps({ itemsPerPage: 25 })

    expect(received.itemsPerPage).toBe(25)
    expect(received.needsPagination).toBe(true)
  })

  it("coerces itemsPerPage 'unlimited' to 10 for the footer's range math", () => {
    // The footer's props type is `number`; a literal 'unlimited' would break
    // its `rangeStart` arithmetic, so the wrapper feeds it the 10 fallback.
    const received = renderedFooterProps({ itemsPerPage: 'unlimited' })

    expect(received.itemsPerPage).toBe(10)
  })

  it("suppresses pagination when itemsPerPage is 'unlimited' even if the hook flags it", () => {
    // The card-level branch suites pin this guard per card; this pins it on
    // the shared wrapper itself, where the guard actually lives.
    const received = renderedFooterProps({
      itemsPerPage: 'unlimited',
      needsPagination: true,
    })

    expect(received.needsPagination).toBe(false)
  })

  it('lets a false needsPagination through as false', () => {
    const received = renderedFooterProps({ needsPagination: false })

    expect(received.needsPagination).toBe(false)
  })

  it('routes the footer page changes through the caller goToPage', () => {
    const goToPage = vi.fn()
    render(<ResourceListWithPagination {...makeProps({ goToPage })} />)

    fireEvent.click(screen.getByTestId('pagination-stub-next'))
    expect(goToPage).toHaveBeenCalledWith(2)
  })

  it('keeps needsPagination true for a numeric limit when the hook flags it', () => {
    const received = renderedFooterProps({
      itemsPerPage: 5,
      needsPagination: true,
    })

    expect(received.needsPagination).toBe(true)
  })
})
