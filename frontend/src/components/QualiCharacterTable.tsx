import { useRef, useState } from 'react'
import { AnimatePresence, m } from 'framer-motion'
import { CornerDataNote } from '@/components/CornerDataNote'
import { CardHeader } from '@/components/ExportButton'
import { ScrollFadeEdge } from '@/components/ScrollFadeEdge'
import { TeamMark, TeamRule } from '@/components/TeamMark'
import { Tooltip } from '@/components/Tooltip'
import { bindMetricSpaces, emphasize } from '@/lib/emphasize'
import { useIsMobile } from '@/lib/useIsMobile'
import { heatBg, rankAsc, rankDesc } from '@/lib/heat'
import { driverName } from '@/lib/drivers'
import { expandTransition } from '@/lib/motion'
import { teamColorWithAlpha } from '@/lib/teamColors'
import { useScrollFade } from '@/lib/useScrollFade'
import type { QualiCharacterData, QualiInsightItem } from '@/lib/api'

// Collapsible to just its heading on mobile, closed by default; desktop always shows the full
// card outright (the chevron only renders on mobile, and the CSS override on the text keeps it
// visible on desktop even in the state's closed default, so there's no toggle to reach for there).
// No team-name kicker: the LLM header IS the card's top line (it names the team itself), with
// the TeamRule + background wash carrying team identity — a kicker repeating the header's first
// word read as noise.
function InsightCard({ item }: { item: QualiInsightItem }) {
  const [open, setOpen] = useState(false)
  const isMobile = useIsMobile()
  const Head = isMobile ? 'button' : 'div'
  const head = (
    <Head
      {...(isMobile ? { type: 'button' as const, onClick: () => setOpen((o) => !o), 'aria-expanded': open } : {})}
      className="flex w-full items-start justify-between gap-3 text-left"
    >
      <div className="flex items-start gap-2.5">
        {item.team && <TeamRule team={item.team} className="mt-1.5 w-[4px]" />}
        <p className="font-display text-xl font-semibold leading-snug tracking-tight text-ink">
          {bindMetricSpaces(item.header)}
        </p>
      </div>
      <span
        // Same 40px tap-target convention as Insight.tsx's chevron: the hover-color area is
        // scoped to the icon, not the whole (also-clickable) header row.
        className="-m-3 flex shrink-0 items-center justify-center rounded-full p-3 text-muted transition-colors hover:bg-accent/10 hover:text-accent-text active:bg-accent/20 md:hidden"
      >
        <m.svg
          width="16"
          height="16"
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
    </Head>
  )
  return (
    <div
      className="rounded-panel border border-border p-5"
      style={item.team ? { backgroundColor: teamColorWithAlpha(item.team, 0.09) } : undefined}
    >
      {isMobile ? (
        <Tooltip label={open ? 'Hide the explanation' : 'Read why'} className="relative flex" passthrough>
          {head}
        </Tooltip>
      ) : (
        head
      )}
      {/* Desktop: always shown, nothing to animate. Mobile: animated height/opacity collapse,
          matching every other disclosure on the site instead of CSS `hidden`'s instant snap. */}
      <div className="hidden md:block">
        <p className="mt-2.5 text-[15px] leading-relaxed text-ink">{emphasize(item.explanation_web)}</p>
      </div>
      <div className="md:hidden">
        <AnimatePresence initial={false}>
          {open && (
            <m.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={expandTransition}
              className="overflow-hidden"
            >
              <p className="mt-2.5 text-[15px] leading-relaxed text-ink">{emphasize(item.explanation_web)}</p>
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

function CharacterInsights({ insights }: { insights: QualiInsightItem[] }) {
  if (insights.length === 0) return null
  return (
    <div className="mt-5 grid gap-4 border-b border-border pb-6 sm:grid-cols-2">
      {insights.map((item) => (
        <InsightCard key={item.slot} item={item} />
      ))}
    </div>
  )
}

function Cell({ children, bg }: { children: React.ReactNode; bg: string }) {
  return (
    <td className="num px-4 py-3 text-right text-sm whitespace-nowrap" style={{ backgroundColor: bg }}>
      {children}
    </td>
  )
}

function HeadCell({ label, hint, align = 'left' }: { label: React.ReactNode; hint: string; align?: 'left' | 'right' }) {
  return (
    <th scope="col" className={`px-4 py-2.5 font-medium ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <Tooltip label={hint}>
        <button type="button" className="cursor-help font-medium">{label}</button>
      </Tooltip>
    </th>
  )
}

export function QualiCharacterTable({
  data,
  insights,
  sprint = false,
}: {
  data: QualiCharacterData
  insights: QualiInsightItem[]
  sprint?: boolean
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canScrollRight = useScrollFade(containerRef)

  if (data.rows.length === 0) {
    return (
      <p className="text-sm text-muted">
        No {sprint ? 'sprint qualifying' : 'qualifying'} car-character data yet.
      </p>
    )
  }

  const rows = data.rows
  const n = rows.length
  const lapRanks = rankAsc(rows.map((r) => r.lap_time_s))
  const topSpeedRanks = rankDesc(rows.map((r) => r.top_speed_kmh))
  const minSpeedRanks = rankDesc(rows.map((r) => r.min_speed_kmh))
  const cornerRanks = rankDesc(rows.map((r) => r.fastest_corner_kmh))
  const hasCornerData = rows.some((r) => r.fastest_corner_kmh != null)
  const throttleRanks = rankDesc(rows.map((r) => r.full_throttle_pct))

  return (
    <div data-export-card className="glass rounded-panel p-5 sm:p-6">
      <CardHeader
        className=""
        title={<h2 className="font-display text-[2.025rem] font-semibold tracking-tight sm:text-[2.7rem]">Car character</h2>}
        name={sprint ? 'Sprint car character' : 'Car character'}
      />

      <div data-export="omit">
        <CharacterInsights insights={insights} />
      </div>

      {/* Phones: one block per team, so nothing scrolls sideways. */}
      <ol className="mt-4 sm:hidden">
        {rows.map((r, i) => (
          <li key={r.constructor} className="border-t border-border py-3">
            <p className="flex flex-wrap items-center gap-x-2">
              <TeamMark team={r.constructor} className="font-medium" />
              <span className="text-xs text-muted">{driverName(r.driver)}</span>
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-1 text-sm">
              {(
                [
                  ['Lap time', `${r.lap_time_s.toFixed(3)}s`, heatBg(lapRanks[i], n)],
                  ['Top speed', `${r.top_speed_kmh.toFixed(0)} km/h`, heatBg(topSpeedRanks[i], n)],
                  ['Min speed', `${r.min_speed_kmh.toFixed(0)} km/h`, heatBg(minSpeedRanks[i], n)],
                  [`Fastest corner${data.fastest_corner_number != null ? ` (T${data.fastest_corner_number})` : ''}`, r.fastest_corner_kmh != null ? `${r.fastest_corner_kmh.toFixed(0)} km/h` : '–', hasCornerData ? heatBg(cornerRanks[i], n) : 'transparent'],
                  ['Full throttle', `${(r.full_throttle_pct * 100).toFixed(1)}%`, heatBg(throttleRanks[i], n)],
                ] as const
              ).map(([term, value, bg]) => (
                <div key={term} className="px-2 py-1" style={{ backgroundColor: bg }}>
                  <dt className="text-xs text-ink">{term}</dt>
                  <dd className="num text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
      <div className="relative mt-6 max-sm:hidden">
      <div ref={containerRef} role="region" aria-label="Car character table, scrolls sideways" tabIndex={0} className="overflow-x-auto overscroll-x-contain">
        <table
          className="w-full min-w-[680px] border-collapse text-sm"
          aria-label={`${sprint ? 'Sprint qualifying' : 'Qualifying'} car character by team`}
        >
          <thead>
            <tr className="text-left text-xs text-muted">
              <th scope="col" className="px-4 py-2.5 font-medium">Team</th>
              <HeadCell
                label="Lap time (s)"
                hint={`Best single-lap ${sprint ? 'sprint qualifying' : 'qualifying'} time`}
              />
              <HeadCell label="Top speed (km/h)" hint="Highest speed reached on the lap" />
              <HeadCell label="Min speed (km/h)" hint="Slowest speed on the lap, usually in the tightest corner" />
              <HeadCell
                label={`Fastest corner (km/h)${data.fastest_corner_number != null ? ` (T${data.fastest_corner_number})` : ''}`}
                hint="Speed through the circuit's fastest corner, the same corner for every team"
              />
              <HeadCell label="Full throttle (%)" hint="Share of the lap spent at full throttle" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              return (
                <tr key={r.constructor} className="border-t border-border">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <TeamMark team={r.constructor} className="font-medium" />
                      <span className="whitespace-nowrap text-xs text-muted">{driverName(r.driver)}</span>
                    </div>
                  </td>
                  <Cell bg={heatBg(lapRanks[i], n)}>{r.lap_time_s.toFixed(3)}s</Cell>
                  <Cell bg={heatBg(topSpeedRanks[i], n)}>{r.top_speed_kmh.toFixed(0)} km/h</Cell>
                  <Cell bg={heatBg(minSpeedRanks[i], n)}>{r.min_speed_kmh.toFixed(0)} km/h</Cell>
                  <Cell bg={hasCornerData ? heatBg(cornerRanks[i], n) : 'transparent'}>
                    {r.fastest_corner_kmh != null ? `${r.fastest_corner_kmh.toFixed(0)} km/h` : '–'}
                  </Cell>
                  <Cell bg={heatBg(throttleRanks[i], n)}>{(r.full_throttle_pct * 100).toFixed(1)}%</Cell>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <ScrollFadeEdge visible={canScrollRight} />
      </div>

      {!hasCornerData && <CornerDataNote />}

      {data.sector_dominance.length > 0 && (
        <div className="mt-6 border-t border-border pt-5">
          <p className="kicker text-muted">Sector dominance</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {data.sector_dominance.map((d) => (
              <div
                key={d.sector}
                className="rounded-panel border border-border p-3"
                style={d.constructor ? { backgroundColor: teamColorWithAlpha(d.constructor, 0.09) } : undefined}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted">Sector {d.sector}</span>
                  {d.constructor && <TeamRule team={d.constructor} />}
                </div>
                {d.constructor ? (
                  <>
                    <p className="mt-1 text-sm font-medium text-ink">{d.constructor}</p>
                    {/* margin_s is the cushion OVER the next-best team; "+X.XXXs" reads as a
                        deficit everywhere else on the site, so phrase it as an advantage. */}
                    <p className="num mt-0.5 text-sm text-muted">
                      {d.best_time_s.toFixed(3)}s
                      {d.margin_s != null && <span className="text-accent-text"> {d.margin_s.toFixed(3)}s clear</span>}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-muted">No clear best</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <p className="mt-2 text-sm text-muted">
        The five fastest teams, one car each: the team's faster driver, on their best representative lap in this
        session. Cells shade more strongly as a car ranks higher on that metric among these five.
      </p>
    </div>
  )
}
