import { describe, expect, it } from 'vitest'
import { BAND_GAP, ROW_H, STRIP_H, TOUCH_ROW_H, columnWidths, maxLappedColumns, rowHeight, layoutBands, scaleLinear, packLanes, spreadMax, spreadTicks, groupScale, figWidth, laneGap, laneHeight } from './ladder'

describe('layoutBands', () => {
  it('stacks bands with a header strip each and a gap between, no trailing gap', () => {
    const { bands, height } = layoutBands([2, 3], 10)
    expect(bands[0]).toEqual({ top: 10, rowsTop: 10 + STRIP_H, height: STRIP_H + 2 * ROW_H })
    expect(bands[1].top).toBe(10 + STRIP_H + 2 * ROW_H + BAND_GAP)
    expect(height).toBe(bands[1].top + bands[1].height)
  })
  it('lets a band take its own header height, and stacks the next band from it', () => {
    const { bands, height } = layoutBands([1, 1], 0, [14, STRIP_H])
    expect(bands[0]).toEqual({ top: 0, rowsTop: 14, height: 14 + ROW_H })
    expect(bands[1].top).toBe(14 + ROW_H + BAND_GAP)
    expect(bands[1].rowsTop).toBe(bands[1].top + STRIP_H)
    expect(height).toBe(bands[1].top + STRIP_H + ROW_H)
  })
  it('handles no bands and an empty band', () => {
    expect(layoutBands([], 5)).toEqual({ bands: [], height: 5 })
    expect(layoutBands([0]).bands[0].height).toBe(STRIP_H)
  })
})

describe('scaleLinear', () => {
  it('maps the domain ends to the range ends', () => {
    const f = scaleLinear(80, 90, 0, 100)
    expect([f(80), f(85), f(90)]).toEqual([0, 50, 100])
  })
  it('does not divide by zero on a flat domain', () => {
    expect(scaleLinear(5, 5, 0, 100)(5)).toBe(50)
  })
})

describe('columnWidths', () => {
  it('fits columns of different kinds side by side and the widths add up to the available width', () => {
    const w = columnWidths(1280, ['lead', 'lapped', 'lapped', 'lapped', 'lapped', 'out'])!
    expect(w).not.toBeNull()
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1280 - 32)
    expect(w[0]).toBeGreaterThan(w[1]) // the lead column (real gaps, long figure) is the widest
    expect(w[5]).toBeLessThan(w[1]) // the out column is the narrowest
  })
  it('is null when the minimums do not fit (the caller stacks), exact at the boundary', () => {
    const kinds = ['lead', 'lapped', 'out'] as const
    const need = 300 + 150 + 96 + 32
    expect(columnWidths(need, [...kinds])).not.toBeNull()
    expect(columnWidths(need - 1, [...kinds])).toBeNull()
  })
  it('needs more room for more laps down: a +5 race stacks where a +2 race fits', () => {
    expect(columnWidths(900, ['lead', 'lapped', 'lapped', 'out'])).not.toBeNull()
    expect(columnWidths(900, ['lead', 'lapped', 'lapped', 'lapped', 'lapped', 'lapped', 'out'])).toBeNull()
  })
  it('has nothing to fit with no columns', () => {
    expect(columnWidths(1200, [])).toBeNull()
  })
})

describe('maxLappedColumns', () => {
  it('counts the laps-down columns that fit beside the lead lap and the out column', () => {
    expect(maxLappedColumns(1280, true)).toBe(5) // (1248 - 300 - 96) / 150 = 5.68
    expect(maxLappedColumns(1280, false)).toBe(6)
    expect(maxLappedColumns(500, true)).toBe(0) // too narrow for even one: stack
  })
  it('agrees with columnWidths: capacity lapped columns fit, one more does not', () => {
    for (const w of [900, 1100, 1280, 1500]) {
      const n = maxLappedColumns(w, true)
      expect(columnWidths(w, ['lead', ...Array(n).fill('lapped'), 'out'])).not.toBeNull()
      expect(columnWidths(w, ['lead', ...Array(n + 1).fill('lapped'), 'out'])).toBeNull()
    }
  })
})

describe('touch row height', () => {
  it('is taller for a finger than for a cursor, and layoutBands honours it', () => {
    expect(rowHeight(true)).toBe(ROW_H)
    expect(rowHeight(false)).toBe(TOUCH_ROW_H)
    expect(TOUCH_ROW_H).toBeGreaterThan(ROW_H)
    const { bands, height } = layoutBands([3], 10, undefined, TOUCH_ROW_H)
    expect(bands[0].height).toBe(STRIP_H + 3 * TOUCH_ROW_H)
    expect(height).toBe(10 + STRIP_H + 3 * TOUCH_ROW_H)
  })
})

describe('packLanes', () => {
  const overlaps = (items: { x: number; w: number }[], lanes: number[], gap: number) =>
    items.some((a, i) => items.some((b, j) => i < j && lanes[i] === lanes[j] && a.x < b.x + b.w + gap && b.x < a.x + a.w + gap))
  it('shares a lane at exactly the gap and not 0.1px inside it', () => {
    expect(packLanes([{ x: 0, w: 50 }, { x: 54, w: 50 }], 4)).toEqual([0, 0])
    expect(packLanes([{ x: 0, w: 50 }, { x: 53.9, w: 50 }], 4)).toEqual([0, 1])
  })
  it('gives identical positions their own lanes, and reuses the highest free lane', () => {
    expect(packLanes([{ x: 5, w: 50 }, { x: 5, w: 50 }, { x: 5, w: 50 }], 4)).toEqual([0, 1, 2])
    expect(packLanes([{ x: 0, w: 50 }, { x: 10, w: 50 }, { x: 60, w: 50 }], 4)).toEqual([0, 1, 0])
  })
  it('answers in input order whatever order the items arrive in', () => {
    expect(packLanes([{ x: 60, w: 50 }, { x: 10, w: 50 }, { x: 0, w: 50 }], 4)).toEqual([0, 1, 0])
  })
  it('never overlaps within a lane on a crowded field with mixed widths', () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ x: (i * 37) % 260, w: i % 3 ? 62 : 106 }))
    for (const gap of [4, 10]) expect(overlaps(items, packLanes(items, gap), gap)).toBe(false)
  })
  it('handles nothing', () => expect(packLanes([], 4)).toEqual([]))
})

describe('spreadMax', () => {
  it('keeps the slowest at exactly twice the second, clips just past it', () => {
    expect(spreadMax([10, 11, 12])).toBe(12)
    expect(spreadMax([10, 11, 12.01])).toBeCloseTo(11.15)
  })
  it('does not depend on order', () => expect(spreadMax([30, 10, 11])).toBeCloseTo(11.15))
  it('never clips when everyone else is tied with the fastest', () => expect(spreadMax([10, 10, 20])).toBe(20))
  it('leaves short and flat fields alone', () => {
    expect(spreadMax([7])).toBe(7)
    expect(spreadMax([7, 70])).toBe(70)
    expect(spreadMax([7, 7, 7])).toBe(7)
  })
})

describe('spreadTicks', () => {
  it('stays inside the domain, on round values, without float noise', () => {
    expect(spreadTicks(0, 0.62, 4)).toEqual([0, 0.2, 0.4, 0.6])
    expect(spreadTicks(95.2, 111, 3)).toEqual([100, 110])
  })
  it('never exceeds the interval budget', () => {
    for (const hi of [0.3, 1.4, 5.04, 92]) for (const n of [1, 3, 6]) expect(spreadTicks(0, hi, n).length).toBeLessThanOrEqual(n + 1)
  })
  it('handles a flat domain', () => expect(spreadTicks(0, 0, 3)).toEqual([0]))
})

describe('lane sizes', () => {
  it('are bigger for a finger', () => {
    expect(laneHeight(false)).toBeGreaterThan(laneHeight(true))
    expect(laneGap(false)).toBeGreaterThan(laneGap(true))
  })
})

describe('groupScale', () => {
  it('puts the fastest at x0 and the slowest where its item still ends at x1', () => {
    const g = groupScale([0, 0.5, 1], 10, 300, 60)
    expect([g.xOf(0), g.xOf(1), g.clipped(1)]).toEqual([10, 240, false])
  })
  it('pins a lone outlier at the end and flags it, and spreads the rest', () => {
    const g = groupScale([0, 1, 10], 0, 160, 60)
    expect([g.xOf(10), g.clipped(10), g.clipped(1)]).toEqual([100, true, false])
    expect(g.xOf(1)).toBeCloseTo(100 / 1.15)
  })
  it('puts a single value at the left, not the middle', () => {
    expect(groupScale([5], 10, 300, 60).xOf(5)).toBe(10)
  })
})

describe('a scale always has something to read', () => {
  const beyondHalf = (lo: number, hi: number, n: number) => spreadTicks(lo, hi, n).some((t) => t > lo + (hi - lo) / 2 && t <= hi + 1e-9)
  it('gives a narrow group a tick away from its start, on the roundest value near the far end', () => {
    expect(spreadTicks(101, 119, 1)).toEqual([118])
    expect(spreadTicks(0, 1.4, 1)).toEqual([0, 1.4])
    expect(spreadTicks(99, 119, 1)).toEqual([115]) // [100] alone sits on the first car
    expect(spreadTicks(0, 2.6, 1)).toEqual([0, 2.5]) // [0, 1.5] put "+1.5s" on top of "Fastest" at 320px
  })
  it('holds for every narrow span, down to milliseconds', () => {
    for (const lo of [0, 95.217, 201.9]) for (let span = 0.003; span < 130; span *= 1.17) {
      for (const n of [0, 1, 2, 5]) expect(beyondHalf(lo, lo + span, n), `lo=${lo} span=${span} n=${n}`).toBe(true)
    }
  })
})

describe('groupScale reaching a marked value', () => {
  it('never clips the value it must show (the cutoff), even when that is the lone slow one', () => {
    const g = groupScale([80, 80.4, 80.8, 86], 0, 300, 60, 86)
    expect([g.hi, g.clipped(86), g.xOf(86)]).toEqual([86, false, 240])
  })
  it('still clips a slower outlier beyond it', () => {
    const g = groupScale([0, 0.4, 0.8, 9], 0, 300, 60, 0.4)
    expect(g.clipped(9)).toBe(true)
  })
})

describe('figWidth', () => {
  it('grows with the figure', () => {
    expect(figWidth('+12.345')).toBeGreaterThan(figWidth('+0.123'))
    expect(figWidth('+0.123')).toBeGreaterThanOrEqual(48)
    expect(figWidth('+11')).toBeLessThan(figWidth('+0.123'))
  })
})
