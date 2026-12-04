import { describe, expect, it } from 'vitest'
import { clipCeiling, roundTicks } from '@/lib/barAxis'

// Real 2026 sector gaps from the deployed API.
const R21_S2 = [0, 0.175, 0.237, 0.378, 0.424, 0.527, 0.57, 0.594, 0.598, 0.632, 0.64, 0.641, 0.672, 0.771, 0.872, 0.91, 1.018, 1.045, 1.079, 1.227, 1.378, 1.671, 21.817, 25.905, 27.885]

describe('clipCeiling', () => {
  it('clips the Las Vegas reserves and keeps every regular driver', () => {
    const c = clipCeiling(R21_S2)!
    expect(R21_S2.filter((v) => v > c)).toEqual([21.817, 25.905, 27.885])
    expect(c).toBeCloseTo(1.671 * 1.15)
  })

  it('leaves a merely slow car alone, even past the fence', () => {
    // R1 S2 shape: max 1.49 over a 1.28 fence. R3 S2 shape: 3.14 over 2.36.
    expect(clipCeiling([0, 0.1, 0.2, 0.32, 0.4, 0.5, 0.56, 0.6, 1.49])).toBeNull()
    expect(clipCeiling([0, 0.2, 0.5, 0.7, 0.9, 1.0, 1.2, 1.4, 3.14])).toBeNull()
  })

  it('does nothing for tiny fields, ties and clean fields', () => {
    expect(clipCeiling([0, 0.1, 30])).toBeNull()
    expect(clipCeiling([0, 0, 0, 0, 0, 5])).toBeNull()
    expect(clipCeiling([0, 0.1, 0.2, 0.3, 0.4])).toBeNull()
    expect(clipCeiling([])).toBeNull()
  })
})

describe('roundTicks', () => {
  it('lands on round values inside the range', () => {
    expect(roundTicks(0, 1.293)).toEqual([0, 0.5, 1])
    expect(roundTicks(316, 345)).toEqual([320, 330, 340])
    expect(roundTicks(-0.31, 0.12)).toEqual([-0.2, 0])
    expect(roundTicks(0, 100, 2)).toEqual([0, 50, 100])
    expect(roundTicks(5, 5)).toEqual([5])
  })
})
