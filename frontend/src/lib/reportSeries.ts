/** A team's by-round points as runs of neighbouring rounds, so a round with no data leaves a break in its line
 * instead of a stretch drawn across it. */
export function roundRuns<T extends { round: number }>(points: T[], rounds: number[]): T[][] {
  const by = new Map(points.map((p) => [p.round, p]))
  const runs: T[][] = [[]]
  for (const r of rounds) {
    const p = by.get(r)
    if (p) runs[runs.length - 1].push(p)
    else if (runs[runs.length - 1].length) runs.push([])
  }
  return runs.filter((run) => run.length > 0)
}

/** Where the small charts' bottom line sits: the value 95% of readings are within, so one bad round can't flatten
 * every line. Readings beyond it are drawn on the bottom line and marked. */
export function sparkMax(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * 0.95) - 1] || sorted[sorted.length - 1] || 1
}
