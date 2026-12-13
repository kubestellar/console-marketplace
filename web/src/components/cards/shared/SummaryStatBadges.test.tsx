/**
 * Direct unit tests for the shared `SummaryStatBadges` primitive,
 * pinning the DOM contract the three hand-rolled badge blocks had: one
 * `flex gap-2 mb-4` row, one tinted equal-width div per badge carrying
 * the caller's fully-interpolated `title`, the numeric value in a large
 * bold tone-colored span, and the label beneath it. The tone union maps
 * to exactly the Tailwind classes the cards used, so a tone rename (or a
 * dropped class) fails here instead of changing three cards' rendering
 * at once.
 */
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SummaryStatBadges } from './SummaryStatBadges'

describe('SummaryStatBadges', () => {
  it('renders one row div with the flex gap-2 mb-4 container classes', () => {
    const { container } = render(
      <SummaryStatBadges badges={[{ title: 't', value: 1, label: 'l', tone: 'blue' }]} />,
    )
    expect(container.firstChild).toHaveClass('flex', 'gap-2', 'mb-4')
  })

  it('renders each badge with its title, value, and label', () => {
    render(
      <SummaryStatBadges
        badges={[
          { title: '7 healthy', value: 7, label: 'Healthy', tone: 'green' },
          { title: '2 failed', value: 2, label: 'Failed', tone: 'red' },
          { title: '5 total', value: 5, label: 'Total', tone: 'blue' },
        ]}
      />,
    )
    expect(screen.getByTitle('7 healthy')).toBeInTheDocument()
    expect(screen.getByTitle('2 failed')).toBeInTheDocument()
    expect(screen.getByTitle('5 total')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByText('Healthy')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('Total')).toBeInTheDocument()
  })

  it('maps each tone to the exact bg/text classes the hand-rolled blocks used', () => {
    const { container } = render(
      <SummaryStatBadges
        badges={[
          { title: 'b', value: 1, label: 'Blue', tone: 'blue' },
          { title: 'g', value: 2, label: 'Green', tone: 'green' },
          { title: 'r', value: 3, label: 'Red', tone: 'red' },
        ]}
      />,
    )
    const badges = container.querySelectorAll('.flex-1')
    expect(badges).toHaveLength(3)
    expect(badges[0]).toHaveClass('bg-blue-500/10', 'text-center', 'cursor-default')
    expect(badges[0].querySelector('span')).toHaveClass('text-lg', 'font-bold', 'text-blue-400')
    expect(badges[1]).toHaveClass('bg-green-500/10')
    expect(badges[1].querySelector('span')).toHaveClass('text-green-400')
    expect(badges[2]).toHaveClass('bg-red-500/10')
    expect(badges[2].querySelector('span')).toHaveClass('text-red-400')
    // Every badge keeps the shared shape classes
    for (const badge of badges) {
      expect(badge).toHaveClass('flex-1', 'p-2', 'rounded-lg', 'text-center', 'cursor-default')
      expect(badge.querySelector('p')).toHaveClass('text-xs', 'text-muted-foreground')
    }
  })
})
