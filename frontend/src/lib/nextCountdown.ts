type Session = { session_type: string; status?: string | null; date_utc?: string | null }

// The sessions a weekend-page section waits for. FP2 and FP3 have none (the practice section shows FP1 onwards),
// so picking one of them as "next" left the page with no countdown at all.
const WAITED_FOR = ['FP1', 'SQ', 'SPRINT', 'Q', 'R']

/** The session that gets the page's one countdown. `sessions` is in calendar order. */
export function nextCountdownSession(sessions: Session[], practiceHappened: boolean, now: number): string | undefined {
  return sessions.find(
    (s) =>
      WAITED_FOR.includes(s.session_type) &&
      !(s.session_type === 'FP1' && practiceHappened) &&
      s.status !== 'loaded' &&
      s.date_utc != null &&
      new Date(s.date_utc).getTime() > now,
  )?.session_type
}
