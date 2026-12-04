import { Link } from 'react-router-dom'
import { Tooltip } from '@/components/Tooltip'
import { useApi, type SeasonWeekendRow } from '@/lib/api'
import { BUTTON_BOX } from '@/lib/button'
import { shortRaceDate } from '@/lib/seasonStatus'

// Previous and next round of the same season, so comparing weekends doesn't go through the list.
export function WeekendPager({ year, round }: { year: number; round: number }) {
  const { data } = useApi<SeasonWeekendRow[]>(`/season/${year}/weekends`)
  const rows = data ?? []
  const at = rows.findIndex((r) => r.round === round)
  if (at < 0) return null
  const links = [
    { word: 'Previous', row: rows[at - 1], side: '' },
    { word: 'Next', row: rows[at + 1], side: 'sm:ml-auto sm:text-right' },
  ]
  return (
    <nav aria-label="Other rounds" data-export="omit" className="mt-16 flex flex-col gap-4 sm:flex-row">
      {links.map(
        ({ word, row, side }) =>
          row && (
            <Tooltip key={word} label={`Open round ${row.round}`} className={`relative flex ${side}`}>
              <Link to={`/weekends/${year}/${row.round}`} className={`${BUTTON_BOX} min-h-14 w-full bg-surface px-5 py-2 text-lg sm:w-auto`}>
                {word}: {row.event_name}
                {!row.ingested && row.date_utc ? `, ${shortRaceDate(row.date_utc)}` : ''}
              </Link>
            </Tooltip>
          ),
      )}
    </nav>
  )
}
