import { describe, expect, it } from 'vitest'
import { formatLap } from './qualiSegments'

describe('formatLap', () => {
  it('formats minutes and milliseconds', () => {
    expect(formatLap(87.452)).toBe('1:27.452')
    expect(formatLap(61.5)).toBe('1:01.500')
  })
  it('rolls a rounding carry into the minute instead of printing 60.000', () => {
    expect(formatLap(59.9996)).toBe('1:00.000')
  })
})
