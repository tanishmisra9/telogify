import { useEffect } from 'react'
import { useTitle } from '@/lib/useTitle'
import { LoadFailed } from '@/components/LoadFailed'
import { Link, useParams } from 'react-router-dom'
import { Tooltip } from '@/components/Tooltip'
import { BlurFade } from '@/components/BlurFade'
import { PodiumGrid } from '@/components/PodiumGrid'
import { RankingTable, type RankingRow } from '@/components/RankingTable'
import { TeamSparkGrid } from '@/components/TeamSparkGrid'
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

// The report is one flat colour, white or the night background, on screen and edge to edge in the PDF (`index.css`
// `:root[data-report]`).
function useReportSurface() {
  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-report', '')
    return () => root.removeAttribute('data-report')
  }, [])
}

function Section({ title, whole, children }: { title: string; whole?: boolean; children: React.ReactNode }) {
  return (
    <section className={`mt-9 print:mt-6 ${whole ? 'break-inside-avoid' : ''}`}>
      <h2 className="break-after-avoid border-b-2 border-ink pb-1 font-display text-3xl leading-tight tracking-tight">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

// A read of a season for saving or printing: the figures, the final rankings with each team's by-round line, and
// every race's podium. Every number comes from the same endpoints as Trends and the weekend pages.
export function SeasonReportPage() {
  const year = Number(useParams().year)
  useTitle(`${year} season report`)
  useReportSurface()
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

  // Printing while a request is still out would save a report with whole sections missing.
  const requests = [wrap, season, start, deployment, podiums]
  const reportLoading = requests.some((r) => r.loading)
  const reportIncomplete = !reportLoading && requests.some((r) => r.error)

  if (wrap.error) {
    return (
      <main className="mx-auto max-w-[1312px] px-6 py-16 sm:py-24">
        <div className="flex flex-col items-start gap-4">
          {wrap.error.endsWith('404') ? <p className="text-muted">No season data for {year}.</p> : <LoadFailed what={`the ${year} season report`} />}
          <Link to="/trends" className="text-accent-text underline">
            Go to the latest season
          </Link>
        </div>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-16 sm:py-24 print:max-w-none print:box-decoration-clone print:px-[12mm] print:py-[11mm]">
      <style>{'@page { margin: 0 }'}</style>
      <BlurFade>
        <div data-print="hide" className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <Tooltip label="Leave the report" align="start">
            <Link to={`/trends/${year}`} className="kicker inline-flex min-h-11 items-center text-muted transition-colors hover:text-accent-text">
              ← {year} trends
            </Link>
          </Tooltip>
          <Tooltip label={reportLoading ? 'Waiting for every section to load' : 'Opens the print window, where you can save it as a PDF'}>
            <button
              type="button"
              onClick={() => !reportLoading && window.print()}
              aria-disabled={reportLoading}
              className="lift inline-flex min-h-11 cursor-pointer aria-disabled:cursor-wait aria-disabled:opacity-60 items-center rounded-panel border-[1.5px] border-ink bg-accent px-5 font-display text-2xl text-accent-ink shadow-[4px_4px_0_var(--color-shadow)]"
            >
              Save as PDF
            </button>
          </Tooltip>
        </div>
        <div className="flex flex-col gap-3 border-b-2 border-ink pb-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
          <h1 className="font-display text-[3.375rem] leading-[0.95] tracking-tight sm:text-7xl print:text-5xl">{year} season report</h1>
          <span className="kicker whitespace-nowrap text-muted">Telogify</span>
        </div>
        <p className="mt-3 max-w-3xl text-muted">{seasonStatusLine(wrap.data?.progress)}</p>
      </BlurFade>

      {reportIncomplete && (
        <p role="alert" data-print="hide" className="mt-4 text-sm text-accent-text">
          Some sections didn&apos;t load. Reload the page before saving.
        </p>
      )}

      {wrap.loading ? (
        <SkeletonCard className="mt-14 min-h-[420px]" />
      ) : (
        wrap.data && (
          <>
            <Section title="The season in data">
              <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3 lg:grid-cols-6 print:grid-cols-6">
                {seasonFigures(wrap.data).map((f) => (
                  <div key={f.label}>
                    <dt className="sr-only">{f.label}</dt>
                    <dd className="num whitespace-nowrap text-2xl font-bold text-accent-text print:text-xl">
                      {f.value}
                    </dd>
                    <dd className="mt-1 text-sm leading-tight text-muted">{f.label}</dd>
                  </div>
                ))}
              </dl>
            </Section>

            {paceRows.length > 0 && (
              <Section title="Pace ranking">
                <p className="mb-2 text-sm text-muted">
                  A 60/40 blend of race and qualifying pace, recent rounds counting a little more, in seconds a lap
                  behind the leader. The arrow is places gained or lost on recent form versus the whole season.
                </p>
                <div className="break-inside-avoid">
                  <RankingTable dense rows={paceRows} fmtGap={(d) => `+${d.toFixed(3)}s`} tickLabel={(t) => (t === 0 ? '0' : `+${t}s`)} />
                </div>
                <TeamSparkGrid
                  caption="Race pace round by round, in seconds a lap behind the fastest team."
                  rounds={(season.data?.rounds ?? []).map((r) => r.round)}
                  fmt={(v) => `+${v.toFixed(2)}s`}
                  series={[...(season.data?.constructors ?? [])]
                    .sort((a, b) => (a.overall_rank ?? 99) - (b.overall_rank ?? 99))
                    .map((r) => ({ key: r.constructor, label: r.constructor, points: r.trend.pace }))}
                />
              </Section>
            )}

            {startRows.length > 0 && (
              <Section title="Race start ranking">
                <p className="mb-2 text-sm text-muted">
                  Each team&apos;s median 0 to 200 km/h launch, as a percentage slower than the best start of each round. Rounds with only a 0 to 100 km/h reading are left out of the ranking.
                </p>
                <div className="break-inside-avoid">
                  <RankingTable
                    dense
                    rows={startRows}
                    fmtGap={formatGap}
                    ticks={niceAxis(startMax).ticks.filter((t) => t <= startMax || t === 0)}
                    tickLabel={(t) => (t === 0 ? '0' : `+${t}%`)}
                  />
                </div>
                {start.data && (
                  <TeamSparkGrid
                    caption="Start gap round by round; hollow points are rounds with only a 0 to 100 km/h reading."
                    rounds={start.data.rounds.map((r) => r.round)}
                    fmt={(v) => `+${v.toFixed(1)}%`}
                    series={startData.map((r) => ({
                      key: r.color_team,
                      label: r.label,
                      points: r.points.map((q) => ({ round: q.round, value: q.gap_pct, hollow: q.metric === 100 })),
                    }))}
                  />
                )}
              </Section>
            )}

            {deployRows.length > 0 && (
              <Section title="Deployment ranking" whole>
                <p className="mb-2 text-sm text-muted">
                  Power units by how hard their cars kept accelerating at full throttle, in m/s² behind the best package.
                </p>
                <div className="break-inside-avoid">
                  <RankingTable
                    dense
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
