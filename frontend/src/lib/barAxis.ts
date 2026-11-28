// Outlier clip for the practice sector bars. A driver with no representative lap (2026 Las Vegas FP1: three reserves
// whose "best" S2/S3 came from out/in laps, 22 to 33 s off) stretched the scale until the whole field was a sliver.
// Nothing is dropped: the bar is cut at the ceiling, marked, and keeps its real figure.

const FENCE_IQRS = 3 // Q3 + this many IQRs: the usual "far out" fence
// The far value must also be this many fences out. 3 x IQR alone clips honest gaps (2026 R1 S2: +1.49s, fence 1.28s).
const TRIGGER_RATIO = 2
const ROOM = 1.15 // the clipped scale ends this far past the largest unclipped value, so a cut bar stands apart

function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q
  const lo = Math.floor(i)
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo)
}

/** The value the axis should stop at, or null when nothing needs clipping. `values` are gaps: 0 is the best. */
export function clipCeiling(values: number[]): number | null {
  if (values.length < 4) return null
  const v = [...values].sort((a, b) => a - b)
  const q3 = quantile(v, 0.75)
  const fence = q3 + FENCE_IQRS * (q3 - quantile(v, 0.25))
  if (v[v.length - 1] <= TRIGGER_RATIO * fence) return null
  const ceiling = Math.max(...v.filter((x) => x <= fence)) * ROOM
  return ceiling > 0 ? ceiling : null // everyone tied with the best: clipping would leave an empty scale
}
