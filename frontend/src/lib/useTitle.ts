import { useEffect } from 'react'

export const SITE_TITLE = 'Telogify: F1 telemetry insights after every race weekend'

// One title per route, so tabs, history and screen readers can tell pages apart.
export function useTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} | Telogify` : SITE_TITLE
  }, [title])
}
