import { useEffect, useRef, useState, type FocusEvent, type MouseEvent, type RefObject, type TouchEvent } from 'react'
import type { Box } from '@/lib/placeBubble'

export interface HoveredPoint {
  key: string
  round: number
  // The dot's box in DOCUMENT coordinates (viewport rect + page scroll), so a readout rendered in a
  // portal on <body> stays put as the page scrolls.
  box: Box
  // Opened by a keyboard focus: only then is it spoken by the live region (see FollowTip).
  kb?: boolean
}

// Hover/tap state for a "by round" line chart with a dot per real round (Race starts, Gap by round).
// `containerRef` is the horizontally scrolling box. Spread `pointHandlers(key, round)` on each dot's <g>.
// Hard-won details, kept here so every chart gets them:
// - `isScrolling` is true while the chart scrolls (200ms debounce): put `pointer-events-none` on the
//   dots then, or a wheel/trackpad scroll under a still cursor fires a real mouseenter and swaps the point.
// - Touch uses touchstart/touchend only, with a >10px threshold (a scroll-drag lifts wherever the finger
//   ends) and preventDefault on touchend to suppress the synthetic mouse events; tapping the open point closes it.
// - `isBlocked` (true during and just after a pinch-zoom) stops lifting two fingers over a dot from counting as a tap.
// - Keyboard: the container is ONE tab stop (Gap by round has ~250 dots; a tab stop each would trap a keyboard user).
//   From it, Enter focuses the first dot (the arrows stay native there: they pan a zoomed chart). On a dot,
//   Left/Right walk the dots in DOM order (along a line),
//   Up/Down move to the same round on the previous/next line, Escape returns to the container. A focused dot opens
//   its readout, and a scroll that brings it into view re-anchors the readout instead of closing it.
export function useChartPointHover(containerRef: RefObject<HTMLElement | null>, isBlocked?: () => boolean) {
  const [hovered, setHovered] = useState<HoveredPoint | null>(null)
  const [isScrolling, setIsScrolling] = useState(false)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  // The container as state, synced after every render: a chart can render it late (data arrives) or swap it (an empty
  // metric unmounts it, switching back mounts a new node). Reading the ref once left the new node with no tab stop, no
  // arrow keys and no scroll guard.
  const [el, setEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (containerRef.current !== el) setEl(containerRef.current)
  })

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const points = () => [...(el?.querySelectorAll('[data-point-key]') ?? [])]
    const focusedPoint = () => {
      const a = document.activeElement
      // Keyboard focus only: a click also focuses a dot (tabIndex -1), and that dot must not reopen after the mouse left.
      return el && a instanceof Element && el.contains(a) && a.hasAttribute('data-point-key') && a.matches(':focus-visible') ? a : null
    }
    const onScroll = () => {
      // The dot moves under a readout that is anchored to where it WAS, so scrolling the chart closes it, unless the
      // dot has keyboard focus (focusing it can be what scrolled the chart): then the readout follows it.
      const f = focusedPoint()
      if (f) showTip(f.getAttribute('data-point-key')!, Number(f.getAttribute('data-point-round')), f, true)
      else setHovered(null)
      setIsScrolling(true)
      clearTimeout(t)
      t = setTimeout(() => setIsScrolling(false), 200)
    }
    const onResize = () => setHovered(null)
    const onKeyDown = (e: KeyboardEvent) => {
      const all = points()
      if (all.length === 0) return
      const f = focusedPoint()
      let next: Element | undefined
      if (!f) {
        if (e.target === el && e.key === 'Enter') next = all[0]
      } else if (e.key === 'Escape') {
        el?.focus()
        setHovered(null)
        e.preventDefault()
        return
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        next = all[all.indexOf(f) + (e.key === 'ArrowRight' ? 1 : -1)]
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const same = all.filter((p) => p.getAttribute('data-point-round') === f.getAttribute('data-point-round'))
        next = same[same.indexOf(f) + (e.key === 'ArrowDown' ? 1 : -1)]
      }
      if (next instanceof HTMLElement || next instanceof SVGElement) {
        e.preventDefault()
        next.focus()
      }
    }
    if (el) {
      if (!el.hasAttribute('tabindex')) el.tabIndex = 0
      if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', 'Chart points')
      el.setAttribute('aria-description', 'Press Enter to read the points, then the arrow keys to move between them')
    }
    el?.addEventListener('scroll', onScroll, { passive: true })
    el?.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onResize)
    return () => {
      el?.removeEventListener('scroll', onScroll)
      el?.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
      clearTimeout(t)
    }
  }, [el])

  const showTip = (key: string, round: number, target: Element, kb = false) => {
    // A chart whose hit area is bigger than the thing it describes (a full-height catcher) marks the real extent
    // with `data-anchor`, so the readout lands by the data and not by the catcher's edge.
    const c = (target.querySelector('[data-anchor]') ?? target).getBoundingClientRect()
    const sx = window.scrollX
    const sy = window.scrollY
    setHovered({ key, round, kb, box: { left: c.left + sx, top: c.top + sy, right: c.right + sx, bottom: c.bottom + sy } })
  }

  const pointHandlers = (key: string, round: number) => ({
    tabIndex: -1,
    'data-point-key': key,
    'data-point-round': round,
    onFocus: (e: FocusEvent<Element>) => showTip(key, round, e.currentTarget, e.currentTarget.matches(':focus-visible')),
    onBlur: () => setHovered((h) => (h?.key === key && h.round === round ? null : h)),
    onMouseEnter: (e: MouseEvent<Element>) => showTip(key, round, e.currentTarget),
    onMouseLeave: () => setHovered(null),
    onTouchStart: (e: TouchEvent<Element>) => {
      const t = e.touches[0]
      touchStartRef.current = { x: t.clientX, y: t.clientY }
    },
    onTouchEnd: (e: TouchEvent<Element>) => {
      e.preventDefault()
      if (isBlocked?.()) return
      const start = touchStartRef.current
      const t = e.changedTouches[0]
      if (start && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) return
      if (hovered?.key === key && hovered.round === round) setHovered(null)
      else showTip(key, round, e.currentTarget)
    },
  })

  return { hovered, setHovered, isScrolling, pointHandlers }
}
