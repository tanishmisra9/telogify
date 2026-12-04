import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ChartTabs } from '@/components/ChartTabs'
import { Tooltip } from '@/components/Tooltip'
import { exportFilename, footerLines } from '@/lib/exportName'
import { loadExportPrefs, saveExportPrefs, type ExportPrefs } from '@/lib/exportPrefs'
import { ExportSource } from '@/lib/exportSource'
import { placeBubble } from '@/lib/placeBubble'


// A tab switch or legend click starts a ~0.6s draw-in / morph; an export taken during it would freeze a half-drawn line.
const SETTLE_MS = 700

type State = 'idle' | 'busy' | 'done' | 'error'

const LABEL: Record<State, string> = {
  idle: 'Download image',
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

const LABEL_CLS = 'shrink-0 whitespace-nowrap font-display text-sm font-medium tracking-tight text-muted sm:w-[4.25rem] sm:text-base'

// The download menu: Format (PNG | JPEG) and Aspect (Card | 16:9) as two labelled switchers, then Download. Portaled on
// <body> like Tooltip (a card's overflow can't clip it), placed by placeBubble under the icon's right edge. Esc or a press
// outside closes it and hands focus back to the icon. The choices are remembered (lib/exportPrefs).
function ExportMenu({ anchor, name, onClose, onDownload }: {
  anchor: RefObject<HTMLButtonElement | null>
  name: string
  onClose: () => void
  onDownload: (prefs: ExportPrefs) => void
}) {
  const [prefs, setPrefs] = useState(loadExportPrefs)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const downloadRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const a = anchor.current?.getBoundingClientRect()
    const b = ref.current?.getBoundingClientRect()
    if (!a || !b) return
    const sx = window.scrollX
    const sy = window.scrollY
    const box = { left: a.left + sx, top: a.top + sy, right: a.right + sx, bottom: a.bottom + sy }
    const view = { w: document.documentElement.clientWidth, h: window.innerHeight, scrollX: sx, scrollY: sy }
    setPos(placeBubble(box, { w: b.width, h: b.height }, view, 'end'))
    downloadRef.current?.focus()
  }, [anchor])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !anchor.current?.contains(t)) onClose()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('resize', onClose)
    }
  }, [anchor, onClose])

  const update = (next: Partial<ExportPrefs>) => {
    const merged = { ...prefs, ...next }
    setPrefs(merged)
    saveExportPrefs(merged)
  }

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-labelledby={titleId}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      className="glass absolute z-50 flex flex-col gap-3 rounded-panel px-5 pb-5 pt-4"
    >
      <p id={titleId} className="sr-only">Download {name}</p>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-7">
        <span className={LABEL_CLS}>Format</span>
        <ChartTabs
          ariaLabel="Format: PNG or JPEG"
          passthrough
          active={prefs.format}
          onChange={(format) => update({ format })}
          tabs={[{ value: 'png', label: 'PNG', hint: 'Sharpest image, larger file' }, { value: 'jpeg', label: 'JPEG', hint: 'Smaller file, easier to share' }]}
        />
      </div>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-7">
        <span className={LABEL_CLS}>Aspect</span>
        <ChartTabs
          ariaLabel="Aspect: card shape or 16:9 frame"
          passthrough
          active={prefs.aspect}
          onChange={(aspect) => update({ aspect })}
          tabs={[{ value: 'card', label: 'Card', hint: 'Keep the card’s own shape' }, { value: '16x9', label: '16:9', hint: 'Fit the card into a widescreen frame' }]}
        />
      </div>
      <Tooltip passthrough className="relative flex flex-col" label="Saves the image to your device with these settings">
        <button
          ref={downloadRef}
          type="button"
          onClick={() => onDownload(prefs)}
          className="mt-1 inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-ink px-5 font-display text-base font-medium tracking-tight transition-colors hover:border-accent hover:text-accent-text active:bg-accent/10"
        >
          Download
        </button>
      </Tooltip>
    </div>,
    document.body,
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

  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = useRef(() => {
    setMenuOpen(false)
    ref.current?.focus()
  }).current

  const run = async ({ format, aspect }: ExportPrefs) => {
    setMenuOpen(false)
    const card = ref.current?.closest<HTMLElement>('[data-export-card]')
    if (!card || state === 'busy') return
    clearTimeout(reset.current)
    setState('busy')
    try {
      const wait = SETTLE_MS - (Date.now() - lastTouch.current)
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      const { exportCard } = await import('@/lib/exportImage')
      await exportCard(card, {
        filename: exportFilename([source, name, view], {
          ext: format === 'jpeg' ? 'jpg' : 'png',
          suffix: aspect === '16x9' ? '16x9' : undefined,
        }),
        title: drawTitle,
        lines: footerLines(source, drawTitle ?? name, view, note),
        format,
        aspect,
      })
      ref.current?.focus()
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
          onClick={() => setMenuOpen((o) => !o)}
          disabled={state === 'busy'}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          aria-label={state === 'idle' ? `Download ${name} as an image` : LABEL[state]}
          // Same 40px circular target as the insight copy button (-m-3 + p-3 keeps the glyph where it sits).
          className={`-m-3 flex cursor-pointer items-center justify-center rounded-full p-3 transition-colors hover:bg-accent/10 hover:text-accent-text active:bg-accent/20 disabled:cursor-wait ${state === 'error' ? 'text-accent-text' : 'text-muted'}`}
        >
          <Icon state={state} />
        </button>
      </Tooltip>
      {menuOpen && <ExportMenu anchor={ref} name={name} onClose={closeMenu} onDownload={run} />}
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
