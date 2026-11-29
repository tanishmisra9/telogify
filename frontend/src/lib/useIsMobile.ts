import { useEffect, useState } from 'react'

// The exact complement of Tailwind's `md` (min-width 768px): below it counts as mobile. Not `max-width: 767px`, which
// leaves a zoomed 767.5px viewport matching neither (a `md:block` card hidden AND treated as desktop).
const QUERY = 'not all and (min-width: 768px)'

export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(QUERY).matches)

  useEffect(() => {
    const mql = window.matchMedia(QUERY)
    const onChange = () => setIsMobile(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])

  return isMobile
}
