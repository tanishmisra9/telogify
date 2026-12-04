import { Link } from 'react-router-dom'
import { Tooltip } from '@/components/Tooltip'
import { BUTTON_BOX } from '@/lib/button'

// The quiet ask, shown where a reader has just finished something. Reading is the page's job, so this stays a
// plain panel with an unfilled button. At most one per page.
export function SubscribeCta({ className = '' }: { className?: string }) {
  return (
    <div data-export="omit" className={`glass flex flex-col items-start gap-4 rounded-panel p-6 sm:flex-row sm:items-center sm:justify-between ${className}`}>
      <p className="font-display text-xl leading-tight tracking-tight sm:text-2xl">Get the next race&apos;s insights by email.</p>
      <Tooltip label="Go to the email signup" align="end">
        <Link to="/subscribe" className={`${BUTTON_BOX} min-h-11 shrink-0 bg-surface px-5 text-xl`}>
          Subscribe
        </Link>
      </Tooltip>
    </div>
  )
}
