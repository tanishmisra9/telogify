import type { StartRow } from '@/lib/raceStart'
import { useEffect, useState, useSyncExternalStore, useRef } from 'react'

const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

// A plain link to an API file (no fetch), e.g. the season CSV download.
export const apiUrl = (path: string) => `${BASE}${path}`

export interface WeekendSummary {
  // Null when GET /weekends/{year}/{round} falls back to the season schedule for a round that
  // hasn't been ingested yet -- there's no RaceWeekend row to have an id. Always non-null on rows
  // from GET /weekends (ingested only).
  id: number | null
  year: number
  round: number
  event_name: string
  circuit_name: string
  country: string
  // The winner's classified lap count (the one driver for whom that figure is reliable);
  // null before the race session is ingested.
  race_laps: number | null
}

// Every round on a season's calendar, ingested or not -- served by /season/{year}/weekends for
// the Weekends list page. `date_utc` is the scheduled race start (null if the schedule fetch
// failed and this round is only known because it's already ingested); `ingested` distinguishes a
// real, browsable weekend from one that's only a calendar placeholder so far.
export interface SeasonWeekendRow {
  id: number | null
  year: number
  round: number
  event_name: string
  circuit_name: string
  country: string
  date_utc: string | null
  ingested: boolean
}

export interface InsightItem {
  slot: number
  header: string
  explanation_web: string
}

export interface QualiInsightItem extends InsightItem {
  team: string | null
}

// Strongest insight of the most recent analysed weekend (landing live-insight block).
export interface LatestInsight extends InsightItem {
  year: number
  round: number
  event_name: string
}

// Next upcoming race for the landing countdown; null when the season is over / FastF1 is down.
export interface NextRace {
  event_name: string
  round: number
  year: number
  date_utc: string
  country?: string
  location?: string
}

// Landing-page headline stats: total laps analysed and total km of telemetry across every
// ingested weekend of the season.
export interface SeasonStats {
  year: number
  total_laps: number
  total_km: number
}

export interface BoxStats {
  mean: number
  median: number
  q1: number
  q3: number
  whisker_low: number
  whisker_high: number
  outliers: number[]
  n_laps: number
  compounds: string[]
  pace_ceiling: number
}

export interface PaceRow {
  id: string
  label: string
  team: string | null
  gap_to_fastest_s: number
  stats: BoxStats
}

export interface TopSpeedDriver {
  driver: string
  constructor: string | null
  median_kmh: number
  max_kmh: number
  median_mph: number
  max_mph: number
  fastest_lap: number
  n_laps: number
  n_near: number
  // Fewer clean laps than the backend's ranking minimum: listed last and not ranked.
  few_laps: boolean
  laps: { lap: number; kmh: number; near_car_ahead: boolean }[]
}

// GET /weekends/{y}/{r}/race-top-speeds (main race only; `drivers` empty for a round without rows).
export interface RaceTopSpeedData {
  drivers: TopSpeedDriver[]
  race_max: { driver: string; kmh: number; mph: number; lap: number } | null
  near_gap_s: number
}

export interface RaceStartData {
  rows: StartRow[]
  // 200 when the round has 0-200 km/h times, 100 when only 0-100 (Monaco/Baku-style).
  to_kmh?: number
  speed_distance_m?: number
  // Team -> power-unit supply map; empty when it doesn't apply to this season.
  pu_groups?: PuGroup[]
}

export interface PaceData {
  drivers: PaceRow[]
  constructors: PaceRow[]
  stop_counts: Record<string, number>
  stop_count_spread: number
  rank_metric?: 'mean' | 'median'
  excludes_lap_1?: boolean
}

export interface ResultRow {
  position: number | null
  driver: string
  constructor: string | null
  gap_label: string
  // Seconds behind the leader / the car directly ahead; null for a car with no honest figure (lapped, retired,
  // no time). Absent on an API that predates them.
  gap_to_leader_s?: number | null
  interval_s?: number | null
  points: number
  strategy: string
  // Race-graphic fields; all optional because Vercel deploys ~2 min before Railway (an older API omits them).
  status?: string | null // as stored: Finished / Lapped / Retired / ...; null on a degraded (position-only) round
  laps_down?: number | null
  lapped_gap_s?: number | null // Lapped cars only: seconds behind the leader when both had completed this car's last lap
  grid?: number | null // starting slot: the official grid when `grid_source` is 'official', else the classified qualifying position
  grid_source?: 'official' | 'qualifying'
  pit_lane?: boolean // started from the pit lane (official grid 0): not a slot, so `grid` and `places_gained` are null
  places_gained?: number | null // grid - finish for a classified finisher with a grid, else null
  stints?: ResultStint[]
}

// One published figure and the exact tool-return row it traces to (GET /insights/traced), for /how-it-works.
export interface TracedExample {
  year: number
  round: number
  event_name: string
  header: string
  explanation_web: string
  traced: string // the figure as published, e.g. "0.167"
  traced_with_unit: string // e.g. "0.167 seconds"
  raw: string // the logged value, unrounded
  key: string // the field it came from
  tool: string
  args: Record<string, unknown>
  row: Record<string, string | number | boolean | null>
}

export interface SessionInfo {
  session_type: string
  // "loaded": ingested. "unavailable": scheduled start + a stale buffer has passed with no
  // ingested row -- either cancelled or a stuck ingest (indistinguishable from here, so the
  // UI copy is honest under both). null: still upcoming or running. Computed server-side per
  // response, not persisted, so it self-corrects once a late session actually ingests.
  status: 'loaded' | 'unavailable' | null
  // Scheduled UTC start, for counting down to a session that hasn't happened yet; null if
  // FastF1's schedule doesn't have one (falls back to ingested-only sessions with no date).
  date_utc: string | null
}

export interface SectorDominanceRow {
  sector: number
  constructor: string | null
  best_time_s: number
  margin_s: number | null
}

export interface SectorBestRow {
  driver: string
  constructor: string | null
  sector: number
  best_time_s: number
  session_type: string
}

export interface SectorsData {
  indicative: boolean
  // Optional: Vercel deploys before Railway. null = all practice sessions pooled.
  session?: string | null
  drivers: SectorBestRow[]
  dominance: SectorDominanceRow[]
}

export interface TopSpeedRow {
  driver: string
  constructor: string | null
  max_speed_kmh: number
  max_speed_mph: number
  session_type: string
}

export interface TopSpeedsData {
  indicative: boolean
  session?: string | null
  drivers: TopSpeedRow[]
}

export interface PracticeRankingRow {
  constructor: string
  rank: number | null
  theoretical_lap_s: number | null
  gap_s: number | null
  sector_gap_s: Record<'1' | '2' | '3', number | null>
  top_speed_kmh: number | null
  top_speed_mph: number | null
  form_places: number | null
}

export interface PracticeRankingData {
  session: string | null
  form_from: string | null
  form_to: string | null
  rows: PracticeRankingRow[]
}

export type DragLabel = 'efficient, low drag' | 'draggy, high-downforce' | 'lacks efficiency' | 'balanced'

export interface CarCharacterRow {
  constructor: string
  driver: string
  lap_time_s: number
  top_speed_kmh: number
  min_speed_kmh: number
  full_throttle_pct: number
  fastest_corner_kmh: number | null
  drag_label: DragLabel
  is_top_speed_leader: boolean
  is_corner_speed_leader: boolean
  is_grip_leader: boolean
}

export interface QualiCharacterData {
  session_type: string | null
  rows: CarCharacterRow[]
  fastest_corner_number: number | null
  sector_dominance: SectorDominanceRow[]
}

export interface QualiTraceDriver {
  driver: string
  constructor: string | null
  lap_time_s: number | null
  // Official classification position; null for a traced driver the results don't classify.
  position: number | null
  is_pole: boolean
  // Resampled onto grid_m by lap fraction: each point is real telemetry at that fraction of the
  // driver's own lap, so the final point is their finish line (see analysis/quali_trace.py).
  speed_kmh: number[]
  throttle_pct: number[]
  delta_s: number[]
}

export interface QualiTraceUnavailable {
  driver: string
  constructor: string | null
  position: number | null
  best_lap_s: number | null
}

export interface QualiTraceCorner {
  number: number
  distance_m: number
  // Distinguishes chicane/hairpin sub-apexes that share a number (e.g. "1" and "1A").
  letter: string
}

export interface QualiTraceData {
  session_type: string | null
  grid_m: number[]
  corners: QualiTraceCorner[]
  // Ordered by official qualifying classification: drivers[0]/[1] are P1/P2. `delta_s` is
  // measured against the stored reference lap, so the gap between any two drivers is the
  // difference of their two `delta_s` series (exact: both sit on one fraction-aligned grid).
  drivers: QualiTraceDriver[]
  // Everyone in the results with no trace. `best_lap_s` set = they set a time but its telemetry
  // wasn't usable; null = they set no time at all.
  unavailable: QualiTraceUnavailable[]
  // The official pole sitter and their Q3 time. When their lap telemetry was scrubbed they are
  // still named here but absent from `drivers` (and no driver has is_pole).
  pole_driver: string | null
  pole_lap_time_s: number | null
}

export interface DegradationFit {
  constructor: string
  compound: string
  slope_s_per_lap: number
  intercept_s: number
  cost_at_reference_s: number
  n_laps: number
  flagged: boolean
}

export interface DegradationPoint {
  constructor: string
  compound: string
  tyre_age: number
  lap_time_s: number
}

export interface DegradationData {
  reference_age_laps: number | null
  points: DegradationPoint[]
  fits: DegradationFit[]
}

export interface MetricAgg {
  mean: number | null
  spread: number | null
  n: number
}

export interface TrendPoint {
  round: number
  value: number
}

// Rank movement for one Gap-by-round tab: the recency-weighted season figure (in the chart's own units)
// and places gained (+) or lost (-) on recent form vs the whole season (null below 4 rounds).
export interface FormMove {
  weighted: number | null
  rank_weighted: number
  rank_flat: number
  form_places: number | null
}

export interface SeasonConstructorRow {
  constructor: string
  overall_rank: number | null
  overall_gap_s: number | null
  pace_gap: MetricAgg
  quali_gap_pct: MetricAgg
  top_speed_deficit_kmh: number | null
  top_speed_deficit_mph: number | null
  sector_dominance_count: number
  tyre_deg_s_per_lap: number | null
  trend: { pace: TrendPoint[]; quali: TrendPoint[]; cumulative: TrendPoint[] }
  // Absent on an API that predates it; null for a tab the team has no data on.
  form?: Partial<Record<'pace' | 'quali' | 'cumulative', FormMove | null>>
  confidence: 'low' | 'med' | 'high'
}

export interface SeasonRound {
  round: number
  event_name: string
}

export interface SeasonSnapshot {
  year: number
  rounds: SeasonRound[]
  constructors: SeasonConstructorRow[]
}

/** {constructor: [[speed_kmh, longitudinal_accel_ms2], ...]}, pooled across the season. */
export type SeasonDeploymentScatter = Record<string, [number, number][]>

// The season's team -> power-unit-manufacturer supply map, served so it can change year to
// year without a frontend deploy (backend/telogify/analysis/season_deployment.py PU_GROUPS).
export interface PuGroup {
  name: string // power-unit manufacturer, e.g. "Mercedes"
  works_team: string // team whose color marks the row
  teams: string[] // constructors running this PU
}

export interface SeasonDeploymentInsightItem extends InsightItem {
  pu: string
  works_team: string
  teams: string[]
}

export interface SeasonStartPoint {
  round: number
  // 200: gap on the full 0-200 km/h time; 100: that round only had 0-100 (plotted, but kept out
  // of the weighted gap and the ranks because the two scales differ).
  metric: 100 | 200
  gap_pct: number // % slower than that round's best group
  gap_s: number
  n_cars: number
  // Standing starts combined into this round's point (2 after a red-flag restart). Absent on an older API build.
  n_starts?: number
}

export interface SeasonStartRow {
  key: string
  label: string
  color_team: string
  points: SeasonStartPoint[]
  weighted_gap_pct: number | null
  flat_gap_pct: number | null
  rank_weighted: number | null
  rank_flat: number | null
  // Places gained (+) or lost (-) on recent form vs the whole season; null below 4 rounds.
  form_places: number | null
  n_rounds: number
}

export interface SeasonStartData {
  rounds: SeasonRound[]
  views: { teams?: { rows: SeasonStartRow[] }; pu?: { rows: SeasonStartRow[] } }
}
// GET /season/{year}/wrap: the season's headline figures (the finale digest's six) plus how far it has got.
// `complete` = the calendar's final round has raced (backend schedule.is_final_round); `rounds_total` is null
// when the calendar couldn't be fetched.
export interface SeasonProgress {
  rounds_done: number
  rounds_total: number | null
  complete: boolean
}
export interface SeasonWrap {
  year: number
  total_laps: number
  total_km: number | null
  corner_passes: number
  sessions: number
  car_launches: number
  insights: number
  progress: SeasonProgress
}

// GET /season/{year}/podiums: each analysed round's main-race top three, in calendar order.
export interface SeasonPodium {
  round: number
  event_name: string
  // constructor is null when the feed had no team name (ingest stores a missing name as NULL, never the text "None").
  podium: { position: number; driver: string; constructor: string | null }[]
}

// One power unit in the Deployment ranking table (backend analysis/season_deployment.py build_ranking).
export interface DeploymentRankingRow {
  pu: string
  works_team: string
  rank: number
  score: number | null // mean of the punch and hold bands, m/s^2
  gap: number | null // m/s^2 behind the best package
  form_places: number | null // places gained (+) or lost (-) on recent rounds vs the whole season; null below 4 rounds
  rank_weighted: number | null
  rank_flat: number | null
}

export interface SeasonDeployment {
  scatter: SeasonDeploymentScatter
  // Absent on an API that predates it, and empty for a year the power-unit supply map doesn't describe.
  ranking?: DeploymentRankingRow[]
  pu_groups: PuGroup[]
  // LLM-written verdict per power-unit manufacturer, ranked best to worst (slot = rank);
  // empty until `telogify run-season-deployment` has generated one for this year.
  insights: SeasonDeploymentInsightItem[]
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`)
  if (!res.ok) throw new Error(`${res.status}`)
  return res.json() as Promise<T>
}

// Same error contract as apiGet on purpose: `error.message` is the bare status string. The
// subscribe endpoints answer every semantic outcome as 200 + {status}, matching how /subscribe
// has always replied, so the only cases that throw here are the genuinely exceptional ones
// (429, 5xx) and the caller needs exactly one error state for them, not a typed error class.
export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  if (!res.ok) throw new Error(`${res.status}`)
  return res.json() as Promise<T>
}

// Global in-flight count across every useApi call, so the Footer/BackToTopButton (lib/api.ts is
// the one choke point every page's fetches already go through) can hide themselves while
// anything on the page is still loading, without each page having to opt in individually.
// Failed requests still decrement (the existing .finally below runs on the error path too), so
// this can't get stuck.
let pendingRequests = 0

// "Settled" is a debounced latch derived from pendingRequests, not the raw count -- a plain
// `pendingRequests > 0` boolean starts at `false` before any effect has run (so the footer paints
// visible on first frame, then hides once fetches start), and a page's fetches often land in
// separate waves (e.g. `/weekends` resolving while a route's own data is still loading), each gap
// between waves re-showing it. `settled` instead starts false and only flips true once
// pendingRequests has read 0 continuously for SETTLE_DEBOUNCE_MS, collapsing those waves into one
// transition; it flips back to false the instant a new request starts.
// The only chained fetch in the app (SeasonStats' /weekends -> /season/{year}/stats) measures a
// ~2ms gap in practice -- a React render tick, not a network round trip, so it doesn't grow on a
// slow connection. 100ms keeps ~50x margin over that while roughly halving the wait a reader
// feels on every load (was 200ms, chosen without measuring what gap it actually needed to bridge).
const SETTLE_DEBOUNCE_MS = 100
let settled = false
let settleTimer: ReturnType<typeof setTimeout> | null = null
let settleKicked = false
const settledListeners = new Set<() => void>()

function notifySettled() {
  for (const listener of settledListeners) listener()
}

function scheduleSettleCheck() {
  if (settleTimer) {
    clearTimeout(settleTimer)
    settleTimer = null
  }
  if (pendingRequests > 0) {
    if (settled) {
      settled = false
      notifySettled()
    }
    return
  }
  settleTimer = setTimeout(() => {
    settleTimer = null
    if (!settled) {
      settled = true
      notifySettled()
    }
  }, SETTLE_DEBOUNCE_MS)
}

export function useAppSettled(): boolean {
  return useSyncExternalStore(
    (listener) => {
      settledListeners.add(listener)
      // A route with zero fetches of its own (e.g. /subscribe) never triggers the
      // increment/decrement path below, so nothing would ever start the debounce timer for it.
      // Kick it once, on the very first subscriber the app ever gets, so that case still settles
      // after SETTLE_DEBOUNCE_MS instead of hanging at `false` forever.
      if (!settleKicked) {
        settleKicked = true
        scheduleSettleCheck()
      }
      return () => settledListeners.delete(listener)
    },
    () => settled,
  )
}

// Registers a manual pending contribution for the lifetime of the calling component, for
// anything that should count toward useAppSettled() but isn't a useApi fetch -- e.g. a
// React.lazy route chunk still downloading (see App.tsx's RouteChunkGate).
export function usePendingWhileMounted(): void {
  useEffect(() => {
    pendingRequests++
    scheduleSettleCheck()
    return () => {
      pendingRequests--
      scheduleSettleCheck()
    }
  }, [])
}

// path may be null to defer fetching (e.g. until a route param or another fetch resolves
// the real path); loading starts false in that case since nothing is in flight.
/** Only the query changed (a session switch under content already on screen). Such a fetch stays out of the settled
 * count, or the footer and back-to-top button vanish and replay their reveal on every click. The same path twice is NOT
 * one: that is StrictMode re-running the first load. */
export function isRefetch(previous: string | null, next: string): boolean {
  return previous !== null && previous !== next && previous.split('?')[0] === next.split('?')[0]
}

// `deferred`: a hook whose path STARTS null and only becomes real later because of something the reader did (the window
// was widened past a breakpoint) stays out of the settled count. Counting it made the footer and back-to-top vanish and
// replay their reveal on a rotate. A hook that has a path at mount is tracked as usual.
export function useApi<T>(path: string | null, { deferred = false }: { deferred?: boolean } = {}) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(path !== null)
  const lastPath = useRef<string | null>(null)
  const startedNull = useRef(path === null)

  useEffect(() => {
    if (path === null) {
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    const tracked = !(deferred && startedNull.current) && !isRefetch(lastPath.current, path)
    lastPath.current = path
    if (tracked) {
      pendingRequests++
      scheduleSettleCheck()
    }
    apiGet<T>(path)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e) => alive && setError(String(e)))
      .finally(() => {
        if (tracked) {
          pendingRequests--
          scheduleSettleCheck()
        }
        alive && setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [path, deferred])

  return { data, error, loading }
}

// A weekend's page, or the index when there is none to open yet. The two hooks below choose the weekend.
export function latestWeekendPath(latest: { year: number; round: number } | null | undefined): string {
  return latest ? `/weekends/${latest.year}/${latest.round}` : '/weekends'
}

// The newest ANALYSED weekend (`/insights/latest`): a round can have data loaded long before it has anything to
// read. Falls back to the index while the lookup is in flight, so the link is never dead.
export function useLatestWeekendPath(): string {
  return latestWeekendPath(useApi<{ year: number; round: number }>('/insights/latest').data)
}

// The weekend underway, else the last one raced: `/weekends` lists, oldest first, only weekends with a loaded
// session, so its last row can be a Friday with no insights yet. Links that promise insights use the hook above.
export function useCurrentWeekendPath(): string {
  const { data } = useApi<WeekendSummary[]>('/weekends')
  return latestWeekendPath(data?.[data.length - 1])
}

export interface QualiSegmentRow {
  driver: string
  constructor: string | null
  position: number | null
  // Null = the car reached this segment but set no time in it.
  time_s: number | null
  gap_to_fastest_s: number | null
  // Seconds to the cut: negative = through by that margin, positive = out by it. Null for the last segment.
  gap_to_cut_s: number | null
  advanced: boolean | null
}

export interface QualiSegment {
  name: string // Q3 / Q2 / Q1 (SQ3 / SQ2 / SQ1 for sprint qualifying), top band first
  fastest_s: number | null
  // The slowest time that went through to the next segment (null for the last segment).
  cut_s: number | null
  rows: QualiSegmentRow[]
}

export interface QualiSegmentsData {
  session_type: string | null
  segments: QualiSegment[]
}

export interface ResultStint {
  compound: string | null // null = no known tyre data for that stint
  lap_start: number
  lap_end: number
}

/** Next year, once the newest analysed season is over (signup then offers its first race); otherwise null. */
export function useNextSeasonYear(): number | null {
  const latest = useApi<LatestInsight>('/insights/latest')
  const wrap = useApi<SeasonWrap>(latest.data ? `/season/${latest.data.year}/wrap` : null)
  return wrap.data?.progress.complete ? wrap.data.year + 1 : null
}
