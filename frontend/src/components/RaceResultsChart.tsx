import { useRef, useState } from 'react'
import { HowToRead } from '@/components/HowToRead'
import { m, useReducedMotion } from 'framer-motion'
import { Car, CarDefs, CAR_W, useCarId } from '@/components/CarGlyph'
import { ChartTabs } from '@/components/ChartTabs'
import { CardHeader } from '@/components/ExportButton'
import { FollowTip } from '@/components/FollowTip'
import { BreakMark, GroupTicks, LadderStrip } from '@/components/LadderStrip'
import { driverName } from '@/lib/drivers'
import { gapText } from '@/lib/finishing'
import {
  BREAK_W, CODE_W, columnWidths, figWidth, groupScale, laneGap, laneHeight, layoutBands, maxLappedColumns, packLanes, rowHeight,
  scaleLinear, spreadTicks, textWidth, type ColKind,
} from '@/lib/ladder'
import {
  availableViews, flattenGroups, gainReach, groupByLapsDown, isClassified, isOut, outLabel, planColumns, raceLaps, raceTip,
  signed, splitGains, statusGroups, strategySplit, tyreName, tyreStyle, type LapColumn, type OutRow, type RaceView,
} from '@/lib/raceResults'
import { resolveTeamColor } from '@/lib/teamColors'
import { useCanHover } from '@/lib/useCanHover'
import { useContainerWidth } from '@/lib/useContainerWidth'
import { useFollowTip } from '@/lib/useFollowTip'
import type { ResultRow } from '@/lib/api'

const PAD = 16
const AXIS_H = 26
const BASELINE = 4.5 // one alphabetic baseline for name and figure (see QualiSegmentsChart)
const COMPACT_STRIP = 12 // header height of a band with no title (stacked layout)
const RACE_STRIP = 42 // header height of a titled band whose cars are not to scale: just the title
const SCALE_STRIP = 60 // title, then the tick row of the column's own scale
const LEAD_STRIP = 24 // stacked lead lap: no title, only its tick row
const CAR_ITEM_W = CAR_W + 5 + CODE_W
const HALO = { paintOrder: 'stroke', stroke: 'var(--color-surface)', strokeWidth: 4, strokeLinejoin: 'round' } as const

const TABS: { value: RaceView; label: string; hint: string }[] = [
  { value: 'finishers', label: 'Finishers', hint: 'Cars by laps down, with the gap to the winner on the lead lap' },
  { value: 'places', label: 'Movers', hint: 'Places gained or lost against the starting grid' },
  { value: 'strategy', label: 'Strategy', hint: 'Tyre stints, lap by lap' },
]

// The race as three pictures of the same result, switched with the tabs above. Cars carry the team colour and the
// three-letter code; the nose is the value. A car with nothing to point at (DNF / DNS / DSQ, pit-lane start in Movers) is
// only its code and a label, right-aligned (centred on the zero line in Movers): no glyph.
export function RaceResultsChart({ rows }: { rows: ResultRow[] }) {
  const reduce = useReducedMotion()
  const views = availableViews(rows)
  const [picked, setPicked] = useState<RaceView | null>(null)
  const view = picked && views.includes(picked) ? picked : views[0]
  const ref = useRef<HTMLDivElement>(null)
  const width = useContainerWidth(ref)
  const { at, setAt, handlers, pointer } = useFollowTip()
  const carId = useCarId()
  const canHover = useCanHover()
  const ROW_H = rowHeight(canHover) // taller rows for a finger
  const LANE = laneHeight(canHover) // Finishers: cars share lanes
  const GAP = laneGap(canHover)

  const x1 = width - PAD
  const rowKey = (r: ResultRow) => `${view}:${r.driver}`
  // A row's hover cell AND its wash: one rect, limited to the row's own column (`cx0..cx1`). It must NOT be wider: in the
  // column layout rows of different columns share a y, and a full-width cell of a later column sat on top of an earlier
  // column's cars and swallowed their hover (the tooltip then described the wrong car, or none).
  const wash = (cy: number, key: string, bad: boolean, cx0 = PAD - 6, cx1 = x1 + 6) => (
    <rect
      x={cx0} y={cy - ROW_H / 2} width={cx1 - cx0} height={ROW_H}
      fill="var(--color-ink)" fillOpacity={at?.key === key ? (bad ? 0.12 : 0.07) : bad ? 0.05 : 0}
    />
  )

  // A car with nothing to point at (DNF / DNS / DSQ, PL, no grid): no glyph, its code and a label right-aligned at `xr`, on
  // a light ink wash, exactly as qualifying shows a car with no time. A hover/tap row like any car.
  // `centerX` centres the text there instead (Places, on its zero line); the wash still spans the row.
  const outRow = (o: OutRow, cy: number, xr: number, washX0: number, centerX?: number, h = ROW_H) => {
    const key = rowKey(o.row)
    return (
      <g key={key} {...handlers(key)}>
        <rect x={washX0} y={cy - h / 2} width={xr - washX0 + 6} height={h} fill="var(--color-ink)" fillOpacity={at?.key === key ? 0.12 : 0.05} />
        <text data-row={key} x={centerX ?? xr} y={cy + BASELINE} textAnchor={centerX == null ? 'end' : 'middle'} fill="var(--color-ink)" fontSize={13} fontWeight={500}>
          {o.row.driver}
          <tspan dx={8} fill="var(--color-muted)" fontSize={12} className="num">{o.label}</tspan>
        </text>
      </g>
    )
  }
  // Out rows that continue below a plot (Places, Strategy): right-aligned at the far edge, or centred on `centerX`.
  const tailRows = (list: OutRow[], top: number, centerX?: number) =>
    list.map((o, i) => outRow(o, top + i * ROW_H + ROW_H / 2, x1, PAD - 6, centerX))

  const tipRow = rows.find((r) => rowKey(r) === at?.key)
  const tip = tipRow ? raceTip(tipRow, view) : null
  let height = AXIS_H + 6
  let body: React.ReactNode = null
  let note: React.ReactNode = null

  if (width > 0 && view === 'finishers') {
    const allCols = groupByLapsDown(rows)
    const outs = flattenGroups(statusGroups(rows.filter(isOut)))
    // Fit the laps-down columns to the room: drop empty ones farthest-first, then merge the farthest into "+N laps or more"
    // (no car is ever lost); not even one fits -> stack, where empty bands are just dropped.
    const cap = maxLappedColumns(width, outs.length > 0)
    const hasLapped = allCols.some((c) => c.kind === 'lapped' && c.rows.length > 0)
    const kindsOf = (cs: LapColumn[]): ColKind[] => [...cs.map((c) => c.kind), ...(outs.length ? (['out'] as ColKind[]) : [])]
    let cols = planColumns(allCols, !hasLapped || cap >= 1 ? cap : null)
    let kinds = kindsOf(cols)
    let widths = !hasLapped || cap >= 1 ? columnWidths(width, kinds) : null
    if (!widths) {
      cols = planColumns(allCols, null)
      kinds = kindsOf(cols)
    }
    const sideBySide = widths != null
    const colX: number[] = []
    let acc = PAD
    for (const w of widths ?? []) {
      colX.push(acc)
      acc += w
    }
    // One column laid out on its OWN scale, cars sharing lanes. Lead lap: x is the real gap to the winner. A laps-down
    // column: x is the real gap to the leader at each car's last lap. A merged "or more" column (laps differ, so seconds
    // do not compare), or one where any car has no recorded gap, is spaced evenly in finishing order: not to scale, no ticks.
    const planColumn = (c: LapColumn, gx0: number, gx1: number) => {
      const lead = c.kind === 'lead'
      const value = (r: ResultRow) => (lead ? r.gap_to_leader_s : r.lapped_gap_s)
      const placed = lead ? c.rows.filter((r) => value(r) != null) : c.rows
      const untimed = lead ? c.rows.filter((r) => value(r) == null) : [] // named, no glyph: nothing to point at
      const toScale = placed.length > 0 && !c.showDown && placed.every((r) => value(r) != null)
      const figure = (r: ResultRow) => (c.showDown ? `+${r.laps_down ?? '?'}` : null)
      const widthOf = (r: ResultRow) => CAR_ITEM_W + (c.showDown ? figWidth(figure(r) as string) : 0)
      const maxW = Math.max(CAR_ITEM_W, ...placed.map(widthOf))
      let scale: ReturnType<typeof groupScale> | null = null
      if (toScale) {
        const values = placed.map((r) => value(r) as number)
        // the lead axis starts at the winner, even if the winner's own row carried no gap
        scale = groupScale(lead && !values.includes(0) ? [0, ...values] : values, gx0, gx1, maxW)
      }
      const even = scaleLinear(0, Math.max(1, placed.length - 1), gx0, Math.max(gx0, gx1 - maxW))
      const items = placed.map((r, i) => {
        const x = scale ? scale.xOf(value(r) as number) : placed.length > 1 ? even(i) : gx0
        const clipped = scale ? scale.clipped(value(r) as number) : false
        const room = clipped ? BREAK_W : 0
        return { row: r, x, clipped, figure: figure(r), box: { x: x - room, w: widthOf(r) + room } }
      })
      const lanes = packLanes(items.map((i) => i.box), GAP)
      const laneCount = lanes.length ? Math.max(...lanes) + 1 : 0
      // one distinct value has no scale to read, so no ticks and no empty tick row
      const ticks = scale && scale.hi > scale.lo ? spreadTicks(scale.lo, scale.hi, Math.floor((scale.end - gx0) / 72)) : lead && scale ? [0] : []
      return { c, gx0, gx1, scale, ticks, items, lanes, laneCount, untimed, rowCount: laneCount + untimed.length }
    }
    type Plan = ReturnType<typeof planColumn>

    const columnRows = ({ gx0, gx1, items, lanes, laneCount, untimed }: Plan, rowsTop: number) => (
      <>
        {items.map(({ row: r, x, clipped, figure, box }, i) => {
          const key = rowKey(r)
          const cy = rowsTop + lanes[i] * LANE + LANE / 2
          return (
            <g key={key} {...handlers(key)}>
              {/* The hover cell is this car and its label only, so cells sharing a lane cannot overlap. */}
              <rect x={box.x - GAP / 2} y={cy - LANE / 2} width={box.w + GAP} height={LANE} fill="var(--color-ink)" fillOpacity={at?.key === key ? 0.07 : 0} />
              <g data-row={key}>
                {clipped && <BreakMark x={x} y={cy} />}
                <Car id={carId} x={x} y={cy} color={resolveTeamColor(r.constructor)} />
                <text x={x + CAR_W + 5} y={cy + BASELINE} fill="var(--color-ink)" fontSize={13} fontWeight={500} style={HALO}>
                  {r.driver}
                  {figure && <tspan dx={5} fill="var(--color-muted)" fontSize={12} className="num">{figure}</tspan>}
                </text>
              </g>
            </g>
          )
        })}
        {untimed.map((r, i) => {
          const key = rowKey(r)
          const cy = rowsTop + (laneCount + i) * LANE + LANE / 2
          return (
            <g key={key} {...handlers(key)}>
              <rect x={gx0 - 6} y={cy - LANE / 2} width={gx1 - gx0 + 12} height={LANE} fill="var(--color-ink)" fillOpacity={at?.key === key ? 0.07 : 0} />
              <text data-row={key} x={gx0} y={cy + BASELINE} fill="var(--color-ink)" fontSize={13} fontWeight={500}>
                {r.driver}
                <tspan dx={6} fill="var(--color-muted)" fontSize={12} className="num">{gapText(r, 'leader') || 'no time'}</tspan>
              </text>
            </g>
          )
        })}
      </>
    )

    const columnTicks = ({ c, gx0, gx1, scale, ticks, laneCount }: Plan, rowsTop: number) => {
      if (!scale) return null
      return (
        <GroupTicks
          ticks={ticks}
          xOf={scale.xOf} label={(t) => (c.kind === 'lead' && t === 0 ? 'Winner' : `+${t}s`)}
          x0={gx0} x1={gx1} labelY={rowsTop - 10} gridTop={rowsTop - 4} gridBottom={rowsTop + laneCount * LANE}
        />
      )
    }

    // Only the laps-down columns carry a title: the lead lap and the out cars need no label.
    const headerOf = (c: LapColumn) => (c.kind === 'lead' ? '' : c.title)

    let colsBottom: number
    let colsNode: React.ReactNode
    if (sideBySide) {
      const w = widths as number[]
      const rowsTop = 1 + SCALE_STRIP // every column starts its cars on the same line
      const plans = kinds.map((k, i) => {
        const gx0 = colX[i] + (i > 0 ? 12 : 0)
        const gx1 = i === kinds.length - 1 ? x1 : colX[i] + w[i] - 12
        return { k, gx0, gx1, plan: k === 'out' ? null : planColumn(cols[i], gx0, gx1) }
      })
      colsBottom = rowsTop + Math.max(...plans.map((p) => p.plan?.rowCount ?? outs.length)) * LANE
      colsNode = (
        <>
          {/* ONE rule across the top of every column, not a line per column */}
          <line x1={PAD} x2={x1} y1={1} y2={1} stroke="var(--color-ink)" strokeWidth={1.5} />
          {plans.map(({ gx0, gx1, plan }, i) => {
            const sep = i > 0 && <line x1={colX[i]} x2={colX[i]} y1={1} y2={colsBottom} stroke="var(--color-border)" strokeWidth={1.5} />
            if (!plan) {
              return (
                <g key="out">
                  {sep}
                  {outs.map((o, oi) => outRow(o, rowsTop + oi * LANE + LANE / 2, gx1, gx0 - 6, undefined, LANE))}
                </g>
              )
            }
            return (
              <g key={plan.c.key}>
                {sep}
                <LadderStrip top={1} x0={gx0} x1={gx1} name={headerOf(plan.c)} rule={false} maxWidth={gx1 - gx0} />
                {columnTicks(plan, rowsTop)}
                {columnRows(plan, rowsTop)}
              </g>
            )
          })}
        </>
      )
    } else {
      const plans = kinds.map((k, i) => (k === 'out' ? null : planColumn(cols[i], PAD, x1)))
      // The unlabelled out band needs only a sliver above its rows, not a full header of dead space.
      const { bands, height: h } = layoutBands(
        plans.map((p) => p?.rowCount ?? outs.length),
        1,
        plans.map((p) => (!p ? COMPACT_STRIP : p.c.kind === 'lead' ? LEAD_STRIP : p.ticks.length ? SCALE_STRIP : RACE_STRIP)),
        LANE,
      )
      colsBottom = h
      colsNode = (
        <>
          {plans.map((p, i) =>
            !p ? (
              <g key="out">
                <LadderStrip top={bands[i].top} x0={PAD} x1={x1} name="" />
                {outs.map((o, oi) => outRow(o, bands[i].rowsTop + oi * LANE + LANE / 2, x1, PAD - 6, undefined, LANE))}
              </g>
            ) : (
              <g key={p.c.key}>
                <LadderStrip top={bands[i].top} x0={PAD} x1={x1} name={headerOf(p.c)} />
                {columnTicks(p, bands[i].rowsTop)}
                {columnRows(p, bands[i].rowsTop)}
              </g>
            ),
          )}
        </>
      )
    }
    height = colsBottom + 6
    body = colsNode
  } else if (width > 0 && view === 'places') {
    const { listed, blocks } = splitGains(rows)
    const reach = gainReach(listed)
    const room = width >= 520 ? 100 : 64 // beyond the glyph, for the label of the largest mover
    const xOf = scaleLinear(-reach, reach, PAD + room, x1 - room)
    // Tick labels need ~38px each: pick the step from the room the plot really has (about 110px at 360px wide), not from the data
    // range alone, or "-10 -5 0 +5 +10" run together on a phone.
    const plotW = x1 - room - (PAD + room)
    const step = [1, 2, 5, 10, 20, 50].find((st) => (plotW * st) / (2 * reach) >= 38) ?? 50
    const ticks: number[] = []
    for (let t = -Math.floor(reach / step) * step; t <= reach; t += step) ticks.push(t)
    const plotBottom = AXIS_H + listed.length * ROW_H
    const outList = flattenGroups(blocks)
    height = plotBottom + outList.length * ROW_H + 6
    body = (
      <>
        <text x={PAD} y={AXIS_H - 10} fill="var(--color-muted)" fontSize={12} className="font-display">Lost</text>
        <text x={x1} y={AXIS_H - 10} textAnchor="end" fill="var(--color-muted)" fontSize={12} className="font-display">Gained</text>
        {ticks.map((t) => (
          <g key={t} aria-hidden>
            <line x1={xOf(t)} x2={xOf(t)} y1={AXIS_H - 4} y2={plotBottom} stroke={t === 0 ? 'var(--color-ink)' : 'var(--color-border)'} strokeWidth={t === 0 ? 1.5 : 1} strokeDasharray={t === 0 ? undefined : '4 4'} />
            <text x={xOf(t)} y={AXIS_H - 10} textAnchor="middle" fill="var(--color-muted)" fontSize={12} className="num">{signed(t)}</text>
          </g>
        ))}
        {listed.map((r, i) => {
          const v = r.places_gained as number
          const key = rowKey(r)
          const cy = AXIS_H + i * ROW_H + ROW_H / 2
          const x = xOf(v)
          const gained = v >= 0
          return (
            <g key={key} {...handlers(key)}>
              {wash(cy, key, false)}
              <g data-row={key}>
                {v !== 0 && <line x1={xOf(0)} x2={x} y1={cy} y2={cy} stroke="var(--color-ink)" strokeWidth={2} />}
                <Car id={carId} x={x} y={cy} color={resolveTeamColor(r.constructor)} faceRight={gained} />
                <text x={gained ? x + 6 : x - 6} y={cy + BASELINE} textAnchor={gained ? 'start' : 'end'} fill="var(--color-ink)" fontSize={13} fontWeight={500} style={HALO}>
                  {r.driver}
                  <tspan dx={6} fill="var(--color-ink)" fontSize={12} fontWeight={700} className="num">{signed(v)}</tspan>
                </text>
              </g>
            </g>
          )
        })}
        {tailRows(outList, plotBottom, xOf(0))}
      </>
    )
    if (listed.length === 0) note = <p className="text-sm text-muted">No starting positions to compare against.</p>
  } else if (width > 0 && view === 'strategy') {
    const { bars, blocks } = strategySplit(rows)
    const laps = Math.max(1, raceLaps(rows))
    const barX0 = PAD + CAR_W + 6 + textWidth(3) + 14
    const xOf = scaleLinear(0, laps, barX0, x1)
    const step = laps <= 30 ? 5 : laps <= 80 ? 10 : 20
    const ticks: number[] = []
    for (let t = 0; t <= laps; t += step) ticks.push(t)
    const plotBottom = AXIS_H + bars.length * ROW_H
    const outList = flattenGroups(blocks)
    height = plotBottom + outList.length * ROW_H + 6
    body = (
      <>
        <text x={PAD} y={AXIS_H - 10} fill="var(--color-muted)" fontSize={12} className="font-display">Lap</text>
        {ticks.map((t) => (
          <g key={t} aria-hidden>
            <line x1={xOf(t)} x2={xOf(t)} y1={AXIS_H - 4} y2={plotBottom} stroke="var(--color-border)" strokeDasharray="4 4" />
            <text x={xOf(t)} y={AXIS_H - 10} textAnchor="middle" fill="var(--color-muted)" fontSize={12} className="num">{t}</text>
          </g>
        ))}
        {bars.map((r, i) => {
          const key = rowKey(r)
          const cy = AXIS_H + i * ROW_H + ROW_H / 2
          const stints = r.stints ?? []
          const retired = isOut(r) // a retiree: shaded, no glyph, its stints kept
          return (
            <g key={key} {...handlers(key)}>
              {wash(cy, key, retired)}
              <g data-row={key}>
                {stints.length > 0 && !retired && <Car id={carId} x={PAD} y={cy} color={resolveTeamColor(r.constructor)} />}
                <text x={retired ? PAD : PAD + CAR_W + 6} y={cy + BASELINE} fill="var(--color-ink)" fontSize={13} fontWeight={500}>{r.driver}</text>
                {stints.length === 0 && (
                  <text x={barX0} y={cy + BASELINE} fill="var(--color-muted)" fontSize={12}>No tyre data</text>
                )}
                {stints.map((s, si) => {
                  const ty = tyreStyle(s.compound)
                  const sx = xOf(s.lap_start - 1)
                  const sw = Math.max(1, xOf(s.lap_end) - sx)
                  return (
                    <g key={si}>
                      <rect
                        x={sx} y={cy - 8} width={sw} height={16}
                        fill={ty ? ty.fill : 'none'} stroke={ty ? 'var(--tyre-edge)' : 'var(--color-muted)'} strokeWidth={1} strokeDasharray={ty ? undefined : '3 2'}
                      />
                      {ty && sw >= 16 && (
                        <text x={sx + sw / 2} y={cy + 4} textAnchor="middle" fill={ty.ink} fontSize={11} fontWeight={700} className="num">{ty.letter}</text>
                      )}
                    </g>
                  )
                })}
              </g>
            </g>
          )
        })}
        {tailRows(outList, plotBottom)}
      </>
    )
  }

  const used = view === 'strategy' ? [...new Set(rows.flatMap((r) => (r.stints ?? []).map((s) => s.compound)))] : []
  const officialStart = rows.some((r) => r.grid_source === 'official')
  const captions: Record<RaceView, string> = {
    finishers:
      'Columns are laps down: the lead lap, then +1 lap, +2 laps. Each has its own left-to-right scale, so compare positions only within one. The nose is the value: on the lead lap the gap to the winner, and in a laps-down group the gap to the leader at the end of that car\'s last lap. Cars share rows. A group without those seconds, or one that merges several lap counts, is spaced in finishing order, not to scale. A car behind a // mark is further back than drawn. Cars that did not finish (DNF, DNS, DSQ) are named in the Out list. Tap or hover a car for its figures.',
    places: `${officialStart ? 'Finishing position against the official starting grid.' : 'Finishing position against classified qualifying position; grid penalties and pit-lane starts are not reflected.'} The nose points the way the car moved.${rows.some((r) => r.pit_lane) ? ' PL means it started from the pit lane, which is not a grid slot, so no places are counted.' : ''} Cars that did not finish, or have no start, are named below, not compared.`,
    strategy:
      'One bar per car across the race distance, split into tyre stints. A dashed segment is a stint with no tyre data. A shaded row is a car that retired: its bar ends where its timing ends. DNS and DSQ are named at the far right.',
  }

  // The captions are left out of an exported image; these keep it from being misread.
  const exportNotes: Record<RaceView, string> = {
    finishers: 'Each column has its own scale.',
    places: officialStart
      ? 'Places against the official starting grid.'
      : 'Places against qualifying position; grid penalties are not reflected.',
    strategy: 'A dashed segment has no tyre data; a shaded row is a car that retired.',
  }

  return (
    <m.div
      data-export-card
      className="glass w-full rounded-panel p-5 sm:p-6"
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 120, damping: 20 }}
    >
      <CardHeader
        title={<h2 className="font-display text-[2.025rem] font-semibold tracking-tight sm:text-[2.7rem]">How the race unfolded</h2>}
        name="How the race unfolded"
        view={TABS.find((t) => t.value === view)?.label}
        note={exportNotes[view]}
        controls={
          views.length > 1 && (
            <ChartTabs
              ariaLabel="Race results view"
              active={view}
              onChange={(v) => {
                setAt(null)
                setPicked(v)
              }}
              tabs={TABS.filter((t) => views.includes(t.value))}
            />
          )
        }
      />
      <HowToRead lead="Tap or hover a car for its figures.">{captions[view]}</HowToRead>

      <FollowTip at={at} tip={tip} pointer={pointer} container={ref} />
      <div ref={ref} className="relative">
        {width > 0 && body && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block select-none" role="group" aria-label={`Race results, ${TABS.find((t) => t.value === view)?.label}`}>
            <CarDefs id={carId} />
            {body}
          </svg>
        )}
        <ol className="sr-only">
          {rows.map((r) => (
            <li key={r.driver}>
              {driverName(r.driver)}, {isClassified(r) ? `finished P${r.position}, ${gapText(r, 'leader')}` : outLabel(r)}
              {r.pit_lane ? ', started from the pit lane' : r.grid != null ? `, started P${r.grid}` : ''}
              {r.places_gained != null ? `, ${signed(r.places_gained)} places` : ''}
              {r.strategy ? `, tyres ${r.strategy}` : ''}
            </li>
          ))}
        </ol>
      </div>
      {note}
      {view === 'strategy' && used.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted" aria-label="Tyre key">
          {used.map((c) => {
            const ty = tyreStyle(c)
            return (
              <li key={c ?? 'none'} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden className="inline-block h-3 w-3 border"
                  style={ty ? { backgroundColor: ty.fill, borderColor: 'var(--tyre-edge)' } : { borderStyle: 'dashed', borderColor: 'var(--color-muted)' }}
                />
                {ty ? `${ty.letter} ${tyreName(c)}` : 'No tyre data'}
              </li>
            )
          })}
        </ul>
      )}
    </m.div>
  )
}
