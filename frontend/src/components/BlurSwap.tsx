import { AnimatePresence, m, useReducedMotion } from 'framer-motion'
import type { ReactNode } from 'react'

// Blurs one set of contents into the next (keyed on `k`) inside a container that stays put. `sizers` are every set it
// can show, laid invisibly in the same grid cell, so the box is always as tall as the tallest at the current width and
// nothing below it moves on a swap. Reduced motion keeps a plain fade.
export function BlurSwap({ k, sizers, children }: { k: string; sizers: ReactNode[]; children: ReactNode }) {
  const reduce = useReducedMotion()
  const shown = reduce ? { opacity: 1 } : { opacity: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }
  const hidden = reduce ? { opacity: 0 } : { opacity: 0, filter: 'blur(10px)' }
  return (
    <div className="grid grid-cols-1">
      {sizers.map((s, i) => (
        <div key={i} aria-hidden className="invisible col-start-1 row-start-1">
          {s}
        </div>
      ))}
      <div className="col-start-1 row-start-1">
        <AnimatePresence mode="wait" initial={false}>
          <m.div key={k} initial={hidden} animate={shown} exit={hidden} transition={{ duration: 0.4 }}>
            {children}
          </m.div>
        </AnimatePresence>
      </div>
    </div>
  )
}
