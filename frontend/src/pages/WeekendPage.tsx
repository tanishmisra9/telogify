import { useEffect, useState } from 'react'
import { JumpLinks } from '@/components/JumpLinks'
import { SubscribeCta } from '@/components/SubscribeCta'
import { WeekendPager } from '@/components/WeekendPager'
import { useTitle } from '@/lib/useTitle'
import { AnimatePresence, m } from 'framer-motion'
import { Link, useParams } from 'react-router-dom'
import { BackToTopButton } from '@/components/BackToTopButton'
import { BarChart } from '@/components/BarChart'
import { BlurFade } from '@/components/BlurFade'
import { ChartTabs } from '@/components/ChartTabs'
import { CountdownPanel } from '@/components/CountdownPanel'
import { DegradationChart } from '@/components/DegradationChart'
import { DesktopOnlyNote } from '@/components/DesktopOnlyNote'
import { CardHeader } from '@/components/ExportButton'
import { FightToPoleChart } from '@/components/FightToPoleChart'
import { Insight } from '@/components/Insight'
import { LoadFailed } from '@/components/LoadFailed'
import { LoadingSwap } from '@/components/LoadingSwap'
import { PaceSpreadChart } from '@/components/PaceSpreadChart'
import { PracticeTeamRanking } from '@/components/PracticeTeamRanking'
import { QualiCharacterTable } from '@/components/QualiCharacterTable'
import { QualiSegmentsChart } from '@/components/QualiSegmentsChart'
import { RaceStartChart } from '@/components/RaceStartChart'
import { RaceTopSpeedChart } from '@/components/RaceTopSpeedChart'
import { RaceResultsChart } from '@/components/RaceResultsChart'
import { Results } from '@/components/Results'
import { ScrollReveal } from '@/components/ScrollReveal'
import { SectionNav, type NavSection } from '@/components/SectionNav'
import { CollapsibleSection, setAllSections } from '@/components/SectionTitle'
import { Skeleton, SkeletonCard } from '@/components/Skeleton'
import { Tooltip } from '@/components/Tooltip'
import { ExportSource } from '@/lib/exportSource'
import { useIsMobile } from '@/lib/useIsMobile'
import { nextCountdownSession } from '@/lib/nextCountdown'
import { clipCeiling } from '@/lib/barAxis'
import { expandTransition } from '@/lib/motion'
import { practiceViewLabel } from '@/lib/practice'
import { availableViews } from '@/lib/raceResults'
import {
  useApi,
  useLatestWeekendPath,
  type DegradationData,
  type InsightItem,
  type PaceData,
  type PracticeRankingData,
  type QualiCharacterData,
  type QualiInsightItem,
  type QualiSegmentsData,
  type QualiTraceData,
  type RaceStartData,
  type RaceTopSpeedData,
  type ResultRow,
  type SectorBestRow,
  type SectorsData,
  type SessionInfo,
  type TopSpeedRow,
  type TopSpeedsData,
  type WeekendSummary,
} from '@/lib/api'

const PRACTICE_CODES = ['FP1', 'FP2', 'FP3']

function formatSessionDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
}

function PracticeSectorChart({ sector, rows }: { sector: number; rows: SectorBestRow[] }) {
  const sorted = rows.filter((r) => r.sector === sector).sort((a, b) => a.best_time_s - b.best_time_s)
  if (sorted.length === 0) return null

  const fastest = sorted[0].best_time_s
  const bars = sorted.map((r, i) => ({
    id: r.driver,
    label: r.driver,
    // No driver can be faster than `fastest` by definition; clamp away the floating-point noise
    // that otherwise shows up as e.g. "-0.000s" on the leader's own row or the axis's zero tick.
    value: Math.max(0, r.best_time_s - fastest),
    // Only the leader shows its absolute time; everyone else falls back to `value` (the gap).
    displayValue: i === 0 ? r.best_time_s : undefined,
    team: r.constructor,
  }))

  return (
    <div>
      <h3 className="mb-2 text-[1.35rem] font-semibold text-ink">Sector {sector}</h3>
      <BarChart
        rows={bars}
        label={`Sector ${sector}: best sector time per driver, as a gap to the fastest`}
        formatValue={(v, row) => (row.displayValue != null ? `${v.toFixed(3)}s` : `+${v.toFixed(3)}s`)}
        clippedLabel={(v) => `+${v.toFixed(1)}s`}
      />
    </div>
  )
}

function PracticeSectors({ data }: { data: SectorsData }) {
  if (data.drivers.length === 0) {
    return <p className="text-sm text-muted">No practice sector data yet.</p>
  }

  const anyClipped = [1, 2, 3].some((sector) => {
    const times = data.drivers.filter((r) => r.sector === sector).map((r) => r.best_time_s)
    const fastest = Math.min(...times)
    return clipCeiling(times.map((t) => t - fastest)) != null
  })

  return (
    <div data-export-card className="glass rounded-panel p-5 sm:p-6">
      <CardHeader
        className=""
        title={<h2 className="font-display text-[2.025rem] font-semibold tracking-tight sm:text-[2.7rem]">Best sectors</h2>}
        name="Best sectors"
        view={practiceViewLabel(data.session)}
        note={anyClipped ? 'Bars marked // run past the scale; the real gap is printed above them.' : undefined}
      />
      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-8">
        {[1, 2, 3].map((sector) => (
          <PracticeSectorChart key={sector} sector={sector} rows={data.drivers} />
        ))}
      </div>
      <p className="mt-2 text-sm text-muted">
        Indicative: practice fuel loads and engine modes vary between runs, so this is a read on
        where time is, not a final order. Bars are each driver's gap to the fastest sector time; the
        leader's label is its time.
        {anyClipped && ' Bars marked // run past the scale (for example, a driver who never set a representative lap); the real gap is printed above them.'}
      </p>
    </div>
  )
}

function PracticeTopSpeeds({ data }: { data: TopSpeedsData }) {
  // Both units are already in the payload (max_speed_mph is computed backend-side), so the
  // toggle is pure presentation. Same ChartTabs language as the compound/metric switchers.
  const [unit, setUnit] = useState<'kmh' | 'mph'>('kmh')

  if (data.drivers.length === 0) {
    return <p className="text-sm text-muted">No practice top-speed data yet.</p>
  }

  const speedOf = (r: TopSpeedRow) => (unit === 'mph' ? r.max_speed_mph : r.max_speed_kmh)
  const unitLabel = unit === 'mph' ? 'mph' : 'km/h'
  const sorted = [...data.drivers].sort((a, b) => speedOf(b) - speedOf(a))
  const bars = sorted.map((r) => ({
    id: r.driver,
    label: r.driver,
    value: speedOf(r),
    team: r.constructor,
  }))
  // The same visual headroom below the slowest bar in either unit (6 km/h ≈ 4 mph).
  const domainMin = Math.min(...sorted.map(speedOf)) - (unit === 'mph' ? 4 : 6)

  return (
    <div data-export-card className="glass rounded-panel p-5 sm:p-6">
      <CardHeader
        className=""
        title={<h2 className="font-display text-[2.025rem] font-semibold tracking-tight sm:text-[2.7rem]">Practice top speeds</h2>}
        name="Practice top speeds"
        view={`${practiceViewLabel(data.session)}, ${unitLabel}`}
        controls={
          <ChartTabs
            ariaLabel="Speed unit"
            active={unit}
            onChange={setUnit}
            tabs={[
              { value: 'kmh', label: 'KM/H', hint: 'kilometres per hour' },
              { value: 'mph', label: 'MPH', hint: 'miles per hour' },
            ]}
          />
        }
      />
      <div className="mt-5">
        <BarChart
          rows={bars}
          label={`Top speed per driver, in ${unitLabel}`}
          // Axis ticks call this with a synthetic row (id: '', see BarChart's own tick
          // comment) and are left-anchored inside a fixed 60px margin: appending the unit
          // there overflows the SVG's left edge and gets clipped ("331 km/h" -> "31 km/h").
          // The KM/H/MPH toggle already states the unit, so ticks stay bare; only the hover
          // callout (which has its own sized panel) shows the full "331 km/h".
          formatValue={(v, row) => (row?.id === '' ? v.toFixed(0) : `${v.toFixed(0)} ${unitLabel}`)}
          domainMin={domainMin}
        />
      </div>
      <p className="mt-2 text-sm text-muted">
        Indicative: engine modes and fuel loads vary between practice runs, so a deficit here may
        be a mode choice rather than a true weakness.
      </p>
    </div>
  )
}

const METHODOLOGY_SEEN_KEY = 'telogify:seen-methodology'

function MethodologyDisclosure() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(METHODOLOGY_SEEN_KEY) === null
    } catch {
      return true
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(METHODOLOGY_SEEN_KEY, '1')
    } catch {
      /* private mode: disclosure just defaults open every visit */
    }
  }, [])

  return (
    <div className="glass mt-6 max-w-3xl rounded-panel p-5 sm:p-6">
      <Tooltip label={open ? 'Hide the method' : 'Read how the insights are made'} className="relative flex w-full" align="start">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-4 text-left"
        >
          <p className="font-display text-[1.35rem] font-semibold tracking-tight text-ink">How these are made</p>
          <span className="-m-3 flex shrink-0 items-center justify-center rounded-full p-3 text-muted transition-colors hover:bg-accent/10 hover:text-accent-text active:bg-accent/20">
            <m.svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
              animate={{ rotate: open ? 180 : 0 }}
              transition={expandTransition}
            >
              <path d="m6 9 6 6 6-6" />
            </m.svg>
          </span>
        </button>
      </Tooltip>
      <AnimatePresence initial={false}>
        {open && (
          <m.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={expandTransition}
            className="overflow-hidden"
          >
            <p className="mt-3 max-w-[60ch] text-sm leading-relaxed text-muted">
              Every figure is calculated from official timing and car data by fixed code, then stored. An AI model
              then picks three things the timing screen does not show, favouring a weakness in one area
              (qualifying, straight-line speed, tyre wear, corner grip) that explains a result in another. It can
              only quote the stored numbers, and each one can be traced to the data it came from.
            </p>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function Upcoming({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-panel border border-dashed border-border p-6 text-sm text-muted">
      {children}
    </p>
  )
}

// One gate shared by Practice/Sprint/Qualifying/Race: a single countdown panel while the next
// relevant session hasn't started, a single "No data yet." panel once it has but nothing's been
// computed, and otherwise the section's real charts (unchanged, each keeping its own loading
// fallback for the ordinary in-flight case). Replaces what used to be a skeleton card PER chart
// (each with its own disclaimer footer) whenever there was really just one thing to say.
// Wrapped in LoadingSwap so the `!sessionsLoaded` placeholder crossfades into whichever resolved
// state follows (countdown/upcoming/children) instead of hard-swapping and leaving a gap.
function SessionGate({
  sessionsLoaded,
  loading,
  target,
  label,
  happened,
  noData,
  children,
  delay,
  nextUp,
}: {
  // The session the page counts down to.
  nextUp: string | undefined
  sessionsLoaded: boolean
  loading: React.ReactNode
  target: SessionInfo | null
  label: string
  happened: boolean
  noData: boolean
  children: React.ReactNode
  // Matched to this section's own SectionTitle delay, so its loading placeholder blur-fades in
  // alongside its heading instead of popping in crisp while the heading is still mid-reveal.
  delay: number
}) {
  const resolved = (() => {
    if (!happened) {
      if (target?.status === 'unavailable') {
        return <Upcoming>No data is available for this session.</Upcoming>
      }
      // CountdownPanel has no "expired" state of its own (it clamps at 00:00:00:00 and just
      // sits there), so only render it while the target is genuinely still in the future. Once
      // a session's scheduled start has passed but it isn't ingested yet (and isn't stale enough
      // to be "unavailable"), that's the same situation as noData below -- the session ran, the
      // data just isn't in yet -- so reuse that copy instead of a dead countdown.
      if (target?.date_utc && new Date(target.date_utc).getTime() > Date.now()) {
        if (target.session_type !== nextUp) return <Upcoming>{formatSessionDate(target.date_utc)}</Upcoming>
        return (
          <CountdownPanel
            kicker="Coming up"
            subtitle={formatSessionDate(target.date_utc)}
            targetIso={target.date_utc}
            compact
          />
        )
      }
      if (target?.date_utc) return <Upcoming>No data yet.</Upcoming>
      return <Upcoming>{label} hasn&apos;t happened yet.</Upcoming>
    }
    if (noData) return <Upcoming>No data yet.</Upcoming>
    return <>{children}</>
  })()

  return (
    <LoadingSwap loading={!sessionsLoaded} delay={delay} placeholder={loading}>
      {resolved}
    </LoadingSwap>
  )
}

function FightToPoleDesktopNote({ sprint = false }: { sprint?: boolean }) {
  return (
    <DesktopOnlyNote>
      The fight to {sprint ? 'sprint pole' : 'pole'}: scrub through every driver&apos;s{' '}
      {sprint ? 'sprint qualifying' : 'qualifying'} lap telemetry side by side. Open this
      weekend on a larger screen to use it.
    </DesktopOnlyNote>
  )
}

// Reserve the practice block's footprint so the page doesn't grow when the two charts land.
function PracticeSkeleton() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <SkeletonCard label="Best sectors" className="min-h-[1192px] sm:min-h-[1148px]" />
      <SkeletonCard label="Top speeds" className="min-h-[467px] sm:min-h-[423px]" />
      <SkeletonCard label="Team ranking" className="min-h-[1608px] sm:min-h-[1345px]" />
    </div>
  )
}

/* Paper card: ink border, small hard shadow, stroke icon in the accent. */
const CHIP = 'inline-flex min-h-[50px] items-center sm:min-h-[67px] border-[1.5px] border-ink bg-surface shadow-[3px_3px_0_var(--color-shadow)]'

function InfoChip({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <p className={`${CHIP} gap-2 px-3 py-2 text-base leading-snug sm:gap-2.5 sm:px-3.5 sm:text-xl`}>
      <span className="text-accent-text" aria-hidden>{icon}</span>
      <span>{children}</span>
    </p>
  )
}

/* Classic map pin: teardrop with a hole punched in it. */
function WaypointIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22C8 17.6 5 14.2 5 10a7 7 0 0 1 14 0c0 4.2-3 7.6-7 12Z" />
      <circle cx="12" cy="10" r="2.6" />
    </svg>
  )
}

/* Chequered flag on a pole: laps. */
function LapsIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 22V3" />
      <path d="M5 4h14v10H5" />
      <path d="M5 9h14M10 4v10M15 4v10" strokeWidth="1.5" />
      <path d="M5 4h5v5H5ZM10 9h5v5h-5ZM15 4h4v5h-4Z" fill="currentColor" stroke="none" />
    </svg>
  )
}

function WeekendView() {
  const { year, round } = useParams()
  const base = `/weekends/${year}/${round}`
  const latestPath = useLatestWeekendPath()

  const weekend = useApi<WeekendSummary>(base)
  const insights = useApi<InsightItem[]>(`${base}/insights`)
  const sessions = useApi<SessionInfo[]>(`${base}/sessions`)
  const sessionByType = new Map((sessions.data ?? []).map((s) => [s.session_type, s]))
  const isIngested = (code: string) => sessionByType.get(code)?.status === 'loaded'
  // Sessions actually ingested so far (mid-weekend that can be FP1 alone). They are the only choices offered.
  const practiceSessionsIngested = PRACTICE_CODES.filter(isIngested)
  const [practicePick, setPracticePick] = useState('all')
  // A pick made on another weekend falls back to pooled if this one hasn't run that session.
  const practiceSession = practiceSessionsIngested.includes(practicePick) ? practicePick : 'all'
  const practiceQuery = practiceSession === 'all' ? '' : `?session=${practiceSession}`
  const sectors = useApi<SectorsData>(`${base}/sectors${practiceQuery}`)
  const topspeeds = useApi<TopSpeedsData>(`${base}/topspeeds${practiceQuery}`)
  const practiceRanking = useApi<PracticeRankingData>(`${base}/practice-ranking${practiceQuery}`)
  // An API that predates the filter ignores ?session= and returns pooled data: offer no switch until it echoes it.
  const canPickSession = practiceSessionsIngested.length > 1 && sectors.data?.session !== undefined
  // A card still showing another session than the tab says (loading, or that request failed) must not pass for it.
  const wantedSession = practiceSession === 'all' ? null : practiceSession
  const practiceRequests = [sectors, topspeeds, practiceRanking]
  const practiceStale =
    canPickSession && practiceRequests.some((r) => r.data !== null && r.data.session !== wantedSession)
  const practiceFailed = practiceStale && practiceRequests.every((r) => !r.loading)
  const qualiCharacter = useApi<QualiCharacterData>(`${base}/quali-character`)
  const qualiInsights = useApi<QualiInsightItem[]>(`${base}/quali-insights`)
  // The fight-to-pole chart is desktop-only (md:block); a phone would download ~215 kB (gzip) per trace for a hidden card. Fetched
  // the moment the window is wide enough.
  const isMobile = useIsMobile()
  const qualiTrace = useApi<QualiTraceData>(isMobile ? null : `${base}/quali-trace`, { deferred: true })
  const qualiSegments = useApi<QualiSegmentsData>(`${base}/quali-results`)
  const sprintQualiCharacter = useApi<QualiCharacterData>(`${base}/quali-character?session=SQ`)
  const sprintQualiInsights = useApi<QualiInsightItem[]>(`${base}/quali-insights?session=SQ`)
  const sprintQualiTrace = useApi<QualiTraceData>(isMobile ? null : `${base}/quali-trace?session=SQ`, { deferred: true })
  const sprintQualiSegments = useApi<QualiSegmentsData>(`${base}/quali-results?session=SQ`)
  const sprintPace = useApi<PaceData>(`${base}/pace?session=SPRINT`)
  const pace = useApi<PaceData>(`${base}/pace`)
  const degradation = useApi<DegradationData>(`${base}/degradation`)
  const raceStart = useApi<RaceStartData>(`${base}/race-start`)
  const raceTopSpeeds = useApi<RaceTopSpeedData>(`${base}/race-top-speeds`)
  const results = useApi<ResultRow[]>(`${base}/results`)

  useTitle(weekend.data ? `${weekend.data.event_name} ${year}` : undefined)

  // One readiness signal for the header + insights block, so they blur in together the moment
  // both are ready instead of each popping in independently as its own fetch happens to resolve.
  const topReady = weekend.data !== null && !insights.loading

  // Every session on the weekend's calendar, ingested or not (see /sessions), so "upcoming"
  // sections can count down before they've ever been ingested, not just show a blank skeleton.
  const isSprintWeekend = sessionByType.has('SQ') || sessionByType.has('SPRINT')
  const practiceHappened = PRACTICE_CODES.some(isIngested)
  const sprintQualiHappened = isIngested('SQ')
  const sprintHappened = isIngested('SPRINT')
  const qualiHappened = isIngested('Q')
  const raceHappened = isIngested('R')
  const sessionsLoaded = !sessions.loading
  // The way on from a weekend with no race insights yet: "Latest race" can land here, before or just after the race.
  const readLatest = latestPath !== `/weekends/${year}/${round}` && latestPath !== '/weekends' && (
    <Link to={latestPath} className="text-accent-text underline">
      Read the latest insights
    </Link>
  )

  // The earliest not-yet-ingested session among `types`, for a section's countdown target; null
  // once all of them are in (nothing left to count down to).
  const nextSessionTarget = (types: string[]): SessionInfo | null => {
    for (const t of types) {
      const s = sessionByType.get(t)
      if (s && s.status !== 'loaded') return s
    }
    return null
  }

  const nextUp = nextCountdownSession(sessions.data ?? [], practiceHappened, Date.now())

  const practiceNoData =
    !sectors.error &&
    !topspeeds.error &&
    !sectors.loading &&
    !topspeeds.loading &&
    (!sectors.data || sectors.data.drivers.length === 0) &&
    (!topspeeds.data || topspeeds.data.drivers.length === 0)
  const sprintNoData = !sprintPace.error && !sprintPace.loading && (!sprintPace.data || sprintPace.data.drivers.length === 0)
  // "No data" = nothing this layout renders has data: car character, the results ladder, and (wide screens only, phones
  // never fetch it) the trace. Known gap: a phone can't see a trace-only round, so it reads "No data yet" there instead of
  // the desktop-only note (needs a round with no character rows AND no segment times).
  const noQualiData = (character: typeof qualiCharacter, trace: typeof qualiTrace, segments: typeof qualiSegments) =>
    !character.error &&
    !segments.error &&
    !trace.error &&
    !character.loading &&
    !segments.loading &&
    (isMobile || !trace.loading) &&
    (!character.data || character.data.rows.length === 0) &&
    (!segments.data || segments.data.segments.length === 0) &&
    (isMobile || !trace.data || trace.data.drivers.length === 0)
  const qualiNoData = noQualiData(qualiCharacter, qualiTrace, qualiSegments)
  const sprintQualiNoData = noQualiData(sprintQualiCharacter, sprintQualiTrace, sprintQualiSegments)
  const raceNoData =
    !pace.error &&
    !degradation.error &&
    !results.error &&
    !pace.loading &&
    !degradation.loading &&
    !results.loading &&
    (!pace.data || pace.data.drivers.length === 0) &&
    (!degradation.data || degradation.data.points.length === 0) &&
    (!results.data || results.data.length === 0)

  const navSections: NavSection[] = [
    topReady && insights.data && insights.data.length > 0 ? { id: 'insights', label: 'Insights' } : null,
    sessionsLoaded ? { id: 'practice', label: 'Practice' } : null,
    sessionsLoaded && practiceRanking.data?.rows.length ? { id: 'practice-team-ranking', label: 'Team Ranking' } : null,
    sessionsLoaded && isSprintWeekend ? { id: 'sprint-qualifying', label: 'Sprint Qualifying' } : null,
    sessionsLoaded && isSprintWeekend && sprintQualiSegments.data?.segments.length
      ? { id: 'sprint-quali-results', label: 'Sprint qualifying results' }
      : null,
    sessionsLoaded && isSprintWeekend && sprintQualiTrace.data?.drivers.length
      ? { id: 'fight-to-sprint-pole', label: 'Fight to Sprint Pole' }
      : null,
    sessionsLoaded && isSprintWeekend ? { id: 'sprint', label: 'Sprint' } : null,
    sessionsLoaded ? { id: 'qualifying', label: 'Qualifying' } : null,
    sessionsLoaded && qualiSegments.data?.segments.length ? { id: 'quali-results', label: 'Qualifying results' } : null,
    sessionsLoaded && qualiTrace.data?.drivers.length ? { id: 'fight-to-pole', label: 'Fight to Pole' } : null,
    sessionsLoaded ? { id: 'race', label: 'Race' } : null,
    sessionsLoaded && results.data?.length ? { id: 'finishing-order', label: 'Finishing Order' } : null,
    sessionsLoaded && raceTopSpeeds.data?.drivers.length ? { id: 'top-speeds', label: 'Race top speeds' } : null,
    sessionsLoaded && raceStart.data?.rows.length ? { id: 'race-start', label: 'Race start' } : null,
    sessionsLoaded && degradation.data?.points.length ? { id: 'tyre-degradation', label: 'Tyre Degradation' } : null,
    sessionsLoaded && results.data && availableViews(results.data).length > 0 ? { id: 'race-results', label: 'How the race unfolded' } : null,
  ].filter((s): s is NavSection => s !== null)

  if (weekend.error || sessions.error) {
    // apiGet throws `${status}`, so a 404 (weekend not ingested yet) is distinguishable from a
    // real network/server failure instead of both reading as one alarming "API offline."
    const notFound = weekend.error?.includes('404') || sessions.error?.includes('404')
    return (
      <main className="mx-auto max-w-[1312px] px-6 py-16">
        <p className="text-muted">
          {notFound ? "This weekend hasn't been analysed yet." : "Couldn't load this weekend. Try again shortly."}
        </p>
        <Link to="/weekends" className="mt-4 inline-block text-accent-text underline">
          Back to weekends
        </Link>
      </main>
    )
  }

  return (
    <ExportSource.Provider value={`${year} ${weekend.data?.event_name ?? `Round ${round}`}`}>
    <main className="mx-auto max-w-[1312px] px-6 py-16">
      <SectionNav sections={navSections} />
      {/* Hero text and the "Your three insights" section share one readiness signal (topReady)
          so they land together, but are two separate LoadingSwaps (rather than one shared
          BlurFade) so the insights SectionTitle gets its own independent reveal instead of
          nesting a second blur-fade inside the hero's -- nested identical filter transitions
          compound into a heavier blur than either alone. */}
      <LoadingSwap
        loading={!topReady}
        placeholder={
          // Mirrors the hero's actual structure (back-arrow, kicker, h1, subtitle) rather than
          // padding one bar out to a guessed total -- stays in sync if the hero changes, and
          // reads as a hero instead of a slab. Heights measured off the real elements: h1 wraps
          // to two lines below the `sm` breakpoint even for short names ("Hungarian Grand Prix"
          // -> 103px), one line at sm+ (82px) since the wider column fits any event name. The
          // first bar is 29px, not the back-arrow's own 22px box: summing each element's own
          // height + margin under-measured the real total by a constant 7px at both viewports
          // (identical regardless of h1 height), which points to margin interaction around the
          // negative-margin back-link that direct box measurements didn't capture -- absorbed
          // here since it isn't proportional to anything else in the stack.
          <>
            <Skeleton className="h-[29px] w-10" />
            <Skeleton className="mt-6 h-6 w-40" />
            <Skeleton className="mt-3 h-[103px] w-2/3 sm:h-[82px]" />
            <Skeleton className="mt-4 h-[50px] w-64 sm:h-[67px]" />
          </>
        }
      >
        <Tooltip label="Back to weekends" align="start">
          <Link
            to="/weekends"
            aria-label="Back to weekends"
            // Icon-only: the label lives in the tooltip. -m-3 + p-3 gives the same 40px
            // circular hover/active target as the copy/collapse buttons.
            className="-m-3 inline-flex shrink-0 items-center justify-center rounded-full p-3 text-muted transition-colors hover:bg-accent/10 hover:text-accent-text active:bg-accent/20"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m15 18-6-6 6-6" />
            </svg>
          </Link>
        </Tooltip>
        <p className="kicker mt-6 text-base! text-accent-text">
          {year}, round {round}
        </p>
        <h1 className="mt-3 font-display text-[3.375rem] leading-[0.95] tracking-tight sm:text-[5.4rem]">
          {weekend.data?.event_name}
        </h1>
        <div className="mt-4 flex flex-wrap items-stretch gap-3">
          <InfoChip icon={<WaypointIcon />}>
            {weekend.data?.circuit_name}
          </InfoChip>
          {weekend.data?.race_laps ? (
            <InfoChip icon={<LapsIcon />}>{weekend.data.race_laps} laps</InfoChip>
          ) : null}
        </div>
      </LoadingSwap>

      <JumpLinks
        pending={topReady && sessionsLoaded ? undefined : ['Insights', 'Practice', 'Qualifying', 'Race']}
        sections={navSections
          .filter((s) => ['insights', 'practice', 'sprint-qualifying', 'sprint', 'qualifying', 'race'].includes(s.id))
          .map((s) => ({ id: s.id, label: s.label }))}
      />

      {/* Always mounted (invisible until the hero resolves, disabled until the sections exist) so it reserves its
          height and the page below never shifts when it arrives. */}
      <div className={`mt-6 flex justify-end gap-5 text-sm font-medium ${topReady ? '' : 'invisible'}`}>
        {([['Expand all', true], ['Collapse all', false]] as const).map(([label, open]) => (
          <Tooltip key={label} align="end" label={open ? 'Open every session section on this page' : 'Close every session section on this page'}>
            <button
              type="button"
              disabled={!sessionsLoaded}
              onClick={() => setAllSections(open)}
              className="min-h-11 cursor-pointer text-ink underline underline-offset-4 transition-colors hover:text-accent-text disabled:cursor-default disabled:opacity-40"
            >
              {label}
            </button>
          </Tooltip>
        ))}
      </div>

      <section id="insights" className="mt-10 scroll-mt-4">
        <LoadingSwap
          loading={!topReady}
          delay={0.08}
          placeholder={
            // Heading bar first, matching SectionTitle's real footprint (mb-8 border-b-2 pb-3,
            // 52px mobile / 90px desktop measured) -- moved inside this LoadingSwap rather than
            // rendered as a sibling above it: AnimatePresence keeps placeholder and content BOTH
            // mounted during the crossfade (stacked in one grid cell), so a title rendered outside
            // the swap would add its own height on top of the placeholder's, producing a fresh
            // snap at the exact moment the hero-placeholder fix above removes one.
            <>
              <Skeleton className="mb-8 h-[52px] sm:h-[90px]" />
              {/* Measured, not estimated. These panels have no `defaultOpen` override (unlike the
                  Season page's Deployment panels) so they're always open, on every viewport -- the
                  mobile/desktop difference here is purely from the narrower column wrapping the
                  same open prose across more lines (measured 590-673px mobile vs 230px desktop). */}
              <div className="grid gap-4">
                {[0, 1, 2].map((i) => (
                  <SkeletonCard key={i} className="min-h-[650px] md:min-h-[240px]" />
                ))}
              </div>
              <Skeleton className="mt-6 min-h-[85px]" />
            </>
          }
        >
          <CollapsibleSection title="Your three insights" delay={0.08}>
            {insights.error && !insights.error.endsWith('404') ? (
              <LoadFailed what="the insights" />
            ) : !insights.data || insights.data.length === 0 ? (
              sessionsLoaded && !raceHappened ? (
                <Upcoming>
                  Insights arrive after the race.{' '}
                  {readLatest}
                </Upcoming>
              ) : (
                <p className="text-muted">Insights for this race aren&apos;t published yet. {readLatest}</p>
              )
            ) : (
              // Full section width, matching the heading above (same call as the Season page's
              // Deployment panels): the narrower max-w-5xl just left-aligned with dead space
              // beside it on wider screens.
              <div>
                <div className="grid gap-4">
                  {insights.data.map((item, i) => (
                    // Offset past the heading's own 0.08 delay (+ a 0.06 gap) so a card's reveal
                    // never starts before the heading above it has -- otherwise the fixed 0.06*i
                    // stagger would put card 0 at delay 0, ahead of its own section heading.
                    <BlurFade key={item.slot} delay={0.08 + 0.06 * (i + 1)}>
                      <Insight item={item} collapsible contextLabel={weekend.data?.event_name ?? ''} />
                    </BlurFade>
                  ))}
                </div>
                <BlurFade delay={0.08 + 0.06 * (insights.data.length + 1) + 0.06}>
                  <MethodologyDisclosure />
                </BlurFade>
                <SubscribeCta className="mt-6" />
              </div>
            )}
          </CollapsibleSection>
        </LoadingSwap>
      </section>

      <section id="practice" className="mt-20 scroll-mt-4">
        <CollapsibleSection title="Practice" delay={0.16} defaultOpen={!raceHappened}>
          <div data-export-scope>
          {practiceSessionsIngested.length > 1 ? (
            // One fixed-height slot: the plain label becomes the switch once /sectors answers, without a shift.
            <div className="-mt-4 mb-6 flex min-h-[4.75rem] items-center sm:min-h-11">
              {canPickSession ? (
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:gap-7">
                  <span className="shrink-0 whitespace-nowrap font-display text-sm font-medium tracking-tight text-muted sm:text-base">Session</span>
                  <ChartTabs
                    ariaLabel="Session shown in the practice charts"
                    active={practiceSession}
                    onChange={setPracticePick}
                    tabs={[
                      { value: 'all', label: 'All', hint: `Best of ${practiceSessionsIngested.join(', ')}` },
                      ...practiceSessionsIngested.map((code) => ({ value: code, label: code, hint: `Show ${code} on its own` })),
                    ]}
                  />
                </div>
              ) : (
                <p className="kicker text-muted">Pooling from {practiceSessionsIngested.join(', ')}</p>
              )}
            </div>
          ) : (
            practiceSessionsIngested.length > 0 && (
              <p className="kicker -mt-4 mb-6 text-muted">Pooling from {practiceSessionsIngested.join(', ')}</p>
            )
          )}
          {practiceFailed && (
            <p role="alert" className="mb-4 text-sm text-accent-text">
              Could not load {wantedSession ?? 'all practice'}. Some cards below still show another session; each
              download names the one it shows.
            </p>
          )}
          <SessionGate
            sessionsLoaded={sessionsLoaded}
            delay={0.16}
            loading={<PracticeSkeleton />}
            target={nextSessionTarget(['FP1'])}
            nextUp={nextUp}
            label="Practice"
            happened={practiceHappened}
            noData={practiceNoData}
          >
            <div
              aria-busy={practiceStale && !practiceFailed}
              className={`grid grid-cols-[minmax(0,1fr)] gap-6 transition-opacity ${practiceStale ? 'opacity-50' : ''}`}
            >
              {sectors.data ? (
                <ScrollReveal>
                  <PracticeSectors data={sectors.data} />
                </ScrollReveal>
              ) : sectors.error ? (
                <LoadFailed what="the best sectors" />
              ) : (
                <SkeletonCard label="Best sectors" className="min-h-[1192px] sm:min-h-[1148px]" />
              )}
              {topspeeds.data ? (
                <ScrollReveal delay={0.06}>
                  <PracticeTopSpeeds data={topspeeds.data} />
                </ScrollReveal>
              ) : topspeeds.error ? (
                <LoadFailed what="the practice top speeds" />
              ) : (
                <SkeletonCard label="Top speeds" className="min-h-[467px] sm:min-h-[423px]" />
              )}
              {practiceRanking.loading && !practiceRanking.data && (
                <SkeletonCard label="Team ranking" className="min-h-[1608px] sm:min-h-[1345px]" />
              )}
              {practiceRanking.data && practiceRanking.data.rows.length > 0 && (
                <div id="practice-team-ranking" className="scroll-mt-4">
                  <ScrollReveal delay={0.12}>
                    <PracticeTeamRanking data={practiceRanking.data} />
                  </ScrollReveal>
                </div>
              )}
            </div>
          </SessionGate>
          </div>
        </CollapsibleSection>
      </section>

      {isSprintWeekend && (
        <section id="sprint-qualifying" className="mt-20 scroll-mt-4">
          <CollapsibleSection title="Sprint Qualifying" delay={0.2}>
            <SessionGate
              sessionsLoaded={sessionsLoaded}
              delay={0.2}
              loading={
                <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
                  <SkeletonCard label="Car character" className="min-h-[520px]" />
                  <SkeletonCard label="The fight to sprint pole" className="hidden min-h-[757px] lg:min-h-[957px] md:block" />
                  <FightToPoleDesktopNote sprint />
                </div>
              }
              target={nextSessionTarget(['SQ'])}
              nextUp={nextUp}
              label="Sprint Qualifying"
              happened={sprintQualiHappened}
              noData={sprintQualiNoData}
            >
              <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
                {sprintQualiCharacter.data ? (
                  <ScrollReveal>
                    <QualiCharacterTable
                      data={sprintQualiCharacter.data}
                      insights={sprintQualiInsights.data ?? []}
                      sprint
                    />
                  </ScrollReveal>
                ) : sprintQualiCharacter.error ? (
                  <LoadFailed what="car character" />
                ) : (
                  <SkeletonCard label="Car character" className="min-h-[520px]" />
                )}
                {(sprintQualiSegments.data?.segments.length ?? 0) > 0 && sprintQualiSegments.data && (
                  <div id="sprint-quali-results" className="min-w-0 scroll-mt-4">
                    <ScrollReveal>
                      <QualiSegmentsChart data={sprintQualiSegments.data} sprint />
                    </ScrollReveal>
                  </div>
                )}
                <div id="fight-to-sprint-pole" className="hidden scroll-mt-4 md:block">
                  {sprintQualiTrace.data ? (
                    <ScrollReveal delay={0.06}>
                      <FightToPoleChart key={`${year}-${round}`} data={sprintQualiTrace.data} sprint />
                    </ScrollReveal>
                  ) : sprintQualiTrace.error ? (
                    <LoadFailed what="the lap telemetry" />
                  ) : (
                    <SkeletonCard label="The fight to sprint pole" className="min-h-[757px] lg:min-h-[957px]" />
                  )}
                </div>
                <FightToPoleDesktopNote sprint />
              </div>
            </SessionGate>
          </CollapsibleSection>
        </section>
      )}

      {isSprintWeekend && (
        <section id="sprint" className="mt-20 scroll-mt-4">
          <CollapsibleSection title="Sprint" delay={0.24}>
            <SessionGate
              sessionsLoaded={sessionsLoaded}
              delay={0.24}
              loading={<SkeletonCard label="Pace spread" className="min-h-[600px]" />}
              target={nextSessionTarget(['SPRINT'])}
              nextUp={nextUp}
              label="Sprint"
              happened={sprintHappened}
              noData={sprintNoData}
            >
              {sprintPace.data ? (
                <ScrollReveal>
                  <PaceSpreadChart pace={sprintPace.data} exportName="Sprint pace spread" />
                </ScrollReveal>
              ) : sprintPace.error ? (
                <LoadFailed what="the pace spread" />
              ) : (
                <SkeletonCard label="Pace spread" className="min-h-[600px]" />
              )}
            </SessionGate>
          </CollapsibleSection>
        </section>
      )}

      <section id="qualifying" className="mt-20 scroll-mt-4">
        <CollapsibleSection title="Qualifying" delay={0.32}>
          <SessionGate
            sessionsLoaded={sessionsLoaded}
            delay={0.32}
            loading={
              <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
                <SkeletonCard label="Car character" className="min-h-[520px]" />
                <SkeletonCard label="The fight to pole" className="hidden min-h-[757px] lg:min-h-[957px] md:block" />
                <FightToPoleDesktopNote />
              </div>
            }
            target={nextSessionTarget(['Q'])}
            nextUp={nextUp}
            label="Qualifying"
            happened={qualiHappened}
            noData={qualiNoData}
          >
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
              {qualiCharacter.data ? (
                <ScrollReveal>
                  <QualiCharacterTable data={qualiCharacter.data} insights={qualiInsights.data ?? []} />
                </ScrollReveal>
              ) : qualiCharacter.error ? (
                <LoadFailed what="car character" />
              ) : (
                <SkeletonCard label="Car character" className="min-h-[520px]" />
              )}
              {/* No skeleton on purpose: an API that predates the route, or a round ingested before segment times
                  were stored, has no segments, and a reserved placeholder would collapse and shift what is below. */}
              {(qualiSegments.data?.segments.length ?? 0) > 0 && qualiSegments.data && (
                <div id="quali-results" className="min-w-0 scroll-mt-4">
                  <ScrollReveal>
                    <QualiSegmentsChart data={qualiSegments.data} />
                  </ScrollReveal>
                </div>
              )}
              <div id="fight-to-pole" className="hidden scroll-mt-4 md:block">
                {qualiTrace.data ? (
                  <ScrollReveal delay={0.06}>
                    <FightToPoleChart key={`${year}-${round}`} data={qualiTrace.data} />
                  </ScrollReveal>
                ) : qualiTrace.error ? (
                  <LoadFailed what="the lap telemetry" />
                ) : (
                  <SkeletonCard label="The fight to pole" className="min-h-[757px] lg:min-h-[957px]" />
                )}
              </div>
              <FightToPoleDesktopNote />
            </div>
          </SessionGate>
        </CollapsibleSection>
      </section>

      <section id="race" className="mt-20 scroll-mt-4">
        <CollapsibleSection title="Race" delay={0.4}>
          <SessionGate
            sessionsLoaded={sessionsLoaded}
            delay={0.4}
            loading={
              <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
                <SkeletonCard label="Finishing order" className="min-h-[400px]" />
                <SkeletonCard label="Pace spread" className="min-h-[600px]" />
                <SkeletonCard label="Tyre degradation" className="min-h-[540px]" />
              </div>
            }
            target={nextSessionTarget(['R'])}
            nextUp={nextUp}
            label="Race"
            happened={raceHappened}
            noData={raceNoData}
          >
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
              <div id="finishing-order" className="min-w-0 scroll-mt-4">
                {results.data ? (
                  <ScrollReveal>
                    <div data-export-card className="glass w-full rounded-panel p-5 sm:p-6">
                      <Results rows={results.data} />
                    </div>
                  </ScrollReveal>
                ) : results.error ? (
                  <LoadFailed what="the finishing order" />
                ) : (
                  <SkeletonCard label="Finishing order" className="min-h-[400px] w-full" />
                )}
              </div>
              {pace.data ? (
                <ScrollReveal>
                  <PaceSpreadChart pace={pace.data} />
                </ScrollReveal>
              ) : pace.error ? (
                <LoadFailed what="the pace spread" />
              ) : (
                <SkeletonCard label="Pace spread" className="min-h-[600px]" />
              )}
              {/* No skeleton on purpose (same reasoning as race start below): a round ingested before top speeds existed, or
                  an API that predates the endpoint, has no rows, and a reserved placeholder would collapse and shift the page. */}
              {(raceTopSpeeds.data?.drivers.length ?? 0) > 0 && raceTopSpeeds.data && (
                <div id="top-speeds" className="min-w-0 scroll-mt-4">
                  <ScrollReveal>
                    <RaceTopSpeedChart data={raceTopSpeeds.data} />
                  </ScrollReveal>
                </div>
              )}
              {/* No skeleton on purpose: many rounds legitimately have no race start (circuits whose
                  first braking zone comes before 200 km/h, rounds ingested before this existed, an
                  API that predates the endpoint), and a reserved ~1.4k px placeholder would collapse
                  and shift everything below it. The card simply appears when it has rows. */}
              {(raceStart.data?.rows.length ?? 0) > 0 && raceStart.data && (
                <div id="race-start" className="min-w-0 scroll-mt-4">
                  <ScrollReveal>
                    <RaceStartChart data={raceStart.data} />
                  </ScrollReveal>
                </div>
              )}
              <div id="tyre-degradation" className="min-w-0 scroll-mt-4">
                {degradation.data ? (
                  <ScrollReveal delay={0.06}>
                    <DegradationChart data={degradation.data} />
                  </ScrollReveal>
                ) : degradation.error ? (
                  <LoadFailed what="tyre degradation" />
                ) : (
                  <SkeletonCard label="Tyre degradation" className="min-h-[540px]" />
                )}
              </div>
              {/* No skeleton on purpose: a round with no status or stints (an API that predates them, or a position-only
                  degraded round) has no views, and a reserved placeholder would collapse and shift the page. */}
              {results.data && availableViews(results.data).length > 0 && (
                <div id="race-results" className="min-w-0 scroll-mt-4">
                  <ScrollReveal delay={0.12}>
                    <RaceResultsChart rows={results.data} />
                  </ScrollReveal>
                </div>
              )}
            </div>
          </SessionGate>
        </CollapsibleSection>
      </section>

      <WeekendPager year={Number(year)} round={Number(round)} />

      <BackToTopButton />
    </main>
    </ExportSource.Provider>
  )
}

// Keyed by round: the pager moves between rounds on one route, and without a remount the last round's data (kept by
// useApi until the next request succeeds) and its tab and fold choices would show under the new round.
export function WeekendPage() {
  const { year, round } = useParams()
  return <WeekendView key={`${year}/${round}`} />
}
