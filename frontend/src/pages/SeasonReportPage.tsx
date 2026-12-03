import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BlurFade } from '@/components/BlurFade'
import { PodiumGrid } from '@/components/PodiumGrid'
import { RankingTable, type RankingRow } from '@/components/RankingTable'
import { SubTitle } from '@/components/SectionLede'
import { SeasonStartChart } from '@/components/SeasonStartChart'
import { SeasonTrendChart } from '@/components/SeasonTrendChart'
import { SkeletonCard } from '@/components/Skeleton'
import { formatGap, niceAxis } from '@/lib/seasonStart'
import { seasonFigures, seasonStatusLine } from '@/lib/seasonStatus'
import {
  useApi,
  type SeasonDeployment,
  type SeasonPodium,
  type SeasonSnapshot,
  type SeasonStartData,
  type SeasonWrap,
} from '@/lib/api'

// Printing always uses the light theme (ink on paper), whichever theme is on screen, for the button AND Cmd+P.
function usePrintInLightTheme() {
  useEffect(() => {
    const root = document.documentElement
    let saved: string | null = null
    const before = () => {
      saved = root.getAttribute('data-theme')
      root.setAttribute('data-theme', 'light')
    }
    const after = () => {
      if (saved === null) root.removeAttribute('data-theme')
      else root.setAttribute('data-theme', saved)
    }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-14 break-inside-avoid">
      <h2 className="border-b-2 border-ink pb-2 font-display text-[2.025rem] leading-tight tracking-tight sm:text-[2.7rem]">
        {title}
      </h2>
      <div className="mt-6">{children}</div>
    </section>
  )
}

// A read of a season for saving or printing: the figures, the final rankings with their by-round line charts, and
// every race's podium. Every number comes from the same endpoints as Trends and the weekend pages.
export function SeasonReportPage() {
  const year = Number(useParams().year)
  usePrintInLightTheme()
  const wrap = useApi<SeasonWrap>(`/season/${year}/wrap`)
  const season = useApi<SeasonSnapshot>(`/season/${year}`)
  const start = useApi<SeasonStartData>(`/season/${year}/race-start`)
  const deployment = useApi<SeasonDeployment>(`/season/${year}/deployment`)
  const podiums = useApi<SeasonPodium[]>(`/season/${year}/podiums`)

  const paceRows: RankingRow[] = (season.data?.constructors ?? []).map((r) => ({
    key: r.constructor,
    colorTeam: r.constructor,
    label: r.constructor,
    rank: r.overall_rank,
    gap: r.overall_gap_s,
    formPlaces: r.form?.cumulative?.form_places ?? null,
    confidence: r.confidence,
  }))
  const startData = start.data?.views.teams?.rows ?? []
  const startRows: RankingRow[] = startData.map((r) => ({
    key: r.key,
    colorTeam: r.color_team,
    label: r.label,
    rank: r.rank_weighted,
    gap: r.weighted_gap_pct,
    formPlaces: r.form_places,
  }))
  const startGaps = startData.flatMap((r) => (r.weighted_gap_pct == null ? [] : [r.weighted_gap_pct]))
  const startMax = startGaps.length ? Math.max(...startGaps) - Math.min(...startGaps) : 0
  const deployRows: RankingRow[] = (deployment.data?.ranking ?? []).map((r) => ({
    key: r.pu,
    colorTeam: r.works_team,
    label: r.pu,
    rank: r.rank,
    gap: r.gap,
    formPlaces: r.form_places,
  }))
  const deployMax = Math.max(0, ...(deployment.data?.ranking ?? []).map((r) => r.gap ?? 0))

  if (wrap.error) {
    return (
      <main className="mx-auto max-w-[1312px] px-6 py-16 sm:py-24">
        <p className="text-muted">No season data for {year}.</p>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-16 sm:py-24 print:max-w-none print:p-0">
      <BlurFade>
        <div data-print="hide" className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <Link to={`/trends/${year}`} className="kicker inline-flex min-h-11 items-center text-muted transition-colors hover:text-accent">
            ← {year} trends
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="lift inline-flex min-h-11 cursor-pointer items-center border-[1.5px] border-ink bg-accent px-5 font-display text-xl text-accent-ink shadow-[4px_4px_0_var(--color-shadow)]"
          >
            Save as PDF
          </button>
        </div>
        <div className="flex flex-col gap-3 border-b-2 border-ink pb-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
          <h1 className="font-display text-[3.375rem] leading-[0.95] tracking-tight sm:text-7xl">{year} season report</h1>
          <span className="kicker whitespace-nowrap text-muted">Telogify</span>
        </div>
        <p className="mt-4 max-w-3xl text-lg leading-relaxed text-muted">{seasonStatusLine(wrap.data?.progress)}</p>
      </BlurFade>

      {wrap.loading ? (
        <SkeletonCard className="mt-14 min-h-[420px]" />
      ) : (
        wrap.data && (
          <>
            <Section title="The season in data">
              <dl className="grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3">
                {seasonFigures(wrap.data).map((f) => (
                  <div key={f.label}>
                    <dt className="sr-only">{f.label}</dt>
                    <dd className="num whitespace-nowrap text-3xl font-bold text-accent sm:text-4xl">
                      {f.value}
                    </dd>
                    <dd className="mt-1 text-muted">{f.label}</dd>
                  </div>
                ))}
              </dl>
            </Section>

            {paceRows.length > 0 && (
              <Section title="Pace ranking">
                <p className="mb-4 max-w-3xl text-muted">
                  A 60/40 blend of race and qualifying pace, recent rounds counting a little more, in seconds a lap
                  behind the leader. The arrow is places gained or lost on recent form versus the whole season.
                </p>
                <div className="glass rounded-panel p-6">
                  <RankingTable rows={paceRows} fmtGap={(d) => `+${d.toFixed(3)}s`} tickLabel={(t) => (t === 0 ? '0' : `+${t}s`)} />
                </div>
                <div className="break-inside-avoid">
                  <SubTitle lede="Each team's gap to the best that round. Click a team to isolate it.">Gap by round</SubTitle>
                  <SeasonTrendChart rows={season.data?.constructors ?? []} rounds={season.data?.rounds ?? []} />
                </div>
              </Section>
            )}

            {startRows.length > 0 && (
              <Section title="Race start ranking">
                <p className="mb-4 max-w-3xl text-muted">
                  Each team&apos;s median 0 to 200 km/h launch, as a percentage slower than the best start of each round. Rounds with only a 0 to 100 km/h reading are left out of the ranking.
                </p>
                <div className="glass rounded-panel p-6">
                  <RankingTable
                    rows={startRows}
                    fmtGap={formatGap}
                    ticks={niceAxis(startMax).ticks.filter((t) => t <= startMax || t === 0)}
                    tickLabel={(t) => (t === 0 ? '0' : `+${t}%`)}
                  />
                </div>
                {start.data && (
                  <div className="break-inside-avoid">
                    <SubTitle lede="The same gap round by round; hollow points are rounds with only a 0 to 100 km/h reading.">
                      Start gap by round
                    </SubTitle>
                    <SeasonStartChart data={start.data} activeView="teams" />
                  </div>
                )}
              </Section>
            )}

            {deployRows.length > 0 && (
              <Section title="Deployment ranking">
                <p className="mb-4 max-w-3xl text-muted">
                  Power units by how hard their cars kept accelerating at full throttle, in m/s² behind the best package.
                </p>
                <div className="glass rounded-panel p-6">
                  <RankingTable
                    rows={deployRows}
                    fmtGap={(d) => `+${d.toFixed(2)}`}
                    ticks={Array.from({ length: Math.floor(deployMax * 4) + 1 }, (_, i) => i / 4)}
                    tickLabel={(t) => (t === 0 ? '0' : `+${t}`)}
                    nameHeader="Power unit"
                  />
                </div>
              </Section>
            )}

            {(podiums.data ?? []).length > 0 && (
              <Section title="Every podium">
                <PodiumGrid year={year} podiums={podiums.data!} />
              </Section>
            )}
          </>
        )
      )}
    </main>
  )
}
