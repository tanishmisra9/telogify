import { CardHeader } from '@/components/ExportButton'
import { RankingTable } from '@/components/RankingTable'
import { TeamRule } from '@/components/TeamMark'
import type { PracticeRankingData, PracticeRankingRow } from '@/lib/api'
import { clipCeiling } from '@/lib/barAxis'
import { heatBg, tiedRank } from '@/lib/heat'
import { spreadTicks } from '@/lib/ladder'
import { formatLap, practiceFormSentence, practiceViewLabel } from '@/lib/practice'
import { teamShortName } from '@/lib/teamColors'

const SECTORS = ['1', '2', '3'] as const
const COLS = 'grid grid-cols-[minmax(0,1.7fr)_repeat(4,minmax(0,1fr))] items-center gap-1 sm:gap-2'

// Where each team is strong: its gap to the best team in every sector, and its top speed, shaded by column rank.
function StrengthGrid({ rows }: { rows: PracticeRankingRow[] }) {
  // Ranked at the precision shown, so two cells that read the same are shaded the same.
  const sectorRanks = SECTORS.map((s) =>
    tiedRank(rows.map((r) => (r.sector_gap_s[s] == null ? null : Number(r.sector_gap_s[s].toFixed(3)))), true),
  )
  const speedRanks = tiedRank(rows.map((r) => (r.top_speed_kmh == null ? null : Math.round(r.top_speed_kmh))), false)
  // Phones: no cell padding, smaller digits and no "+", or the figures run into each other below 390px.
  const cell = 'num rounded-panel py-1.5 text-right text-[0.6875rem] min-[390px]:text-xs sm:px-2 sm:text-sm'

  return (
    <div role="table" aria-label="Sector gaps and top speed by team">
      <div role="row" className={`${COLS} border-b border-border pb-2 text-xs text-muted sm:text-sm`}>
        <span role="columnheader">Team</span>
        {SECTORS.map((s) => (
          <span role="columnheader" key={s} className="text-right sm:px-2">
            <span className="sr-only sm:hidden">Sector {s}</span>
            <span aria-hidden className="sm:hidden">S{s}</span>
            <span className="max-sm:hidden">Sector {s}</span>
          </span>
        ))}
        <span role="columnheader" className="text-right sm:px-2">Top km/h</span>
      </div>
      {rows.map((r, i) => (
        <div role="row" key={r.constructor} className={`${COLS} py-1 ${i > 0 ? 'border-t border-border' : ''}`}>
          <span role="cell" className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-ink sm:gap-2 sm:text-sm">
            <TeamRule team={r.constructor} />
            <span className="truncate">
              <span className="hidden sm:inline">{r.constructor}</span>
              <span className="sm:hidden">{teamShortName(r.constructor)}</span>
            </span>
          </span>
          {SECTORS.map((s, c) => {
            const gap = r.sector_gap_s[s]
            return (
              <span role="cell" key={s} className={`${cell} text-ink`} style={{ background: gap == null ? undefined : heatBg(sectorRanks[c][i], rows.length) }}>
                {gap == null ? '–' : gap < 0.0005 ? 'best' : (<><span className="hidden min-[390px]:inline">+</span>{gap.toFixed(3)}</>)}
              </span>
            )
          })}
          <span role="cell" className={`${cell} text-ink`} style={{ background: r.top_speed_kmh == null ? undefined : heatBg(speedRanks[i], rows.length) }}>
            {r.top_speed_kmh == null ? '–' : r.top_speed_kmh.toFixed(0)}
          </span>
        </div>
      ))}
    </div>
  )
}

export function PracticeTeamRanking({ data }: { data: PracticeRankingData }) {
  const leader = data.rows.find((r) => r.rank === 1)
  const gaps = data.rows.flatMap((r) => (r.gap_s == null ? [] : [r.gap_s]))
  // Same rule as the sector bars: one team far off must not flatten everyone else's bar.
  const ceiling = clipCeiling(gaps)
  const axisMax = ceiling ?? Math.max(0, ...gaps)

  return (
    <div data-export-card className="glass rounded-panel p-5 sm:p-6">
      <CardHeader
        className=""
        title={<h2 className="font-display text-[2.025rem] font-semibold tracking-tight sm:text-[2.7rem]">Team ranking</h2>}
        name="Team ranking"
        view={practiceViewLabel(data.session)}
        note="Theoretical lap: each team's best three sectors. Practice only, so indicative."
      />
      <p className="mt-3 max-w-[60ch] text-sm text-muted">
        Teams ranked by theoretical lap: the best sector 1, 2 and 3 set by either car.
        {leader?.theoretical_lap_s != null && (
          <> Fastest: <span className="text-ink">{leader.constructor}, <span className="num">{formatLap(leader.theoretical_lap_s)}</span></span>.</>
        )}
        {data.form_from &&
          (data.session === null
            ? ` Arrows show places gained or lost once ${data.form_to} is added.`
            : ` Arrows show places gained or lost compared with ${data.form_from}.`)}
      </p>
      <div className="mt-5">
        <RankingTable
          rows={data.rows.map((r) => ({
            key: r.constructor,
            colorTeam: r.constructor,
            label: r.constructor,
            rank: r.rank,
            gap: r.gap_s,
            formPlaces: r.form_places,
          }))}
          fmtGap={(d) => `+${d.toFixed(3)}s`}
          tickLabel={(t) => (t === 0 ? '0' : `+${t}s`)}
          ticks={axisMax > 0 ? spreadTicks(0, axisMax, 4) : [0]}
          scaleMax={ceiling ?? undefined}
          formHint={(places) => practiceFormSentence(places, data.session, data.form_from, data.form_to)}
        />
      </div>
      {ceiling != null && (
        <p className="mt-2 text-sm text-muted">A bar marked // runs past the scale; its figure is the real gap.</p>
      )}
      <h3 className="mb-2 mt-8 text-[1.35rem] font-semibold text-ink">Sector strengths and top speed</h3>
      <StrengthGrid rows={data.rows} />
      <p data-export="omit" className="mt-3 max-w-[60ch] text-sm text-muted">
        Indicative: practice fuel loads and engine modes vary between runs. A theoretical lap can join sectors from
        different laps and drivers, so it is not a time anyone drove. In a session where a team ran a reserve driver,
        its figures can rest on that car.
      </p>
    </div>
  )
}
