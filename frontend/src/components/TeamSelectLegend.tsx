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
  align: 'start' | 'end'
}) {
  if (row.disabled) {
    return (
      <li>
        <div className="grid min-h-11 w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-3 px-2 py-1 text-sm text-muted [&_[aria-hidden]]:opacity-40">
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
        className={`grid min-h-11 w-full cursor-pointer ${stackValue ? 'grid-cols-[1.25rem_minmax(0,1fr)]' : 'grid-cols-[1.25rem_minmax(0,1fr)_auto]'} items-center gap-x-3 border-[0.75px] border-ink/20 px-2 py-1 text-left text-sm transition-[opacity,box-shadow] duration-150 hover:shadow-[inset_0_0_0_1.5px_var(--color-ink)] ${
          // No team-colour fill (the "typographic rows over coloured blocks" standard): the colour lives on TeamMark's
          // rule, and a selected row holds the ink outline that hover previews.
          isSelected ? 'shadow-[inset_0_0_0_1.5px_var(--color-ink)]' : 'shadow-[inset_0_0_0_1.5px_transparent]'
        } ${isDimmed ? 'text-muted [&_[aria-hidden]]:opacity-40' : ''}`}
      >
        <span className="num text-xs text-muted">{rank}</span>
        {stackValue ? (
          // Narrow screens: the value sits under the name so a long name never gets cut to make room.
          <span className="flex min-w-0 flex-col">
            <TeamMark team={row.team} label={row.label} className={isSelected ? 'font-semibold' : 'font-medium'} />
            {row.value && <span className={`num pl-[11px] text-xs ${isDimmed ? 'text-muted' : 'text-ink'}`}>{row.value}</span>}
          </span>
        ) : (
          <>
            <TeamMark team={row.team} label={row.label} className={isSelected ? 'font-semibold' : 'font-medium'} />
            {row.value && <span className={`num text-xs ${isDimmed ? 'text-muted' : 'text-ink'}`}>{row.value}</span>}
          </>
        )}
      </button>
  )
  return (
    <li>
      <Tooltip
        label={[isSelected ? 'Drop it from the selection.' : 'Show only the lines you select.', row.title].filter(Boolean).join(' ')}
        align={align}
        wrap
        passthrough
        className="relative block w-full"
      >
        {button}
      </Tooltip>
    </li>
  )
}

// Click-to-isolate chart legend, shared by every chart that lets you click a team to isolate
// its line/series (Tyre degradation, Gap by round): clicking toggles that team into `selected`;
// the chart filters to just the selected teams (or everyone, when nothing's selected).
//
// Explicit two-column split, not native CSS multi-column (whose auto-balance can't be controlled). Columns fill
// top-to-bottom, so ranks read straight down column 1; with an odd field the left column takes the extra row.
// Fixed at 2 columns (not width-driven): a min-width-per-column rule collapsed to one column on most phones.
export function TeamSelectLegend({
  rows,
  selected,
  onToggle,
  isFiltering,
  stackValue = false,
  noun = 'team',
}: {
  noun?: 'team' | 'power unit'
  rows: TeamSelectRow[]
  selected: Set<string>
  onToggle: (team: string) => void
  isFiltering: boolean
  // Put each row's value under its name (for phones) instead of beside it.
  stackValue?: boolean
}) {
  const half = Math.ceil(rows.length / 2)
  const col1 = rows.slice(0, half)
  const col2 = rows.slice(half)
  return (
    <div>
      <div data-export="omit" className="mb-2 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-muted">Select a {noun} to show only its line.</p>
        {isFiltering && (
          <Tooltip label="Clear the selection and draw every line again" align="end">
            <button
              type="button"
              onClick={() => selected.forEach(onToggle)}
              className="min-h-11 cursor-pointer text-sm text-accent-text underline"
            >
              Show all {noun}s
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
            <Row key={r.team} row={r} rank={i + 1 + half} selected={selected} isFiltering={isFiltering} onToggle={onToggle} stackValue={stackValue} align="end" />
          ))}
        </ol>
      </div>
    </div>
  )
}
