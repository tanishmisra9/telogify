// Layout for the race Top speeds dot stacks (pure). Every lap is one dot in a 1 km/h row; dots that share a row spread
// sideways from the column centre (0, +1, -1, +2, -2, ...), so a column's silhouette is the real lap count per km/h, not a
// smoothed density the backend never computed.

export interface SpeedLap {
  lap: number
  kmh: number
  near_car_ahead: boolean
}

/** The km/h row a lap sits in. */
export const speedBin = (kmh: number) => Math.round(kmh)

// Center-out order: 0, +1, -1, +2, -2, ...
const centerOut = (j: number) => (j === 0 ? 0 : j % 2 === 1 ? (j + 1) / 2 : -j / 2)

export interface DotPlace {
  slot: number // sideways position, in dot spacings from the column centre
  sub: -1 | 0 | 1 // -1: alone in its km/h row (centred); 0/1: the upper/lower half of a shared row
}

/**
 * Where each lap's dot sits, aligned with `laps`. A row shared by several laps splits into two staggered sub-rows (still
 * inside that row's 1 km/h band), alternating by lap order, so a crowded row is half as wide and the filled/hollow dots
 * stay apart (a 15-lap row at 52px columns put dots 2.4px apart with a 3.2px diameter).
 */
export function stackLayout(laps: SpeedLap[]): DotPlace[] {
  const count = new Map<number, number>()
  for (const l of laps) count.set(speedBin(l.kmh), (count.get(speedBin(l.kmh)) ?? 0) + 1)
  const seen = new Map<number, number>()
  const out = new Array<DotPlace>(laps.length)
  for (const { l, i } of laps.map((l, i) => ({ l, i })).sort((a, b) => a.l.lap - b.l.lap)) {
    const bin = speedBin(l.kmh)
    const k = seen.get(bin) ?? 0
    seen.set(bin, k + 1)
    out[i] = count.get(bin) === 1 ? { slot: 0, sub: -1 } : { slot: centerOut(Math.floor(k / 2)), sub: (k % 2) as 0 | 1 }
  }
  return out
}

/** The widest half-stack (in slots) over every column, so all columns share one sideways scale and stay comparable. */
export function maxHalfStack(columns: SpeedLap[][]): number {
  let widest = 0
  for (const laps of columns) for (const p of stackLayout(laps)) widest = Math.max(widest, Math.abs(p.slot))
  return widest
}

/** Axis bounds: every lap, padded out to the next multiple of `step` km/h (and at least one step apart). */
export function speedAxis(columns: SpeedLap[][], step = 5): { min: number; max: number } {
  const all = columns.flat().map((l) => l.kmh)
  if (all.length === 0) return { min: 0, max: step }
  const min = Math.floor(Math.min(...all) / step) * step
  const max = Math.ceil(Math.max(...all) / step) * step
  return { min, max: max > min ? max : min + step }
}
