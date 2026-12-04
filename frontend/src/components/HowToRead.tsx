import { useId, useState } from 'react'
import { Tooltip } from '@/components/Tooltip'

/** A chart's reading help: one sentence to read it by, the full explanation one press away. Never exported. */
export function HowToRead({ lead, className = 'mb-4', children }: { lead?: string; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div data-export="omit" className={`max-w-[60ch] text-sm text-muted ${className}`}>
      {lead && <p>{lead}</p>}
      <Tooltip label={open ? 'Hide the full explanation' : 'Show what each mark means and how it is measured'} align="start">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="min-h-11 cursor-pointer text-ink underline underline-offset-4">
          How to read this chart
        </button>
      </Tooltip>
      <p id={id} hidden={!open}>{children}</p>
    </div>
  )
}
