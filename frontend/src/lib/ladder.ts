// Pure geometry shared by the qualifying segment ladder and the race results graphic (hand-rolled SVG, no chart
// library). Kept free of React so the maths is unit-tested.

export const ROW_H = 28
// A finger needs a bigger target than a cursor: rows are this tall on a device with no hover (the guideline is 44; a dense chart
// of 22-48 rows would grow by ~half a screen at 44, so this is the compromise).
export const TOUCH_ROW_H = 40
export const rowHeight = (canHover: boolean): number => (canHover ? ROW_H : TOUCH_ROW_H)
export const STRIP_H = 58 // `layoutBands`' default header height; both charts pass their own per band
export const BAND_GAP = 14

export interface BandBox {
  top: number
  rowsTop: number // y of the first row
  height: number
}

/** Stack bands top to bottom. One entry per band, sized by its row count; `height` is the whole stack. `stripHs` overrides a
 * band's header height (a band with no title needs only a little room, not a full strip of dead space); `rowH` is the row height. */
export function layoutBands(rowCounts: number[], top = 0, stripHs?: number[], rowH = ROW_H): { bands: BandBox[]; height: number } {
  const bands: BandBox[] = []
  let y = top
  rowCounts.forEach((n, i) => {
    const strip = stripHs?.[i] ?? STRIP_H
    const height = strip + n * rowH
    bands.push({ top: y, rowsTop: y + strip, height })
    y += height + BAND_GAP
  })
  return { bands, height: Math.max(top, y - BAND_GAP) }
}

export function scaleLinear(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const span = d1 - d0
  return (v) => (span === 0 ? (r0 + r1) / 2 : r0 + ((v - d0) / span) * (r1 - r0))
}

// Average advance of the 13px label face: a rough figure, used to leave room for the codes in the strategy view.
export const CHAR_W = 7.6
export const textWidth = (chars: number) => chars * CHAR_W

export type ColKind = 'lead' | 'lapped' | 'out'

// Minimum px a column needs and its share of any extra width. The lead column carries real-gap scaling and a long figure
// (the winner's total time), a lapped column only a code and "P12", the out column a code and "DNF".
const COL: Record<ColKind, { min: number; weight: number }> = {
  lead: { min: 300, weight: 2 },
  lapped: { min: 150, weight: 1 },
  out: { min: 96, weight: 0.7 },
}

/** How many laps-down columns fit beside the lead lap (and the out column) at this width. 0 means none: stack instead. */
export function maxLappedColumns(width: number, hasOut: boolean, pad = 16): number {
  const room = width - 2 * pad - COL.lead.min - (hasOut ? COL.out.min : 0)
  return Math.max(0, Math.floor(room / COL.lapped.min))
}

/** Widths for columns side by side, or null when they do not all fit (the caller stacks them as bands). Computed from the
 * real width and the real column kinds, not a breakpoint: a race with +5 laps fits later than one with +2. */
export function columnWidths(width: number, kinds: ColKind[], pad = 16): number[] | null {
  if (kinds.length === 0) return null
  const avail = width - 2 * pad
  const mins = kinds.map((k) => COL[k].min)
  const total = mins.reduce((a, b) => a + b, 0)
  if (total > avail) return null
  const weights = kinds.reduce((a, k) => a + COL[k].weight, 0)
  return kinds.map((k, i) => mins[i] + ((avail - total) * COL[k].weight) / weights)
}

// Shared-row ("lane") layout: each group of cars gets its own left-to-right scale and cars share rows.
export const LANE_H = 22
export const TOUCH_LANE_H = 32
export const laneHeight = (canHover: boolean): number => (canHover ? LANE_H : TOUCH_LANE_H)
/** Clear space between two cars in one lane: wider for a finger, so neighbours stay separate taps. */
export const laneGap = (canHover: boolean): number => (canHover ? 4 : 10)

/** Put each item (left edge `x`, width `w`) in the first lane whose last item ends at least `gap` before it, taking
 * items left to right. Returns each item's lane, in the order given. Two items in a lane never overlap. */
export function packLanes(items: { x: number; w: number }[], gap: number): number[] {
  const ends: number[] = []
  const lanes = new Array<number>(items.length)
  const order = items.map((_, i) => i).sort((a, b) => items[a].x - items[b].x || a - b)
  for (const i of order) {
    const { x, w } = items[i]
    let lane = ends.findIndex((end) => x - end >= gap)
    if (lane < 0) lane = ends.length
    ends[lane] = x + w
    lanes[i] = lane
  }
  return lanes
}

// A lone slow car squashes everyone else into a corner. Clip only when it is more than this many times as far from
// the fastest as the second slowest (2026 data: 3 of 78 qualifying segments; lapped race groups reach 27x).
const OUTLIER_RATIO = 2
const OUTLIER_ROOM = 1.15 // the clipped scale ends this far past the second slowest, so the pinned car stands apart

/** The right end of a group's scale: the slowest value, unless it is a lone outlier. A value beyond the end is pinned
 * there by the caller (with a break mark), never dropped.
 * ponytail: two equally slow outliers are not clipped; compare against a percentile if that shows up. */
export function spreadMax(values: number[]): number {
  const v = [...values].sort((a, b) => a - b)
  const last = v[v.length - 1]
  if (v.length < 3) return last
  const second = v[v.length - 2] - v[0]
  // second == 0 (everyone else tied with the fastest): clipping would make an empty scale
  return second > 0 && last - v[0] > OUTLIER_RATIO * second ? v[0] + second * OUTLIER_ROOM : last
}

const TICK_STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120]
// only reached by the fallback below, for a group tighter than the ordinary steps
const FINE_STEPS = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05]
const FALLBACK_FROM = 0.8 // the fallback tick sits this far along or later, clear of a label at the start
const tickValue = (i: number, step: number) => Math.round(i * step * 1000) / 1000 + 0 // + 0 turns -0 into 0

/** Round ticks inside [lo, hi]. The domain is never rounded outward, so the cars use the whole width. A group with a
 * real spread ALWAYS gets a tick past its middle: cars carry no figures, so a scale with no tick cannot be read. */
export function spreadTicks(lo: number, hi: number, maxIntervals: number): number[] {
  const step = TICK_STEPS.find((s) => (hi - lo) / s <= Math.max(1, maxIntervals)) ?? 120
  const ticks: number[] = []
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + 1e-9; i++) ticks.push(tickValue(i, step))
  // with room for only one interval the ordinary tick can land close enough to the start to hit its label: use the fallback
  if (hi <= lo || (maxIntervals >= 2 && ticks.some((t) => t > lo + (hi - lo) / 2))) return ticks
  // too narrow for the ordinary steps: one tick on the roundest value near the far end, plus the start if it was round
  const start = ticks[0] === lo ? [lo] : []
  for (const s of [...FINE_STEPS, ...TICK_STEPS].reverse()) {
    const i = Math.floor(hi / s + 1e-9)
    if (i * s >= lo + (hi - lo) * FALLBACK_FROM - 1e-9) return [...start, tickValue(i, s)]
  }
  return ticks
}

// A car with its label: nose at the left edge, then the body, then the label to the right (never flipped).
export const CODE_W = 31 // three capitals at 13px, measured generously
/** Room for a figure after the code: its leading gap plus its characters in the 12px mono face. */
export const figWidth = (figure: string) => 5 + figure.length * 7.4
export const BREAK_W = 14 // room left of a pinned outlier's nose for its break mark

/** One group's own left-to-right scale, from its fastest value to `spreadMax`. It ends early enough that the widest
 * item (`maxW`) still fits left of `x1`, so every label sits on the right. A group with one distinct value sits at x0.
 * `reach` is a value the scale must show unclipped (the qualifying cutoff, which can itself be the lone slow time). */
export function groupScale(values: number[], x0: number, x1: number, maxW: number, reach = -Infinity) {
  const lo = Math.min(...values)
  const hi = Math.max(spreadMax(values), reach)
  const end = Math.max(x0, x1 - maxW)
  const scale = scaleLinear(lo, hi, x0, end)
  return {
    lo,
    hi,
    end,
    xOf: (v: number) => (hi === lo ? x0 : scale(Math.min(v, hi))),
    clipped: (v: number) => v > hi,
  }
}
