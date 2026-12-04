import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, m, useReducedMotion } from 'framer-motion'
import { placeBubble } from '@/lib/placeBubble'

const SHOW_DELAY_MS = 500
// After a visible tooltip hides, hovering another within this window shows it at once (moving along a row of
// controls); after a pause the delay returns. Same behaviour as the portfolio's tooltip.
const SKIP_DELAY_MS = 400
// Grace after the pointer leaves, long enough to cross the gap onto the bubble itself.
const HIDE_DELAY_MS = 120
// Shared by every Tooltip: when the last visible one hid.
let lastHiddenAt = -Infinity

// Accessible control hint: shows on hover AND keyboard focus, links to the trigger via
// aria-describedby. Paper-card styling flips with the theme. The bubble is rendered in a portal on
// <body>, positioned in document coordinates, so it sits on the page surface: it can overlap
// neighbouring content, is never clipped by a chart card, and is kept inside the viewport (flipping
// above when there is no room below). `align` is the preferred anchor: centered on the trigger, or its
// left (`start`) / right (`end`) edge, before the viewport clamp. `wrap` caps a long label at 18rem; any
// label is also capped to the viewport width so it breaks rather than overflowing a phone.
// It closes on scroll or resize: the portal is anchored to document coordinates, so a trigger in a
// sticky element (the Nav) would otherwise leave it behind.
export function Tooltip({
  label,
  children,
  align = 'center',
  wrap = false,
  className = 'relative inline-flex',
  passthrough = false,
  as: Wrapper = 'span',
}: {
  label: string
  children: ReactElement
  align?: 'center' | 'start' | 'end'
  // Cap a long label at 18rem (for hints longer than a short phrase) instead of one line up to the viewport width.
  wrap?: boolean
  // The wrapper's own classes (must keep `relative`): lets a caller make it fill a positioned
  // parent, e.g. a bar segment, instead of shrink-wrapping its child.
  className?: string
  // For stacked rows: the bubble lies over the next row, so it must not catch the pointer on its way there.
  passthrough?: boolean
  // 'g' when the trigger lives inside an svg (the bubble is portaled to <body>, so it stays HTML).
  as?: 'span' | 'g'
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const id = useId()
  const reduce = useReducedMotion()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const autoHideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wrapperRef = useRef<Element>(null)
  const bubbleRef = useRef<HTMLSpanElement>(null)

  const openRef = useRef(false)
  openRef.current = open

  // Hover waits so it doesn't flash on pass-through (unless warm, see SKIP_DELAY_MS); focus shows immediately.
  const show = (delay: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), delay)
  }
  const leave = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(hide, HIDE_DELAY_MS)
  }
  const hide = () => {
    clearTimeout(timer.current)
    clearTimeout(autoHideTimer.current)
    if (openRef.current) lastHiddenAt = performance.now()
    setOpen(false)
  }
  // Touch has no hover/blur to dismiss on, so a tap opens the tooltip immediately and it closes
  // itself after a beat instead of sticking open until the next unrelated tap.
  const tap = () => {
    clearTimeout(timer.current)
    setOpen(true)
    clearTimeout(autoHideTimer.current)
    autoHideTimer.current = setTimeout(() => setOpen(false), 1500)
  }

  // Measure the bubble and the trigger before paint, so it never flashes in the wrong place.
  useLayoutEffect(() => {
    // On close the last position is kept, so the exit fade plays where the bubble was.
    if (!open) return
    const wrapper = wrapperRef.current
    const bubble = bubbleRef.current
    if (!wrapper || !bubble) return
    const a = wrapper.getBoundingClientRect()
    const b = bubble.getBoundingClientRect()
    const sx = window.scrollX
    const sy = window.scrollY
    const anchor = { left: a.left + sx, top: a.top + sy, right: a.right + sx, bottom: a.bottom + sy }
    const view = { w: document.documentElement.clientWidth, h: window.innerHeight, scrollX: sx, scrollY: sy }
    setPos(placeBubble(anchor, { w: b.width, h: b.height }, view, align))
  }, [open, label, align])

  useEffect(() => {
    if (!open) return
    const sx = window.scrollX
    const sy = window.scrollY
    // Page scrolls of a couple of px don't count: ThemeToggle nudges the page by 1px on every theme
    // change (a Safari toolbar workaround), which must not dismiss its own "Switch to ... mode" bubble.
    const onScroll = (e: Event) => {
      if (e.target === document && Math.abs(window.scrollX - sx) <= 2 && Math.abs(window.scrollY - sy) <= 2) return
      hide()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide()
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true })
      window.removeEventListener('resize', hide)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const trigger = open
    ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': id })
    : children

  return (
    <Wrapper
      ref={wrapperRef as React.Ref<never>}
      className={className}
      onMouseEnter={() => show(performance.now() - lastHiddenAt < SKIP_DELAY_MS ? 0 : SHOW_DELAY_MS)}
      onMouseLeave={leave}
      onFocusCapture={() => show(0)}
      onBlurCapture={hide}
      // a section opened by "Expand all" or a jump link clicks its heading in code: no bubble for that
      onClick={(e) => e.nativeEvent.isTrusted && tap()}
    >
      {trigger}
      {createPortal(
        <AnimatePresence>
          {open && (
            <m.span
              ref={bubbleRef}
              role="tooltip"
              id={id}
              // The portal is a React child, so entering it counts as being on the trigger; a click on it must not
              // reach the trigger's ancestors.
              onClick={(e) => e.stopPropagation()}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
              className={`absolute z-50 w-max print:hidden [@media(hover:none)]:pointer-events-none ${passthrough ? 'pointer-events-none' : ''} ${wrap ? 'max-w-[min(18rem,calc(100vw-1rem))]' : 'max-w-[calc(100vw-1rem)]'} border-[1.5px] border-ink bg-surface px-2.5 py-1.5 text-[11px] font-medium tracking-wide text-ink shadow-[3px_3px_0_var(--color-shadow)]`}
            >
              {label}
            </m.span>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </Wrapper>
  )
}
