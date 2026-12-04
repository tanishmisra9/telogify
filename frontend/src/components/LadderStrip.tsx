import { Tooltip } from '@/components/Tooltip'
// The header of one ladder band: (optionally) a rule across the top, the band title and a count. With `onToggle` the whole
// strip is a fold toggle (a full-width target, keyboard operable, with a chevron): the qualifying segments use that. Without
// it the header is plain text: the race columns are not foldable, and they share ONE rule drawn by the chart (`rule={false}`).
export function LadderStrip({
  top, x0, x1, name, count, open = true, onToggle, rule = true, maxWidth,
}: { top: number; x0: number; x1: number; name: string; count?: string; open?: boolean; onToggle?: () => void; rule?: boolean; maxWidth?: number }) {
  // One <text> so the count follows the title's REAL width (an estimate left "Lead lap" 40px short of its count).
  // A title wider than its column would run into the next column's header, so it shrinks to fit (never below 15px).
  const size = maxWidth ? Math.max(15, Math.min(26, Math.floor(maxWidth / Math.max(1, name.length * 0.54)))) : 26
  const title = name ? (
    <text x={x0} y={top + 26} fill="var(--color-ink)" fontSize={size} fontWeight={500} className="font-display">
      {name}{count && ' '}
      {count && <tspan dx={2} fill="var(--color-muted)" fontSize={12} fontWeight={400} className="num">{count}</tspan>}
    </text>
  ) : null
  return (
    <>
      {rule && <line x1={x0} x2={x1} y1={top} y2={top} stroke="var(--color-ink)" strokeWidth={1.5} />}
      {onToggle ? (
        // aria-label: each toggle's name says which segment it folds
        <Tooltip as="g" className="" passthrough label={open ? 'Fold this segment away' : 'Show this segment'}>
        <g
          role="button" tabIndex={0} aria-expanded={open} aria-label={count ? `${name}, ${count}` : name}
          className="cursor-pointer outline-hidden hover:[&>rect]:fill-[var(--color-border)] focus-visible:[&>rect]:stroke-[var(--color-accent)]"
          onClick={onToggle}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onToggle()
            }
          }}
        >
          <rect x={x0 - 6} y={top + 1} width={x1 - x0 + 12} height={44} fill="transparent" stroke="transparent" strokeWidth={2} />
          {title}
          <path
            data-export="omit"
            transform={`translate(${x1 - 8} ${top + 18})`}
            d={open ? 'M-5 -2.5 L0 2.5 L5 -2.5' : 'M-2.5 -5 L2.5 0 L-2.5 5'}
            fill="none" stroke="var(--color-ink)" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round"
          />
        </g>
        </Tooltip>
      ) : (
        title
      )}
    </>
  )
}

const TICK_EDGE = 24 // a tick label closer than this to an end is anchored inward instead of centred

/** The tick labels and dashed gridlines of one group's own scale. */
export function GroupTicks({
  ticks, xOf, label, x0, x1, labelY, gridTop, gridBottom,
}: {
  ticks: number[]; xOf: (t: number) => number; label: (t: number) => string
  x0: number; x1: number; labelY: number; gridTop: number; gridBottom: number
}) {
  return (
    <>
      {ticks.map((t) => {
        const x = xOf(t)
        const text = label(t)
        const anchor = x - x0 < TICK_EDGE ? 'start' : x1 - x < TICK_EDGE ? 'end' : 'middle'
        return (
          <g key={t} aria-hidden>
            <line x1={x} x2={x} y1={gridTop} y2={gridBottom} stroke="var(--color-border)" strokeDasharray="4 4" />
            <text x={x} y={labelY} textAnchor={anchor} fill="var(--color-muted)" fontSize={12} className="num">{text}</text>
          </g>
        )
      })}
    </>
  )
}

/** Marks a car pinned at the end of its scale: it is really further right than drawn. `x` is its nose. */
export function BreakMark({ x, y }: { x: number; y: number }) {
  return (
    <path d={`M${x - 11} ${y + 5} l4 -10 M${x - 6} ${y + 5} l4 -10`} stroke="var(--color-muted)" strokeWidth={1.5} fill="none" aria-hidden />
  )
}
