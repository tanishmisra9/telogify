import { Link } from 'react-router-dom'
import { TeamMark } from '@/components/TeamMark'
import type { SeasonPodium } from '@/lib/api'
import { driverName } from '@/lib/drivers'
import { resolveTeamColor, teamColorWithAlpha } from '@/lib/teamColors'

// Step heights, in display order (2nd, 1st, 3rd): the classic podium silhouette.
const STEPS = [
  { position: 2, height: 'h-14' },
  { position: 1, height: 'h-20' },
  { position: 3, height: 'h-10' },
]

/** Podium tallies per team, most podiums first (ties by wins). */
export function podiumTally(podiums: SeasonPodium[]): { team: string; podiums: number; wins: number }[] {
  const by = new Map<string, { team: string; podiums: number; wins: number }>()
  for (const r of podiums)
    for (const p of r.podium) {
      const t = by.get(p.constructor) ?? { team: p.constructor, podiums: 0, wins: 0 }
      t.podiums += 1
      if (p.position === 1) t.wins += 1
      by.set(p.constructor, t)
    }
  return [...by.values()].sort((a, b) => b.podiums - a.podiums || b.wins - a.wins)
}

// The season report's race-by-race section: one small podium per race (team colour + driver code on the step,
// full names in the label), above a tally bar of podiums per team. Main race only.
export function PodiumGrid({ year, podiums }: { year: number; podiums: SeasonPodium[] }) {
  const tally = podiumTally(podiums)
  const total = tally.reduce((n, t) => n + t.podiums, 0)
  return (
    <div>
      <div aria-hidden className="flex h-4 w-full overflow-hidden border-[1.5px] border-ink">
        {tally.map((t) => (
          <span key={t.team} style={{ width: `${(t.podiums / total) * 100}%`, backgroundColor: resolveTeamColor(t.team) }} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
        {tally.map((t) => (
          <li key={t.team} className="inline-flex items-center gap-2">
            <TeamMark team={t.team} />
            <span className="num text-muted">
              {t.podiums} podium{t.podiums === 1 ? '' : 's'}
              {t.wins > 0 && `, ${t.wins} win${t.wins === 1 ? '' : 's'}`}
            </span>
          </li>
        ))}
      </ul>

      <ol className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {podiums.map((r) => {
          const at = (pos: number) => r.podium.find((p) => p.position === pos)
          const label = r.podium.map((p) => `${p.position}. ${driverName(p.driver)} (${p.constructor})`).join(', ')
          return (
            <li key={r.round} className="break-inside-avoid">
              <Link
                to={`/weekends/${year}/${r.round}`}
                aria-label={`Round ${r.round}, ${r.event_name}: ${label}`}
                className="lift glass flex h-full flex-col rounded-panel p-4"
              >
                <span className="flex items-baseline gap-2">
                  <span className="num text-sm font-bold text-accent">{String(r.round).padStart(2, '0')}</span>
                  <span className="truncate font-display text-lg leading-tight">{r.event_name.replace(/ Grand Prix$/, '')}</span>
                </span>
                <span aria-hidden className="mt-4 grid grid-cols-3 items-end gap-1">
                  {STEPS.map(({ position, height }) => {
                    const p = at(position)
                    return (
                      <span key={position} className="flex flex-col items-center">
                        <span className="num mb-1 text-sm font-bold">{p?.driver ?? '?'}</span>
                        <span
                          className={`num flex w-full items-start justify-center border-t-[3px] pt-1 text-xs text-ink ${height}`}
                          style={{
                            borderTopColor: p ? resolveTeamColor(p.constructor) : undefined,
                            backgroundColor: p ? teamColorWithAlpha(p.constructor, 0.3) : undefined,
                          }}
                        >
                          {position}
                        </span>
                      </span>
                    )
                  })}
                </span>
                {at(1) && <span className="mt-3 text-xs text-muted">Won by {driverName(at(1)!.driver)}</span>}
              </Link>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
