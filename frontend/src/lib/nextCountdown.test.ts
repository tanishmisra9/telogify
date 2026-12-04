import { expect, test } from 'vitest'
import { nextCountdownSession } from './nextCountdown'

const weekend = (loaded: string[]) =>
  ['FP1', 'FP2', 'FP3', 'Q', 'R'].map((session_type, i) => ({
    session_type,
    status: loaded.includes(session_type) ? 'loaded' : null,
    date_utc: `2026-12-0${i + 1}T10:00:00Z`,
  }))
const now = Date.parse('2026-11-30T00:00:00Z')

test('counts down to FP1 before the weekend', () => {
  expect(nextCountdownSession(weekend([]), false, now)).toBe('FP1')
})
test('skips FP2 and FP3, which no section waits for', () => {
  expect(nextCountdownSession(weekend(['FP1']), true, Date.parse('2026-12-01T12:00:00Z'))).toBe('Q')
})
test('nothing left once every session has started', () => {
  expect(nextCountdownSession(weekend(['FP1', 'Q', 'R']), true, now)).toBeUndefined()
})
