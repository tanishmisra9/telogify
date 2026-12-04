import { useState } from 'react'
import { ChartTabs } from '@/components/ChartTabs'
import { CardHeader } from '@/components/ExportButton'
import { driverName } from '@/lib/drivers'
import { canSwitchGap, gapText, type GapTo } from '@/lib/finishing'
import { teamColorWithAlpha } from '@/lib/teamColors'
import type { ResultRow } from '@/lib/api'

// No items-center: a cell with genuinely empty content (no points scored) would then get a
// shorter box than its text-bearing row-mates, leaving a gap in the team-color wash. Default
// stretch fills every cell to the row's full height instead; the shared py-3 padding already
// centers content visually.
const HEAD = 'border-b border-border px-2 pb-2 text-sm font-semibold text-ink'
// Below sm each car is its own two-line block (position, driver and team, points, then time and tyres); from sm the
// row dissolves (`contents`) into the table grid above.
const ROW = 'max-sm:grid max-sm:grid-cols-[2rem_minmax(0,1fr)_auto] max-sm:items-baseline max-sm:gap-x-1 max-sm:border-t max-sm:border-border max-sm:bg-(--wash) max-sm:py-2 sm:contents'

// Cells touch (no grid gap) with matching horizontal padding instead, so a row's border-top
// reads as one continuous line rather than breaking across the column gutters.
//
// Team color: a low, capped-opacity wash across the whole row, the same restrained recipe as
// the Ranking heatmap. Text stays ink/muted throughout, never the raw team hex — several team
// colors (Mercedes cyan, Williams/Racing Bulls light blue, Haas light gray) fail body-text
// contrast on this site's cream/espresso backgrounds, so the hue lives in the background wash
// where a low alpha can't break readability.
export function Results({ rows }: { rows: ResultRow[] }) {
  const [gapTo, setGapTo] = useState<GapTo>('leader')
  const switchable = rows.length > 0 && canSwitchGap(rows)

  return (
    <div>
      <CardHeader
        className="mb-6"
        title={<h2 className="font-display text-[2.025rem] font-semibold tracking-tight sm:text-[2.7rem]">Finishing order</h2>}
        name="Finishing order"
        view={switchable ? (gapTo === 'leader' ? 'Gap to the leader' : 'Gap to the car ahead') : undefined}
      />
      {rows.length === 0 && <p className="text-sm text-muted">No results.</p>}
      {switchable && (
        // Same labelled-switcher shape as the Race start chart's control bar.
        <div data-export="omit" className="mb-5 flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:gap-7">
          <span className="shrink-0 whitespace-nowrap font-display text-sm font-medium tracking-tight text-muted sm:w-[4.25rem] sm:text-base">Gap to</span>
          <ChartTabs
            ariaLabel="Gap to the leader or to the car ahead"
            active={gapTo}
            onChange={setGapTo}
            tabs={[
              { value: 'leader', label: 'Leader', hint: 'Seconds behind the winner' },
              { value: 'ahead', label: 'Car ahead', hint: 'Seconds behind the car directly in front' },
            ]}
          />
        </div>
      )}
    {rows.length > 0 && (
    <div role="region" aria-label="Finishing order table" tabIndex={0} className="sm:overflow-x-auto">
      <div role="table" className="sm:grid sm:min-w-[586px] sm:grid-cols-[3.5rem_1.2fr_1fr_8.5rem_6rem_7.5rem]" aria-label="Finishing order">
        <div role="row" className="max-sm:sr-only sm:contents">
          {['Position', 'Driver', 'Team'].map((h) => (
            <span role="columnheader" key={h} className={HEAD}><span className="sr-only">{h}</span></span>
          ))}
          <span role="columnheader" className={`${HEAD} text-center`}>Tyres</span>
          <span role="columnheader" className={`${HEAD} text-center`}>Pts</span>
          <span role="columnheader" className={`${HEAD} text-center`}>Time</span>
        </div>
        {rows.map((r, i) => {
          // Strategy comes back empty when there is no tyre data to show (every stint unknown, or
          // no stints at all, e.g. a DNS); grey the row out so the blank Tyres cell reads as
          // missing, not as a bug. Muted text, not opacity: opacity-50 dropped the row to 2.2:1.
          const b = `${i > 0 ? 'sm:border-t sm:border-border' : ''}${r.strategy === '' ? ' text-muted! [&_*]:text-muted!' : ''} px-2 sm:bg-(--wash) sm:py-3`
          return (
            <div role="row" key={`${r.position}-${r.driver}`} className={ROW} style={{ '--wash': teamColorWithAlpha(r.constructor, 0.09) } as React.CSSProperties}>
              <span role="cell" className={`num text-sm text-muted max-sm:col-start-1 max-sm:row-span-3 max-sm:row-start-1 ${b}`}>{r.position ?? '–'}</span>
              <span role="cell" className={`font-display font-medium text-ink max-sm:col-start-2 max-sm:row-start-1 ${b}`}>{driverName(r.driver)}</span>
              <span role="cell" className={`text-sm text-ink max-sm:col-start-2 max-sm:row-start-2 ${b}`}>{r.constructor}</span>
              <span role="cell" className={`num text-sm tracking-wide text-ink max-sm:col-start-3 max-sm:row-start-2 max-sm:text-right sm:text-center ${b}`}>{r.strategy}</span>
              <span role="cell" className={`num text-sm font-medium text-ink max-sm:col-start-2 max-sm:row-start-3 sm:text-center ${b}`}>
                {r.points > 0 && <>{r.points}<span className="font-normal text-muted sm:hidden"> pts</span></>}
              </span>
              <span role="cell" className={`num text-sm text-ink max-sm:col-start-3 max-sm:row-start-1 max-sm:text-right sm:text-center ${b}`}>{gapText(r, gapTo)}</span>
            </div>
          )
        })}
      </div>
    </div>
    )}
    </div>
  )
}
