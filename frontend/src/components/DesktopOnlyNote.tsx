import { useState } from 'react'
import { Tooltip } from '@/components/Tooltip'

// Flags a visualization that's been swapped out on mobile. A real `.glass` panel (solid border, hard shadow) rather
// than muted placeholder text, so it reads as a deliberate callout. `nested` inside a card: a rule, not a second box.
export function DesktopOnlyNote({ children, className = '', nested = false }: { children: React.ReactNode; className?: string; nested?: boolean }) {
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard.writeText(window.location.href).then(() => setCopied(true), () => {})
  return (
    <div data-export="omit" className={`md:hidden ${nested ? 'border-t border-border pt-4' : 'glass rounded-panel p-5'} ${className}`}>
      <p className="kicker text-accent-text">Desktop experience</p>
      <p className="mt-1.5 text-sm leading-relaxed text-ink">{children}</p>
      <Tooltip label={copied ? 'Copied: paste it on your computer' : "Copy this page's address to open it on a computer"} align="start">
        <button type="button" onClick={copy} className="mt-1 min-h-11 cursor-pointer text-sm text-ink underline underline-offset-4">
          {copied ? 'Link copied' : 'Copy link'}
        </button>
      </Tooltip>
    </div>
  )
}
