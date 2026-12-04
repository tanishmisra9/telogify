import { scrollBehavior } from '@/lib/motion'

export function jumpToSection(id: string) {
  const el = document.getElementById(id)
  // A chart inside a collapsed CollapsibleSection is display:none, so scrollIntoView would no-op:
  // open its section (click the toggle that controls it), then scroll once React has un-hidden it.
  // A jump to a collapsed section's own <section> opens it too, so a click never lands on a bare heading.
  const body = el?.closest<HTMLElement>('[hidden]')
  const toggle = body
    ? document.querySelector<HTMLElement>(`[aria-controls="${body.id}"]`)
    : el?.querySelector<HTMLElement>('h2 button[aria-expanded="false"]')
  if (toggle) {
    toggle.click()
    requestAnimationFrame(() => el?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }))
    return
  }
  el?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
}
