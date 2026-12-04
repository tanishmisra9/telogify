import { Link } from 'react-router-dom'
import type { SeasonPodium } from '@/lib/api'
import { driverName } from '@/lib/drivers'
import { resolveTeamColor } from '@/lib/teamColors'

// Step heights, in display order (2nd, 1st, 3rd): the classic podium silhouette.
const STEPS = [
  { position: 2, height: 'h-7 print:h-6' },
  { position: 1, height: 'h-10 print:h-8' },
  { position: 3, height: 'h-5 print:h-5' },
]

export interface Tally {
  key: string // driver code, or team name for the team tally
  team: string
  wins: number
  podiums: number
}

/** Wins and podiums per driver (`by: 'driver'`, team = the team of their latest podium) or per team; most wins first,
 * then most podiums, then name. */
export function podiumTally(podiums: SeasonPodium[], by: 'driver' | 'team' = 'driver'): Tally[] {
  const out = new Map<string, Tally>()
  for (const r of [...podiums].sort((a, b) => a.round - b.round))
    for (const p of r.podium) {
      const team = p.constructor ?? UNKNOWN_TEAM
      const key = by === 'driver' ? p.driver : team
      const t = out.get(key) ?? { key, team, wins: 0, podiums: 0 }
      t.team = team
      t.podiums += 1
      if (p.position === 1) t.wins += 1
      out.set(key, t)
    }
  return [...out.values()].sort((a, b) => b.wins - a.wins || b.podiums - a.podiums || a.key.localeCompare(b.key))
}

const UNKNOWN_TEAM = 'Team not recorded'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// The season report's podium section. Wins first, as ruled rows per driver: one filled square per win, an outlined one
// per other podium, so the two counts read at a glance and the figures beside them say it in words. Then one small
// podium per race, drawn as outlined steps with the team colour only on the top edge (filled blocks in boxed cards were
// too heavy for twenty-odd races). Main race only.
export function PodiumGrid({ year, podiums }: { year: number; podiums: SeasonPodium[] }) {
  const drivers = podiumTally(podiums, 'driver')
  const teams = podiumTally(podiums, 'team')
  return (
    <div>
      <h3 className="kicker text-muted">Race wins</h3>
      <ol className="mt-3">
        {drivers.map((d, i) => (
          <li
            key={d.key}
            className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-1.5 print:py-0.5 sm:grid-cols-[14rem_minmax(0,1fr)_9.5rem] print:grid-cols-[17rem_minmax(0,1fr)_9.5rem] ${i > 0 ? 'border-t border-border' : ''}`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span aria-hidden className="h-3.5 w-1 shrink-0" style={{ backgroundColor: resolveTeamColor(d.team) }} />
              <span className="min-w-0 leading-tight">
                <span className="block font-medium text-ink print:mr-1.5 print:inline print:text-sm">{driverName(d.key)}</span>
                <span className="block text-xs text-muted print:inline">{d.team}</span>
              </span>
            </span>
            <span aria-hidden className="col-span-2 row-start-2 flex flex-wrap gap-1 sm:col-span-1 sm:row-start-1 sm:col-start-2">
              {Array.from({ length: d.podiums }, (_, k) => (
                <span key={k} className={`h-2.5 w-2.5 border-[1.5px] border-ink ${k < d.wins ? 'bg-ink' : ''}`} />
              ))}
            </span>
            <span className="num text-right text-sm text-ink sm:col-start-3">
              {plural(d.wins, 'win')}, {plural(d.podiums, 'podium')}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 border-[1.5px] border-ink bg-ink" /> Win
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 border-[1.5px] border-ink" /> Second or third
        </span>
        <span>
          By team:{' '}
          {teams.map((t) => `${t.key} ${t.wins} of ${t.podiums}`).join(', ')} (wins of podiums).
        </span>
      </p>

      <h3 className="kicker mt-6 break-after-avoid text-muted">Race by race</h3>
      <ol className="mt-3 grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4 lg:grid-cols-5 print:grid-cols-6 print:gap-x-3 print:gap-y-2">
        {podiums.map((r) => {
          const at = (pos: number) => r.podium.find((p) => p.position === pos)
          const label = r.podium.map((p) => `${p.position}. ${driverName(p.driver)} (${p.constructor ?? UNKNOWN_TEAM})`).join(', ')
          return (
            <li key={r.round} className="break-inside-avoid">
              <Link to={`/weekends/${year}/${r.round}`} className="group block">
                <span className="flex items-baseline gap-2 border-b border-border pb-1.5">
                  <span className="num text-xs text-muted">{String(r.round).padStart(2, '0')}</span>
                  <span className="truncate text-sm font-medium text-ink group-hover:underline print:text-[11px]">
                    {r.event_name.replace(/ Grand Prix$/, '')}
                  </span>
                </span>
                <span aria-hidden className="mt-2 grid grid-cols-3 items-end print:mt-0.5">
                  {STEPS.map(({ position, height }) => {
                    const p = at(position)
                    return (
                      <span key={position} className="flex flex-col items-center">
                        <span className={`num mb-1 text-xs print:mb-0 ${position === 1 ? 'font-bold text-ink' : 'text-muted'}`}>{p?.driver ?? '?'}</span>
                        <span
                          className={`num flex w-full items-start justify-center border-x border-t-[3px] border-x-ink/25 pt-0.5 text-[10px] text-muted ${height}`}
                          style={{ borderTopColor: p ? resolveTeamColor(p.constructor) : 'var(--color-border)' }}
                        >
                          {position}
                        </span>
                      </span>
                    )
                  })}
                </span>
                <span aria-hidden className="block border-t-[1.5px] border-ink" />
                <span className="sr-only">Grand Prix podium: {label}</span>
              </Link>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
