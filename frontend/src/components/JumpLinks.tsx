import { Tooltip } from '@/components/Tooltip'
import { BUTTON_OUTLINE } from '@/lib/button'
import { jumpToSection } from '@/lib/jumpToSection'

// The section rail only fits from 1400px; below that this row, in the page flow (never sticky), does its job.
// `pending` lists the usual labels while the page loads: the row is laid out invisibly, so nothing below shifts
// when the real one arrives.
export function JumpLinks({ sections: loaded, pending }: { sections: { id: string; label: string }[]; pending?: string[] }) {
  const sections = pending ? pending.map((label) => ({ id: label, label })) : loaded
  if (sections.length < 2) return null
  return (
    <nav aria-label="Jump to a section" data-export="omit" className={`mt-8 flex flex-wrap gap-3 min-[1400px]:hidden ${pending ? 'invisible' : ''}`}>
      {sections.map((s) => (
        <Tooltip key={s.id} label={`Scroll to ${s.label}`}>
          <button type="button" onClick={() => jumpToSection(s.id)} className={`${BUTTON_OUTLINE} min-h-11 px-4 text-lg`}>
            {s.label}
          </button>
        </Tooltip>
      ))}
    </nav>
  )
}
