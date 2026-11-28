// Wording for the practice cards.

/** The label for what a response actually shows: the card names its data, not the selected tab (old data stays on
 * screen while the next session loads). undefined = an API that predates the session filter. */
export function practiceViewLabel(session: string | null | undefined): string {
  if (session === undefined) return 'Practice'
  return session ?? 'All practice'
}

/** The form arrow's tooltip. `session` null = pooled, where the movement is what adding the latest session did. */
export function practiceFormSentence(
  places: number | null,
  session: string | null,
  from: string | null,
  to: string | null,
): string | null {
  if (places == null || !from) return null
  const when = session === null ? `once ${to} is added` : `compared with ${from}`
  if (places === 0) return `Same place ${when}`
  const n = Math.abs(places)
  return `${places > 0 ? 'Gains' : 'Loses'} ${n} place${n === 1 ? '' : 's'} ${when}`
}

export function formatLap(seconds: number): string {
  const ms = Math.round(seconds * 1000)
  return `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`
}
