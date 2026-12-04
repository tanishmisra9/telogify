import { describe, expect, it } from 'vitest'
import { latestWeekendPath } from './api'

describe('latestWeekendPath', () => {
  it('links the newest analysed weekend', () => {
    expect(latestWeekendPath({ year: 2026, round: 22 })).toBe('/weekends/2026/22')
  })

  it('falls back to the index while loading or when nothing is analysed', () => {
    expect(latestWeekendPath(null)).toBe('/weekends')
    expect(latestWeekendPath(undefined)).toBe('/weekends')
  })
})
