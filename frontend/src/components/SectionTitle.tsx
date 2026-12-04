import { useId, useState } from 'react'
import { Tooltip } from '@/components/Tooltip'
import { BlurFade } from '@/components/BlurFade'

// One section heading used across every page so headers share the same size, weight, rule, and
// left edge. Pages wrap their content in a single `max-w-[1312px] px-6` container (see WeekendPage
// / SeasonPage) so these titles line up from page to page. Wrapped in BlurFade (same reveal as the
// hero above it) so a page's headings blur in top-down instead of the hero animating while every
// heading below it is already fully sharp; `delay` staggers that top-down order down the page.
//
// Size must stay BELOW every page's h1, or a section reads as outranking the page it sits in.
// This was `sm:text-[5rem]` (80px), which outsized SeasonPage's 72px h1 on desktop -- "Ranking"
// rendered larger than "Season at a glance". Now 0.9x that h1 (64.8px), which also clears
// WeekendPage's larger 86.4px h1. If any page's h1 shrinks, re-check this against it.
export function SectionTitle({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  return (
    <BlurFade delay={delay} className="mb-8 border-b-2 border-ink pb-3">
      <h2 className="font-display text-[2.5rem] leading-[0.95] tracking-tight sm:text-[4.05rem]">{children}</h2>
    </BlurFade>
  )
}

// SectionTitle whose whole heading row is a toggle for the content under it. The body is hidden with
// `hidden` (display:none), not unmounted, so charts keep their selection state across a collapse.
// Same footprint as SectionTitle (button is inline in the h2), so loading placeholders still match.
// Open by default unless `defaultOpen` says otherwise; state is per-visit, not persisted.
export function CollapsibleSection({
  title,
  delay = 0,
  defaultOpen = true,
  children,
}: {
  title: React.ReactNode
  delay?: number
  // May change after mount (known only once data arrives); the reader's own toggle always wins.
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? defaultOpen
  const id = useId()
  return (
    <>
      <BlurFade delay={delay} className={`${open ? 'mb-8' : ''} border-b-2 border-ink pb-3`}>
        <h2 className="font-display text-[2.5rem] leading-[0.95] tracking-tight sm:text-[4.05rem]">
          <Tooltip label={open ? 'Hide this section' : 'Show this section'} className="relative flex w-full" align="start">
            <button
              type="button"
              onClick={() => setChosen(!open)}
              aria-expanded={open}
              aria-controls={id}
              // The heading's line box is 38px on a phone; the ::before extends the hit area to 44px without
              // moving anything (the placeholders are sized against this footprint).
              className="group relative flex w-full cursor-pointer items-center justify-between gap-4 text-left before:absolute before:inset-x-0 before:-inset-y-[3px] before:content-['']"
            >
              <span>{title}</span>
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className={`h-7 w-7 shrink-0 text-accent-text transition-transform duration-200 ease-out motion-reduce:transition-none sm:h-10 sm:w-10 ${open ? 'rotate-90' : ''}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.25"
                strokeLinecap="square"
                strokeLinejoin="miter"
              >
                <path d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </Tooltip>
        </h2>
      </BlurFade>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </>
  )
}

// Expand or collapse every CollapsibleSection on the page by clicking each toggle whose state differs (the same
// technique as SectionNav.jump, so the sections keep owning their own state and charts keep their selection:
// bodies are `hidden`, never unmounted). Scoped to `main h2 button[aria-controls]`: only CollapsibleSection renders
// that, so per-insight and per-chart disclosures are left alone.
export function setAllSections(open: boolean) {
  document.querySelectorAll<HTMLButtonElement>('main h2 button[aria-controls]').forEach((b) => {
    if ((b.getAttribute('aria-expanded') === 'true') !== open) b.click()
  })
}
