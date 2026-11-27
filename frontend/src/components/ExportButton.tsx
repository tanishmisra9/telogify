import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Tooltip } from '@/components/Tooltip'
import { exportFilename, footerLines } from '@/lib/exportName'
import { ExportSource } from '@/lib/exportSource'


// A tab switch or legend click starts a ~0.6s draw-in / morph; an export taken during it would freeze a half-drawn line.
const SETTLE_MS = 700

type State = 'idle' | 'busy' | 'done' | 'error'

const LABEL: Record<State, string> = {
  idle: 'Download PNG',
  busy: 'Preparing…',
  done: 'Downloaded',
  error: 'Export failed, try again',
}

function Icon({ state }: { state: State }) {
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const
  if (state === 'busy')
    return (
      <svg {...common} className="animate-spin motion-reduce:animate-none">
        <path d="M21 12a9 9 0 1 1-6.2-8.56" />
      </svg>
    )
  if (state === 'done')
    return (
      <svg {...common}>
        <path d="M20 6 9 17l-5-5" />
      </svg>
    )
  if (state === 'error')
    return (
      <svg {...common}>
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    )
  return (
    <svg {...common}>
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  )
}

// Desktop and tablet only (md+, the same cut as the desktop-only charts): a phone export was judged not worth the button.
// The one export control for every data card: put it inside an element marked `data-export-card`. `name` is the card's
// title, `view` the state worth naming (a tab, a unit), `note` a short reading caveat that replaces the captions the
// export leaves out, and `drawTitle` is drawn above the card for cards whose heading sits outside it (Trends).
interface ExportProps {
  name: string
  view?: string
  note?: string
  drawTitle?: string
}

// A card's top row: its title and controls (wrapping on a phone), with the export button pinned to the first line's
// right edge so it never drops onto a line of its own. Controls are left out of the image; the footer names the view.
export function CardHeader({
  title,
  controls,
  className = 'mb-4',
  ...exportProps
}: ExportProps & { title?: ReactNode; controls?: ReactNode; className?: string }) {
  return (
    <div className={`flex items-start gap-4 ${className}`}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
        {title}
        {controls && <div data-export="omit">{controls}</div>}
      </div>
      {/* One line of the h2 (font-size x 1.5): keeps the glyph centred on the title's first line. */}
      <div className="hidden h-[3.0375rem] items-center sm:h-[4.05rem] md:flex">
        <ExportButton {...exportProps} />
      </div>
    </div>
  )
}

export function ExportButton({ name, view, note, drawTitle }: ExportProps) {
  const source = useContext(ExportSource)
  const [state, setState] = useState<State>('idle')
  const ref = useRef<HTMLButtonElement>(null)
  const lastTouch = useRef(0)
  const reset = useRef<ReturnType<typeof setTimeout>>(undefined)

  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    // A control outside the card that changes it (Trends' Teams / Power units switch) sits in a `data-export-scope`.
    const card = ref.current?.closest('[data-export-scope]') ?? ref.current?.closest('[data-export-card]')
    if (!card) return
    const mark = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) lastTouch.current = Date.now()
    }
    card.addEventListener('click', mark, true)
    return () => {
      mounted.current = false
      card.removeEventListener('click', mark, true)
      clearTimeout(reset.current)
    }
  }, [])

  const run = async () => {
    const card = ref.current?.closest<HTMLElement>('[data-export-card]')
    if (!card || state === 'busy') return
    clearTimeout(reset.current)
    setState('busy')
    try {
      const wait = SETTLE_MS - (Date.now() - lastTouch.current)
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      const { exportCard } = await import('@/lib/exportImage')
      await exportCard(card, {
        filename: exportFilename([source, name, view]),
        title: drawTitle,
        lines: footerLines(source, drawTitle ?? name, view, note),
      })
      if (!mounted.current) return
      setState('done')
    } catch (e) {
      console.error('Chart export failed', e)
      if (!mounted.current) return
      setState('error')
    }
    reset.current = setTimeout(() => setState('idle'), 2500)
  }

  return (
    <span data-export="omit" className="hidden shrink-0 md:inline-flex">
      <Tooltip label={LABEL[state]} align="end">
        <button
          ref={ref}
          type="button"
          onClick={run}
          disabled={state === 'busy'}
          aria-label={state === 'idle' ? `Download ${name} as PNG` : LABEL[state]}
          // Same 40px circular target as the insight copy button (-m-3 + p-3 keeps the glyph where it sits).
          className={`-m-3 flex cursor-pointer items-center justify-center rounded-full p-3 transition-colors hover:bg-accent/10 hover:text-accent active:bg-accent/20 disabled:cursor-wait ${state === 'error' ? 'text-accent' : 'text-muted'}`}
        >
          <Icon state={state} />
        </button>
      </Tooltip>
    </span>
  )
}

// The ranking tables' export: pinned in the card's top-right corner (the card must be `relative`), so it adds no height
// to a card whose loading placeholder was measured. The header row's figure column under it is empty on desktop.
export function RankingCornerExport({ name, view }: { name: string; view?: string }) {
  return (
    <div className="absolute right-4 top-4 z-10 hidden md:block">
      <ExportButton name={name} drawTitle={name} view={view} />
    </div>
  )
}
