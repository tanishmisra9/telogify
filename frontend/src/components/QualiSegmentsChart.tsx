import { useRef, useState } from 'react'
import { HowToRead } from '@/components/HowToRead'
import { m, useReducedMotion } from 'framer-motion'
import { Car, CarDefs, CAR_W, useCarId } from '@/components/CarGlyph'
import { CardHeader } from '@/components/ExportButton'
import { FollowTip } from '@/components/FollowTip'
import { BreakMark, GroupTicks, LadderStrip } from '@/components/LadderStrip'
import { driverName } from '@/lib/drivers'
import { BREAK_W, CODE_W, figWidth, groupScale, laneGap, laneHeight, layoutBands, packLanes, spreadTicks } from '@/lib/ladder'
import { formatLap } from '@/lib/qualiSegments'
import { resolveTeamColor } from '@/lib/teamColors'
import { useCanHover } from '@/lib/useCanHover'
import { useContainerWidth } from '@/lib/useContainerWidth'
import { useFollowTip } from '@/lib/useFollowTip'
import type { QualiSegmentRow, QualiSegmentsData } from '@/lib/api'

const PAD = 16
const OPEN_STRIP = 60 // title, then the tick row, then the lanes
const CUT_ROW = 20 // a segment with a cutoff adds a line for its tag UNDER the ticks: sharing their row hid every tick on a phone
const CLOSED_STRIP = 44
const TICK_Y = 50 // baseline of the tick labels, from the band's top
const CAR_ITEM_W = CAR_W + 5 + CODE_W
// Text is placed on ONE alphabetic baseline (cy + 4.5 for 13px type) rather than `dominant-baseline: central`: a smaller
// figure tspan under `central` rides ~6px above its name. Shared baseline = name and figure always line up.
const BASELINE = 4.5
const HALO = { paintOrder: 'stroke', stroke: 'var(--color-surface)', strokeWidth: 4, strokeLinejoin: 'round' } as const

// Qualifying as a ladder: one band per segment (Q3 on top), every car that ENTERED the segment placed at its best lap
// in it. Each band has its OWN left-to-right scale (gap to its fastest), so a tight segment fills the width, and cars
// share lanes. The nose of each car is its time. The dashed line is the slowest time that went through to the next
// segment, computed by the API. A band collapses to its header.
export function QualiSegmentsChart({ data, sprint = false }: { data: QualiSegmentsData; sprint?: boolean }) {
  const reduce = useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)
  const width = useContainerWidth(ref)
  const { at, setAt, handlers, pointer } = useFollowTip()
  const carId = useCarId()
  const canHover = useCanHover()
  const LANE = laneHeight(canHover) // taller lanes for a finger
  const GAP = laneGap(canHover)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  const segs = data.segments
  if (segs.every((s) => s.rows.every((r) => r.time_s == null))) return null

  const toggle = (name: string) => {
    setAt(null) // the rows under an open readout are about to move
    setCollapsed((cur) => {
      const next = new Set(cur)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const x0 = PAD
  const x1 = width - PAD
  // Each segment laid out on its own: scale, then each timed car's lane. Knocked-out cars also print their gap to the
  // cutoff, so their items are wider.
  const plans = segs.map((seg) => {
    const timed = seg.rows.filter((r) => r.time_s != null)
    const isOut = (r: QualiSegmentRow) => r.advanced === false && r.gap_to_cut_s != null
    const figure = (r: QualiSegmentRow) => (isOut(r) ? `+${(r.gap_to_cut_s as number).toFixed(3)}` : null)
    const itemW = (r: QualiSegmentRow) => CAR_ITEM_W + (isOut(r) ? figWidth(figure(r) as string) : 0)
    const times = timed.map((r) => r.time_s as number)
    const scale = times.length ? groupScale(times, x0, x1, Math.max(...timed.map(itemW)), seg.cut_s ?? undefined) : null
    const items = timed.map((r) => {
      const x = scale!.xOf(r.time_s as number)
      const clipped = scale!.clipped(r.time_s as number)
      const lead = clipped ? BREAK_W : 0
      return { row: r, figure: figure(r), x, clipped, box: { x: x - lead, w: itemW(r) + lead } }
    })
    const lanes = packLanes(items.map((i) => i.box), GAP)
    const laneCount = lanes.length ? Math.max(...lanes) + 1 : 0
    return { seg, scale, items, lanes, laneCount, noTime: seg.rows.filter((r) => r.time_s == null) }
  })
  const isOpen = (name: string) => !collapsed.has(name)
  const { bands, height: stackH } = layoutBands(
    plans.map((p) => (isOpen(p.seg.name) ? p.laneCount + p.noTime.length : 0)),
    1,
    plans.map((p) => (isOpen(p.seg.name) ? OPEN_STRIP + (p.seg.cut_s != null ? CUT_ROW : 0) : CLOSED_STRIP)),
    LANE,
  )
  const height = stackH + 6

  const tipFor = (segName: string, r: QualiSegmentRow, cut: number | null) => {
    const lines: string[] = []
    lines.push(r.time_s != null ? `${segName}: ${formatLap(r.time_s)}` : `${segName}: no time set`)
    if (r.gap_to_fastest_s != null && r.gap_to_fastest_s > 0) lines.push(`+${r.gap_to_fastest_s.toFixed(3)}s to the fastest`)
    if (r.gap_to_cut_s != null && cut != null) {
      lines.push(r.gap_to_cut_s <= 0 ? `${Math.abs(r.gap_to_cut_s).toFixed(3)}s inside the cutoff` : `${r.gap_to_cut_s.toFixed(3)}s outside the cutoff`)
    }
    if (r.position != null) lines.push(`Classified P${r.position}`)
    return { title: `${driverName(r.driver)}${r.constructor ? `, ${r.constructor}` : ''}`, lines }
  }
  let tip: { title: string; lines: string[] } | null = null
  for (const s of segs) for (const r of s.rows) if (`${s.name}:${r.driver}` === at?.key) tip = tipFor(s.name, r, s.cut_s)

  const title = sprint ? 'Sprint qualifying results' : 'Qualifying results'
  const first = segs[segs.length - 1].name

  return (
    <m.div
      data-export-card
      className="glass w-full rounded-panel p-5 sm:p-6"
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 120, damping: 20 }}
    >
      <CardHeader
        title={<h2 className="font-display text-[2.025rem] font-semibold tracking-tight sm:text-[2.7rem]">{title}</h2>}
        name={title}
        note="Each segment has its own scale."
      />

      <HowToRead lead="Further left is faster. Tap or hover a car for its lap time.">
        Each segment has its own scale, from its fastest car on the left, so compare positions only within a segment. The
        nose is the time; cars share rows so the gaps can use the full width. The dashed cutoff line is the slowest time that
        went through; a car that went out shows its gap to that line. A car behind a // mark is slower than
        drawn. Who entered a segment follows the official classification, and a car that set no time is listed without a
        position. {first} lists every car that ran. Tap or hover a car for its lap time, and click a segment title to fold it.
      </HowToRead>
      <FollowTip at={at} tip={tip} pointer={pointer} container={ref} />
      <div ref={ref} className="relative">
        {width > 0 && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block select-none" role="group" aria-label={`${title} by segment`}>
            <CarDefs id={carId} />
            {plans.map(({ seg, scale, items, lanes, laneCount, noTime }, si) => {
              const b = bands[si]
              const open = isOpen(seg.name)
              const cutX = open && scale && seg.cut_s != null ? scale.xOf(seg.cut_s) : null
              const cutTag = seg.cut_s != null ? `Cutoff ${formatLap(seg.cut_s)}` : ''
              const tagW = cutTag.length * 7.5
              const tagEnd = cutX != null && cutX + 5 + tagW > x1
              const lanesBottom = b.rowsTop + laneCount * LANE
              const laneY = (lane: number) => b.rowsTop + lane * LANE + LANE / 2
              return (
                <g key={seg.name}>
                  <LadderStrip top={b.top} x0={x0} x1={x1} name={seg.name} count={`${seg.rows.length} cars`} open={open} onToggle={() => toggle(seg.name)} />
                  {open && scale && (
                    <GroupTicks
                      ticks={spreadTicks(0, scale.hi - scale.lo, Math.floor((scale.end - x0) / 72))}
                      xOf={(t) => scale.xOf(scale.lo + t)} label={(t) => (t === 0 ? 'Fastest' : `+${t}s`)}
                      x0={x0} x1={x1} labelY={b.top + TICK_Y} gridTop={b.top + TICK_Y + 6} gridBottom={lanesBottom}
                    />
                  )}
                  {cutX != null && (
                    <>
                      <line x1={cutX} x2={cutX} y1={b.rowsTop - 5} y2={lanesBottom} stroke="var(--color-ink)" strokeWidth={2} strokeDasharray="5 3" />
                      <text
                        x={cutX + (tagEnd ? -5 : 5)} y={b.rowsTop - 9} textAnchor={tagEnd ? 'end' : 'start'}
                        fill="var(--color-ink)" fontSize={12} fontWeight={600} className="num" style={HALO}
                      >
                        {cutTag}
                      </text>
                    </>
                  )}

                  {open && items.map(({ row: r, figure, x, clipped, box }, i) => {
                    const key = `${seg.name}:${r.driver}`
                    const cy = laneY(lanes[i])
                    return (
                      <g key={key} {...handlers(key)}>
                        {/* The hover cell is this car and its label only, so cells sharing a lane cannot overlap. */}
                        <rect x={box.x - GAP / 2} y={cy - LANE / 2} width={box.w + GAP} height={LANE} fill="var(--color-ink)" fillOpacity={at?.key === key ? 0.07 : 0} />
                        <g data-row={key}>
                          {clipped && <BreakMark x={x} y={cy} />}
                          <Car id={carId} x={x} y={cy} color={resolveTeamColor(r.constructor)} />
                          {/* the three-letter code on the graphic; the readout carries the full name */}
                          <text x={x + CAR_W + 5} y={cy + BASELINE} fill="var(--color-ink)" fontSize={13} fontWeight={500} style={HALO}>
                            {r.driver}
                            {figure && <tspan dx={5} fontSize={12} fontWeight={700} className="num">{figure}</tspan>}
                          </text>
                        </g>
                      </g>
                    )
                  })}
                  {/* No time: no car, no position on the axis. Name and "No time" sit at the right edge, one per lane. */}
                  {open && noTime.map((r, i) => {
                    const key = `${seg.name}:${r.driver}`
                    const cy = laneY(laneCount + i)
                    return (
                      <g key={key} {...handlers(key)}>
                        <rect x={x0 - 6} y={cy - LANE / 2} width={x1 - x0 + 12} height={LANE} fill="var(--color-ink)" fillOpacity={at?.key === key ? 0.12 : 0.05} />
                        <text data-row={key} x={x1} y={cy + BASELINE} textAnchor="end" fill="var(--color-ink)" fontSize={13} fontWeight={500}>
                          {r.driver}
                          <tspan dx={8} fill="var(--color-muted)" fontSize={12} className="num">No time</tspan>
                        </text>
                      </g>
                    )
                  })}
                </g>
              )
            })}
          </svg>
        )}
        {/* The ladder is a picture of a table: this is the table, for screen readers. */}
        <div className="sr-only">
          {segs.map((seg) => (
            <section key={seg.name}>
              <h3>{seg.name}{seg.cut_s != null ? `, cutoff at ${formatLap(seg.cut_s)}` : ''}</h3>
              <ol>
                {seg.rows.map((r) => (
                  <li key={r.driver}>
                    {driverName(r.driver)}, {r.time_s != null ? formatLap(r.time_s) : 'no time'}
                    {r.advanced != null ? (r.advanced ? ', advanced' : ', eliminated') : ''}
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      </div>

    </m.div>
  )
}
