import type { ReactNode } from 'react'

/**
 * The color palette of one summary stat badge. The string values are the
 * Tailwind color keys the three status cards already use (`blue`/`green`
 * /`red` at `/10` background tint and `-400` text weight); keeping them
 * as a closed union pins the class names to what the hand-rolled blocks
 * rendered, so the extraction changes no computed style.
 */
export type SummaryStatBadgeTone = 'blue' | 'green' | 'red'

const TONE_BG_CLASS: Record<SummaryStatBadgeTone, string> = {
  blue: 'bg-blue-500/10',
  green: 'bg-green-500/10',
  red: 'bg-red-500/10',
}

const TONE_TEXT_CLASS: Record<SummaryStatBadgeTone, string> = {
  blue: 'text-blue-400',
  green: 'text-green-400',
  red: 'text-red-400',
}

/** One summary stat: the count, its `title` tooltip, and its label. */
export interface SummaryStatBadge {
  /** Tooltip text; the caller supplies the fully-interpolated string (the
   *  three cards interpolate counts differently, so the component stays
   *  out of translation entirely). */
  title: string
  /** The number rendered in the badge's large bold span. */
  value: number
  /** The label rendered beneath the value. */
  label: ReactNode
  tone: SummaryStatBadgeTone
}

export interface SummaryStatBadgesProps {
  badges: SummaryStatBadge[]
}

/**
 * The three-slot summary-metric row every status card renders between its
 * controls and its resource list: one `flex gap-2 mb-4` row of equal-width
 * tinted stat boxes. `KubeflowStatus`, `OpenKruiseStatus`, and
 * `NotaryStatus` each hand-rolled this block (9 copies of the same 5-class
 * badge div across 3 files, the largest remaining jscpd clone group);
 * this extraction renders it once. The DOM shape and class names are
 * byte-identical to the hand-rolled blocks.
 */
export function SummaryStatBadges({ badges }: SummaryStatBadgesProps) {
  return (
    <div className="flex gap-2 mb-4">
      {badges.map(badge => (
        <div
          key={badge.label?.toString() ?? badge.title}
          className={`flex-1 p-2 rounded-lg ${TONE_BG_CLASS[badge.tone]} text-center cursor-default`}
          title={badge.title}
        >
          <span
            className={`text-lg font-bold ${TONE_TEXT_CLASS[badge.tone]}`}
          >
            {badge.value}
          </span>
          <p className="text-xs text-muted-foreground">{badge.label}</p>
        </div>
      ))}
    </div>
  )
}
