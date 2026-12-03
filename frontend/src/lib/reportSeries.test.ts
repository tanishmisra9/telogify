import { describe, expect, it } from 'vitest'
import { roundRuns, sparkMax } from '@/lib/reportSeries'

describe('roundRuns', () => {
  it('breaks the line at a missing round and never drops a point', () => {
    const p = [4, 1, 2].map((round) => ({ round }))
    expect(roundRuns(p, [1, 2, 3, 4]).map((run) => run.map((x) => x.round))).toEqual([[1, 2], [4]])
    expect(roundRuns([], [1, 2])).toEqual([])
  })
})

describe('sparkMax', () => {
  it('ignores a lone outlier and never returns zero', () => {
    expect(sparkMax([...Array.from({ length: 39 }, (_, i) => i / 100), 10])).toBe(0.37)
    expect(sparkMax([0, 0, 0, 2])).toBe(2)
    expect(sparkMax([])).toBe(1)
  })
})
