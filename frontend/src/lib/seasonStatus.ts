import type { SeasonProgress } from '@/lib/api'

// The backend's season.MIN_ROUNDS_FOR_FORM: form arrows need this many rounds.
export const MIN_ROUNDS_FOR_FORM = 4

/** The Trends page's line under the heading. Never claims "all" rounds unless every scheduled round is in
 * (a race held back for incomplete results leaves rounds_done short of rounds_total even when complete). */
export function seasonStatusLine(p: SeasonProgress | null | undefined): string {
  if (!p || p.rounds_done === 0) return 'How the teams compare on pace, race starts and acceleration, across the season.'
  const { rounds_done: done, rounds_total: total } = p
  const n = `${done} round${done === 1 ? '' : 's'}`
  if (p.complete) {
    return `Final: ${done === total ? `all ${n}` : n}. How the teams compare on pace, race starts and acceleration.`
  }
  const where = total ? `After ${done} of ${total} rounds` : `After ${n}`
  const settle = done < MIN_ROUNDS_FOR_FORM ? ` Form arrows appear after ${MIN_ROUNDS_FOR_FORM} rounds.` : ''
  return `${where}. How the teams compare on pace, race starts and acceleration.${settle}`
}

/** Distinct years, newest first. */
export function seasonYears(rows: { year: number }[]): number[] {
  return [...new Set(rows.map((r) => r.year))].sort((a, b) => b - a)
}

/** The six season figures, worded exactly like the finale digest (email._season_wrap_figures): km is the exact
 * laps x official lap length sum, whole km, left out when unknown or 0. */
export function seasonFigures(w: {
  total_laps: number
  total_km: number | null
  corner_passes: number
  sessions: number
  car_launches: number
  insights: number
}): { value: string; label: string }[] {
  const fmt = (n: number) => n.toLocaleString('en-US')
  const km = Math.round(w.total_km ?? 0)
  return [
    { value: fmt(w.total_laps), label: 'clean laps' },
    ...(km ? [{ value: fmt(km), label: 'km of running' }] : []),
    { value: fmt(w.corner_passes), label: 'corner passes analysed' },
    { value: fmt(w.sessions), label: 'sessions' },
    { value: fmt(w.car_launches), label: 'car launches timed' },
    { value: fmt(w.insights), label: 'insights written' },
  ]
}

/** The Weekends list's default-open year: the newest year with an ANALYSED round. In January next year's calendar is
 * published before any of it has run, and opening that (all upcoming) year would hide the season just finished. */
export function defaultOpenYear(rows: { year: number; ingested: boolean }[]): number | undefined {
  const ingested = rows.filter((r) => r.ingested).map((r) => r.year)
  return ingested.length ? Math.max(...ingested) : seasonYears(rows)[0]
}

/** A not-yet-analysed round's label: "Upcoming" only while its race is still ahead. A raced round can wait on data
 * (results held back until FastF1's are complete), and calling it upcoming would be false. */
export function pendingLabel(dateUtc: string | null, now: Date = new Date()): string {
  return dateUtc && new Date(dateUtc) <= now ? 'Not analysed yet' : 'Upcoming'
}

/** "6 Dec" from a scheduled race start (UTC, so the date never shifts with the reader's timezone). */
export const shortRaceDate = (dateUtc: string) =>
  new Date(dateUtc).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** The row's one line of plain text: "6 Dec, upcoming". Just the label when the round has no date. */
export const pendingLine = (dateUtc: string | null, now: Date = new Date()): string =>
  dateUtc ? `${shortRaceDate(dateUtc)}, ${pendingLabel(dateUtc, now).toLowerCase()}` : pendingLabel(dateUtc, now)
