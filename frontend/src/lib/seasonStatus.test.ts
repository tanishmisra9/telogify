import { describe, expect, it } from 'vitest'
import { defaultOpenYear, pendingLabel, pendingLine, seasonFigures, seasonStatusLine, seasonYears, shortRaceDate } from '@/lib/seasonStatus'

describe('seasonStatusLine', () => {
  it('says final, and "all" only when every round is in', () => {
    expect(seasonStatusLine({ rounds_done: 23, rounds_total: 23, complete: true })).toBe(
      'Final: all 23 rounds. How the teams compare on pace, race starts and acceleration.',
    )
    expect(seasonStatusLine({ rounds_done: 22, rounds_total: 23, complete: true })).toBe(
      'Final: 22 rounds. How the teams compare on pace, race starts and acceleration.',
    )
  })
  it('counts progress, and explains missing arrows early on', () => {
    expect(seasonStatusLine({ rounds_done: 3, rounds_total: 24, complete: false })).toBe(
      'After 3 of 24 rounds. How the teams compare on pace, race starts and acceleration. Form arrows appear after 4 rounds.',
    )
    expect(seasonStatusLine({ rounds_done: 12, rounds_total: 24, complete: false })).toBe(
      'After 12 of 24 rounds. How the teams compare on pace, race starts and acceleration.',
    )
    expect(seasonStatusLine({ rounds_done: 1, rounds_total: null, complete: false })).toBe(
      'After 1 round. How the teams compare on pace, race starts and acceleration. Form arrows appear after 4 rounds.',
    )
  })
  it('falls back to the old line with no data', () => {
    expect(seasonStatusLine(null)).toMatch(/across the season/)
    expect(seasonStatusLine({ rounds_done: 0, rounds_total: 24, complete: false })).toMatch(/across the season/)
  })
})

describe('seasonYears', () => {
  it('dedupes and sorts newest first', () => {
    expect(seasonYears([{ year: 2026 }, { year: 2027 }, { year: 2026 }])).toEqual([2027, 2026])
  })
})

describe('seasonFigures', () => {
  const w = { total_laps: 40854, total_km: 206270.3, corner_passes: 469098, sessions: 110, car_launches: 473, insights: 122 }
  it('matches the digest wording', () => {
    expect(seasonFigures(w).map((f) => `${f.value} ${f.label}`)).toEqual([
      '40,854 clean laps',
      '206,270 km of running',
      '469,098 corner passes analysed',
      '110 sessions',
      '473 car launches timed',
      '122 insights written',
    ])
  })
  it('leaves km out when unknown or 0', () => {
    expect(seasonFigures({ ...w, total_km: null })).toHaveLength(5)
    expect(seasonFigures({ ...w, total_km: 0 })).toHaveLength(5)
  })
})

describe('defaultOpenYear', () => {
  it('skips a newer year with nothing run yet', () => {
    expect(defaultOpenYear([{ year: 2026, ingested: true }, { year: 2027, ingested: false }])).toBe(2026)
    expect(defaultOpenYear([{ year: 2026, ingested: true }, { year: 2027, ingested: true }])).toBe(2027)
    expect(defaultOpenYear([{ year: 2027, ingested: false }])).toBe(2027)
    expect(defaultOpenYear([])).toBeUndefined()
  })
})

describe('shortRaceDate', () => {
  it('formats in UTC', () => {
    expect(shortRaceDate('2026-12-06T13:00:00Z')).toBe('6 Dec')
    expect(shortRaceDate('2026-12-06T23:30:00Z')).toBe('6 Dec')
  })
})

describe('pendingLabel', () => {
  const now = new Date('2026-12-02T12:00:00Z')
  it('is upcoming only before the race', () => {
    expect(pendingLabel('2026-12-06T13:00:00Z', now)).toBe('Upcoming')
    expect(pendingLabel('2026-11-22T04:00:00Z', now)).toBe('Not analysed yet')
    expect(pendingLabel(null, now)).toBe('Upcoming')
  })
})

describe('pendingLine', () => {
  it('puts the date first, and shows only the label without one', () => {
    const now = new Date('2026-12-02T00:00:00Z')
    expect(pendingLine('2026-12-06T13:00:00Z', now)).toBe('6 Dec, upcoming')
    expect(pendingLine(null, now)).toBe('Upcoming')
  })
})
