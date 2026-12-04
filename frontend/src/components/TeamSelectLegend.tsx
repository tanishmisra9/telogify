import { TeamMark } from '@/components/TeamMark'
import { Tooltip } from '@/components/Tooltip'

export interface TeamSelectRow {
  team: string
  value?: string
  // A row with no data for the current filter (e.g. a team that never ran the selected tyre
  // compound): rendered greyed, non-interactive, and unranked. Consumers that never have this
  // case (SeasonTrendChart, SeasonDeploymentChart) simply omit it.
  disabled?: boolean
  // Display text override: `team` still drives the color, `label` overrides what's shown
  // (e.g. SeasonDeploymentChart's power-unit toggle: color from the works team, label from
  // the manufacturer name).
  label?: string
  // Site Tooltip on the row (e.g. what a rank-movement arrow means).
  title?: string
}

const COL_SIZE = 5

function Row({
  row,
  rank,
  selected,
  isFiltering,
  onToggle,
  stackValue,
  align,
}: {
  row: TeamSelectRow
  // Absolute 1-based rank across the whole (pre-split) list, not the position within whichever
  // column/row this renders in -- so the split into columns below doesn't restart the numbering.
  rank: number
  selected: Set<string>
  isFiltering: boolean
  onToggle: (team: string) => void
  stackValue: boolean
  // Where the hint bubble anchors: the right column hugs its right edge so it can't run off the card.
  align: 'center' | 'start' | 'end'
}) {
  if (row.disabled) {
    return (
      <li>
        <div className="grid min-h-11 w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-3 px-2 py-1 text-sm opacity-40">
          <span aria-hidden />
          <TeamMark team={row.team} label={row.label} className="font-medium" />
          {row.value && <span className="num text-xs text-muted">{row.value}</span>}
        </div>
      </li>
    )
  }
  const isSelected = selected.has(row.team)
  const isDimmed = isFiltering && !isSelected
  const button = (
      <button
        type="button"
        onClick={() => onToggle(row.team)}
        aria-pressed={isSelected}
        // several rows can be on at once, so pressing one only adds or removes that one
        aria-label={isSelected ? `Remove ${row.label ?? row.team} from the selection` : `Show only ${row.label ?? row.team}${isFiltering ? ' as well' : ''}`}
        className={`grid min-h-11 w-full cursor-pointer ${stackValue ? 'grid-cols-[1.25rem_minmax(0,1fr)]' : 'grid-cols-[1.25rem_minmax(0,1fr)_auto]'} items-center gap-x-3 border-[0.75px] border-ink/20 px-2 py-1 text-left text-sm transition-[opacity,box-shadow] duration-150 hover:shadow-[inset_0_0_0_1.5px_var(--color-ink)] ${
          // No team-colour fill (the "typographic rows over coloured blocks" standard): the colour lives on TeamMark's
          // rule, and a selected row holds the ink outline that hover previews.
          isSelected ? 'shadow-[inset_0_0_0_1.5px_var(--color-ink)]' : 'shadow-[inset_0_0_0_1.5px_transparent]'
        } ${isDimmed ? 'opacity-40' : ''}`}
      >
        <span className="num text-xs text-muted">{rank}</span>
        {stackValue ? (
          // Narrow screens: the value sits under the name so a long name never gets cut to make room.
          <span className="flex min-w-0 flex-col">
            <TeamMark team={row.team} label={row.label} className={isSelected ? 'font-semibold' : 'font-medium'} />
            {row.value && <span className="num pl-[11px] text-xs text-ink">{row.value}</span>}
          </span>
        ) : (
          <>
            <TeamMark team={row.team} label={row.label} className={isSelected ? 'font-semibold' : 'font-medium'} />
            {row.value && <span className="num text-xs text-ink">{row.value}</span>}
          </>
        )}
      </button>
  )
  return (
    <li>
      {row.title ? (
        <Tooltip label={row.title} align={align} wrap className="relative block w-full">
          {button}
        </Tooltip>
      ) : (
        button
      )}
    </li>
  )
}

// Click-to-isolate chart legend, shared by every chart that lets you click a team to isolate
// its line/series (Tyre degradation, Gap by round): clicking toggles that team into `selected`;
// the chart filters to just the selected teams (or everyone, when nothing's selected).
//
// Explicit two-column split (ranks 1-5, then 6-10), not native CSS multi-column: multi-column's
// auto-balance gives an uneven split (e.g. 6/5) with no control over it, and can't express "any
// remainder gets its own centered row" at all. Columns fill top-to-bottom (rank 1-5 reads straight
// down column 1, not zigzagging row-major across both), which is both the correct reading order
// and the compact, space-efficient shape a single top-down list can't give an 11-team field.
// Fixed at 2 columns of 5 (not width-driven): a min-width-per-column rule collapsed to one column
// -- and a lot of empty space beside it -- on anything narrower than ~30rem, which is most phones.
export function TeamSelectLegend({
  rows,
  selected,
  onToggle,
  isFiltering,
  stackValue = false,
}: {
  rows: TeamSelectRow[]
  selected: Set<string>
  onToggle: (team: string) => void
  isFiltering: boolean
  // Put each row's value under its name (for phones) instead of beside it.
  stackValue?: boolean
}) {
  const col1 = rows.slice(0, COL_SIZE)
  const col2 = rows.slice(COL_SIZE, COL_SIZE * 2)
  const rest = rows.slice(COL_SIZE * 2)

  return (
    <div>
      <div data-export="omit" className="mb-2 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-muted">Select a team to show only its line.</p>
        {isFiltering && (
          <Tooltip label="Clear the selection and draw every line again" align="end">
            <button
              type="button"
              onClick={() => selected.forEach(onToggle)}
              className="min-h-11 cursor-pointer text-sm text-accent-text underline"
            >
              Show all teams
            </button>
          </Tooltip>
        )}
      </div>
      <div className="grid grid-cols-2">
        <ol>
          {col1.map((r, i) => (
            <Row key={r.team} row={r} rank={i + 1} selected={selected} isFiltering={isFiltering} onToggle={onToggle} stackValue={stackValue} align="start" />
          ))}
        </ol>
        <ol>
          {col2.map((r, i) => (
            <Row key={r.team} row={r} rank={i + 1 + COL_SIZE} selected={selected} isFiltering={isFiltering} onToggle={onToggle} stackValue={stackValue} align="end" />
          ))}
        </ol>
      </div>
      {rest.length > 0 && (
        <ol className="mx-auto mt-0 w-1/2 min-w-[12rem]">
          {rest.map((r, i) => (
            <Row
              key={r.team}
              row={r}
              rank={i + 1 + COL_SIZE * 2}
              selected={selected}
              isFiltering={isFiltering}
              onToggle={onToggle}
              stackValue={stackValue}
              align="center"
            />
          ))}
        </ol>
      )}
    </div>
  )
}
