import { useEffect, useRef, useState, type FocusEvent } from 'react'
import { HowToRead } from '@/components/HowToRead'
import { m, useReducedMotion } from 'framer-motion'
import { CardHeader } from '@/components/ExportButton'
import { FollowTip } from '@/components/FollowTip'
import { ScrollFadeEdge } from '@/components/ScrollFadeEdge'
import { driverName } from '@/lib/drivers'
import { heatBg, tiedRank } from '@/lib/heat'
import { resolveTeamColor } from '@/lib/teamColors'
import { maxHalfStack, speedAxis, speedBin, stackLayout } from '@/lib/topSpeed'
import { useFollowTip } from '@/lib/useFollowTip'
import { useScrollFade } from '@/lib/useScrollFade'
import type { RaceTopSpeedData, TopSpeedDriver } from '@/lib/api'

const MARGIN = { top: 30, right: 16, bottom: 84, left: 58 }
const HEIGHT = 480
const INNER_H = HEIGHT - MARGIN.top - MARGIN.bottom
// Each column holds a dot stack plus a three-letter code and two table cells ("352"): 48px clears them, and a 22-car
// field fits a 1280px card without scrolling (52 clipped the last car there). Narrower cards scroll sideways, as Pace spread does.
const MIN_SLOT = 48
const CODE_Y = INNER_H + 20
const CELL_H = 22
const MEDIAN_Y = INNER_H + 30
const MAX_Y = MEDIAN_Y + CELL_H + 2

// Same band maths as Pace spread (inline d3-scaleBand, paddingInner 0.35, paddingOuter 0.12).
function bandLayout(innerW: number, n: number) {
  const step = innerW / Math.max(1, n - 0.35 + 2 * 0.12)
  const bandwidth = step * (1 - 0.35)
  const x0 = step * 0.12
  return { step, bandwidth, center: (i: number) => x0 + step * i + bandwidth / 2 }
}

const kmh = (v: number) => `${Math.round(v)} km/h`
const mph = (v: number) => `${Math.round(v)} mph`

function Legend() {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
      <li className="flex items-center gap-1.5">
        <svg width="10" height="10" aria-hidden><circle cx="5" cy="5" r="3.5" fill="var(--color-ink)" /></svg>
        Within 1 s of the car ahead
      </li>
      <li className="flex items-center gap-1.5">
        <svg width="10" height="10" aria-hidden><circle cx="5" cy="5" r="3.5" fill="none" stroke="var(--color-ink)" strokeWidth="1.25" /></svg>
        Clear of it
      </li>
      <li className="flex items-center gap-1.5">
        <svg width="16" height="10" aria-hidden><line x1="1" x2="15" y1="5" y2="5" stroke="var(--color-ink)" strokeWidth="2" /></svg>
        Median
      </li>
      <li className="flex items-center gap-1.5">
        <svg width="12" height="12" aria-hidden><circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--color-accent)" strokeWidth="1.75" /></svg>
        Fastest lap of the race
      </li>
    </ul>
  )
}

export function RaceTopSpeedChart({ data }: { data: RaceTopSpeedData }) {
  const reduce = useReducedMotion()
  const containerRef = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState(0)
  const { at, setAt, isScrolling, handlers, pointer } = useFollowTip(containerRef)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    // Floored (a fractional width reads as a phantom 1px scrollbar); width 0 = a collapsed section: keep the last real width.
    const observer = new ResizeObserver(([entry]) => entry.contentRect.width > 0 && setContainerWidth(Math.floor(entry.contentRect.width)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const canScrollRight = useScrollFade(containerRef)

  const rows = data.drivers
  const columns = rows.map((r) => r.laps)
  const axis = speedAxis(columns)
  const innerW = Math.max(containerWidth - MARGIN.left - MARGIN.right, rows.length * MIN_SLOT)
  const width = innerW + MARGIN.left + MARGIN.right
  const band = bandLayout(innerW, rows.length)
  const y = (v: number) => INNER_H * (1 - (v - axis.min) / (axis.max - axis.min))
  const ticks: number[] = []
  const tickStep = axis.max - axis.min > 40 ? 10 : 5
  for (let t = Math.ceil(axis.min / tickStep) * tickStep; t <= axis.max; t += tickStep) ticks.push(t)

  // One sideways scale for every column, so a wider stack always means more laps at that speed.
  const half = Math.max(1, maxHalfStack(columns))
  const dx = Math.min(5.6, band.bandwidth / 2 / half)
  // A shared km/h row splits into two staggered sub-rows inside its own 1 km/h band (lib/topSpeed.stackLayout), so a
  // row holds 4 dot radii vertically: capping r there (and at under half the sideways spacing) keeps every dot apart.
  const rowPx = INNER_H / (axis.max - axis.min)
  const subDy = rowPx / 4
  const r = Math.max(1.2, Math.min(2.6, dx * 0.45, subDy * 0.9))
  const place = (p: { slot: number; sub: -1 | 0 | 1 }, cx: number, kmhValue: number) => ({
    x: cx + p.slot * dx + (p.sub === 1 ? dx / 2 : 0),
    y: y(speedBin(kmhValue)) + (p.sub === -1 ? 0 : p.sub === 0 ? -subDy : subDy),
  })

  // Heat = the house single-accent rank shading (lib/heat). A few-laps median is not ranked.
  const medianRank = tiedRank(rows.map((d) => (d.few_laps ? null : d.median_kmh)), false)
  const maxRank = tiedRank(rows.map((d) => d.max_kmh), false)
  const best = data.race_max

  const hovered = at ? rows.find((d) => d.driver === at.key) : undefined
  const tip = hovered
    ? {
        title: hovered.constructor ? `${driverName(hovered.driver)}, ${hovered.constructor}` : driverName(hovered.driver),
        lines: [
          `Median ${kmh(hovered.median_kmh)} (${mph(hovered.median_mph)})`,
          `Fastest ${kmh(hovered.max_kmh)} (${mph(hovered.max_mph)}), lap ${hovered.fastest_lap}`,
          `${hovered.n_near} of ${hovered.n_laps} laps within ${data.near_gap_s} s of the car ahead`,
          ...(hovered.few_laps ? [`Only ${hovered.n_laps} clean laps, so listed last`] : []),
        ],
      }
    : null

  // Keyboard: focusing a column opens the same readout, anchored at the column's top.
  const onFocus = (d: TopSpeedDriver) => (e: FocusEvent<SVGGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    pointer.current = { x: rect.left + rect.width / 2 + window.scrollX, y: rect.top + window.scrollY }
    setAt({ key: d.driver, ...pointer.current })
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
        title={<h2 className="font-display text-[2.025rem] font-semibold tracking-tight sm:text-[2.7rem]">Race top speeds</h2>}
        name="Race top speeds"
        note="Highest sampled speed on each clean green-flag lap. Filled = within 1 s of the car ahead at the line, a proxy for a tow."
      />
      <HowToRead lead="One dot per lap: the highest speed the car reached on it.">
        Each dot is one clean green-flag lap: the highest speed the car's telemetry sampled on it, about four readings a
        second, so a peak can read a little low. Dots in the same 1 km/h row spread sideways, so a wider stack means more
        laps at that speed. Filled dots are laps that started or ended within {data.near_gap_s} s of the car ahead at the
        timing line, a proxy for a tow, not a measurement of one. Sorted by median; a driver with fewer than five clean laps
        is faded and listed last. The shading under each figure marks the quickest in that row.
      </HowToRead>
      <Legend />

      <div className="relative">
        <div ref={containerRef} role="region" aria-label="Race top speeds chart, scrolls sideways" tabIndex={0} className="relative overflow-x-auto overscroll-x-contain">
          <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} className="max-w-none" role="group" aria-label="Top speed on every clean race lap, per driver, sorted by median">
            <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
              <text x={-10} y={-14} textAnchor="end" fill="var(--color-muted)" fontSize={12}>km/h</text>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={0} x2={innerW} y1={y(t)} y2={y(t)} stroke="var(--color-border)" strokeDasharray="4 4" />
                  <text x={-10} y={y(t)} textAnchor="end" dominantBaseline="middle" fill="var(--color-muted)" fontSize={14} className="num">{t}</text>
                </g>
              ))}
              <text x={-10} y={MEDIAN_Y + CELL_H / 2} textAnchor="end" dominantBaseline="middle" fill="var(--color-muted)" fontSize={12}>Median</text>
              <text x={-10} y={MAX_Y + CELL_H / 2} textAnchor="end" dominantBaseline="middle" fill="var(--color-muted)" fontSize={12}>Max</text>

              <g className={isScrolling ? 'pointer-events-none' : ''}>
                {rows.map((d, i) => {
                  const cx = band.center(i)
                  const color = resolveTeamColor(d.constructor)
                  const places = stackLayout(d.laps)
                  const medianW = Math.min(band.bandwidth, 30)
                  // Every car that reached the race's top speed is ringed: a tie must not read as one car's record.
                  const isBest = best != null && d.max_kmh === best.kmh
                  const bestLap = isBest ? d.laps.find((l) => l.lap === d.fastest_lap) : undefined
                  const bestIdx = bestLap ? d.laps.indexOf(bestLap) : -1
                  const cellX = cx - band.step / 2 + 2
                  const cellW = band.step - 4
                  return (
                    <g
                      key={d.driver}
                      {...handlers(d.driver)}
                      tabIndex={0}
                      role="img"
                      aria-label={`${driverName(d.driver)}: median ${kmh(d.median_kmh)}, fastest ${kmh(d.max_kmh)}, ${d.n_near} of ${d.n_laps} laps within ${data.near_gap_s} seconds of the car ahead`}
                      onFocus={onFocus(d)}
                      onBlur={() => setAt(null)}
                      className="outline-hidden [&:focus-visible>rect:first-child]:stroke-[var(--color-ink)]"
                    >
                      {/* Full-height catcher over the column, its code and its table cells. */}
                      <rect x={cx - band.step / 2} y={0} width={band.step} height={MAX_Y + CELL_H} fill="transparent" stroke="transparent" strokeWidth={1.5} rx={4} />
                      <g data-row={d.driver} opacity={d.few_laps ? 0.45 : 1}>
                        {d.laps.map((l, li) => {
                          const { x: px, y: py } = place(places[li], cx, l.kmh)
                          return l.near_car_ahead ? (
                            <circle key={l.lap} cx={px} cy={py} r={r} fill={color} />
                          ) : (
                            <circle key={l.lap} cx={px} cy={py} r={r - 0.4} fill="var(--color-surface)" stroke={color} strokeWidth={1.1} />
                          )
                        })}
                        <line x1={cx - medianW / 2} x2={cx + medianW / 2} y1={y(d.median_kmh)} y2={y(d.median_kmh)} stroke="var(--color-ink)" strokeWidth={2} strokeLinecap="round" />
                        {bestIdx >= 0 && (
                          <circle cx={place(places[bestIdx], cx, best!.kmh).x} cy={place(places[bestIdx], cx, best!.kmh).y} r={r + 3.5} fill="none" stroke="var(--color-accent)" strokeWidth={1.75} />
                        )}
                        <text x={cx} y={CODE_Y} textAnchor="middle" fill="var(--color-ink)" fontSize={14} fontWeight={500} className="font-display">{d.driver}</text>
                      </g>
                      <rect x={cellX} y={MEDIAN_Y} width={cellW} height={CELL_H} rx={3} fill={d.few_laps ? 'transparent' : heatBg(medianRank[i], rows.length, 0.3)} />
                      <text x={cx} y={MEDIAN_Y + CELL_H / 2} textAnchor="middle" dominantBaseline="middle" fontSize={12} className="num"
                        fill={d.few_laps ? 'var(--color-muted)' : 'var(--color-ink)'} fontWeight={medianRank[i] === 1 && !d.few_laps ? 700 : 400}>
                        {Math.round(d.median_kmh)}
                      </text>
                      <rect x={cellX} y={MAX_Y} width={cellW} height={CELL_H} rx={3} fill={heatBg(maxRank[i], rows.length, 0.3)} />
                      <text x={cx} y={MAX_Y + CELL_H / 2} textAnchor="middle" dominantBaseline="middle" fontSize={12} className="num"
                        fill="var(--color-ink)" fontWeight={maxRank[i] === 1 ? 700 : 400}>
                        {Math.round(d.max_kmh)}
                      </text>
                    </g>
                  )
                })}
              </g>

              {best && (() => {
                const i = rows.findIndex((d) => d.driver === best.driver)
                if (i < 0) return null
                const cx = band.center(i)
                const anchor = cx > innerW - 60 ? 'end' : cx < 60 ? 'start' : 'middle'
                return (
                  <text x={cx} y={y(speedBin(best.kmh)) - 12} textAnchor={anchor} fill="var(--color-accent-text)" fontSize={12} fontWeight={600} className="num pointer-events-none">
                    {kmh(best.kmh)}
                  </text>
                )
              })()}
            </g>
          </svg>
        </div>
        <ScrollFadeEdge visible={canScrollRight} />
      </div>
      <FollowTip at={at} tip={tip} pointer={pointer} container={containerRef} />

      {/* sr-only on a wrapper: a <table> ignores width:1px and widened a 390px page to 537px. */}
      <div className="sr-only">
      <table>
        <caption>Race top speeds per driver</caption>
        <thead><tr><th>Driver</th><th>Median km/h</th><th>Max km/h</th><th>Laps near the car ahead</th></tr></thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.driver}><td>{driverName(d.driver)}</td><td>{Math.round(d.median_kmh)}</td><td>{Math.round(d.max_kmh)}</td><td>{d.n_near} of {d.n_laps}</td></tr>
          ))}
        </tbody>
      </table>
      </div>

    </m.div>
  )
}
