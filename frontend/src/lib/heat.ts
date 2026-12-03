// Restrained heatmap: rank each column, then shade with ink at an opacity proportional to rank,
// so the eye finds the extremes without a second hue. Ink, not the red accent: red is reserved
// for figures the insights cite, and a red cell beside a red Ferrari row read as a third meaning.
// Ink is near-black by day and paper-white at night, so the shade always moves away from the page.
//
// The falloff is cubic, not linear: a linear ramp puts visible color on nearly every cell
// in an 11-row table (2nd place reads almost as strong as 1st), which turns the table into
// a wash of pink instead of a scan aid. Cubing `t` keeps only the real standouts (top 2-3)
// legible and lets the rest fade toward transparent almost immediately.

export function rankDesc(values: (number | null)[]): number[] {
  const indexed = values.map((v, i) => ({ v: v ?? -Infinity, i }))
  indexed.sort((a, b) => b.v - a.v)
  const ranks = new Array(values.length).fill(0)
  indexed.forEach(({ i }, position) => (ranks[i] = position + 1))
  return ranks
}

/** Rank where the lowest value is best (e.g. lap time). */
export function rankAsc(values: (number | null)[]): number[] {
  return rankDesc(values.map((v) => (v == null ? null : -v)))
}

/** 1 + how many values are strictly better, so equal figures get equal ranks (and shades). null ranks after every number. */
export function tiedRank(values: (number | null)[], lowerIsBetter: boolean): number[] {
  const score = (v: number | null) => (v == null ? -Infinity : lowerIsBetter ? -v : v)
  return values.map((v) => 1 + values.filter((o) => score(o) > score(v)).length)
}

export function heatBg(rank: number, total: number, opacityMax = 0.22): string {
  if (total <= 1) return 'transparent'
  const t = 1 - (rank - 1) / (total - 1)
  const pct = Math.round(t * t * t * opacityMax * 100)
  return `color-mix(in oklch, var(--color-ink) ${pct}%, transparent)`
}
