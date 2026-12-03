import { SrTable } from '@/components/SrTable'
import { roundRuns, sparkMax } from '@/lib/reportSeries'
import { resolveTeamColor } from '@/lib/teamColors'

export interface SparkSeries {
  key: string
  label: string
  // `hollow` marks a reading on a different measure (a 0-100 only start round).
  points: { round: number; value: number; hollow?: boolean }[]
}

const W = 200
const H = 56
const PAD = 4

// The season report's by-round view: one small chart per team, every round of the season at any width, all on the same
// scale with the round's best (0) at the top. Eleven lines on one plot could not be told apart on paper.
export function TeamSparkGrid({
  series,
  rounds,
  fmt,
  caption,
}: {
  series: SparkSeries[]
  rounds: number[]
  fmt: (v: number) => string
  caption: string
}) {
  const values = series.flatMap((s) => s.points.map((p) => p.value))
  const max = sparkMax(values)
  const beyond = values.filter((v) => v > max).length
  const x = (round: number) => PAD + (rounds.length < 2 ? 0.5 : rounds.indexOf(round) / (rounds.length - 1)) * (W - 2 * PAD)
  const y = (v: number) => PAD + (Math.min(v, max) / max) * (H - 2 * PAD)
  return (
    <figure className="mt-5 break-inside-avoid">
      <figcaption className="text-sm text-muted">
        {caption} Every panel runs from round {rounds[0]} to round {rounds[rounds.length - 1]}, with the best of the
        round on the top line and {fmt(max)} on the bottom one.
        {beyond > 0 && ` A square is a reading further back than that (${beyond} in all).`}
      </figcaption>
      <div aria-hidden className="mt-3 grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4 print:grid-cols-4">
        {series.map((s) => {
          const color = resolveTeamColor(s.key)
          return (
            <div key={s.key} className="break-inside-avoid">
              <span className="block truncate text-xs font-medium text-ink">{s.label}</span>
              <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 block w-full">
                <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--color-border)" />
                <line x1="0" x2={W} y1={y(max)} y2={y(max)} stroke="var(--color-border)" />
                {roundRuns(s.points, rounds).map((run) => (
                  <polyline
                    key={run[0].round}
                    fill="none"
                    stroke={color}
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                    points={run.map((p) => `${x(p.round)},${y(p.value)}`).join(' ')}
                  />
                ))}
                {s.points.map((p) => {
                  const mark = { fill: p.hollow ? 'var(--color-bg)' : color, stroke: color }
                  return p.value > max ? (
                    <rect key={p.round} x={x(p.round) - 3} y={y(p.value) - 3} width="6" height="6" {...mark} />
                  ) : (
                    <circle key={p.round} cx={x(p.round)} cy={y(p.value)} r="2" {...mark} />
                  )
                })}
              </svg>
            </div>
          )
        })}
      </div>
      <SrTable
        caption={caption}
        head={['Team', ...rounds.map((r) => `Round ${r}`)]}
        rows={series.map((s) => {
          const by = new Map(s.points.map((p) => [p.round, p.value]))
          return [s.label, ...rounds.map((r) => (by.has(r) ? fmt(by.get(r)!) : 'no data'))]
        })}
      />
    </figure>
  )
}
