import { describe, expect, it } from 'vitest'
import {
  FRAME_H,
  FRAME_MARGIN,
  FRAME_SCALE,
  FRAME_W,
  MIN_REFLOW_W,
  captureScale,
  cardAspect,
  footHeight,
  frameLayout,
  reflowWidth,
} from './exportFrame'
import { DEFAULT_PREFS, loadExportPrefs, saveExportPrefs } from './exportPrefs'
import { exportFilename } from './exportName'

const FOOT = footHeight(2)

describe('reflowWidth', () => {
  it('narrows a wide strip to the width that fills the frame', () => {
    // Best sectors on the live site: 1232 x 352 (3.5:1)
    const w = reflowWidth(1232, 352, 0, FOOT)
    expect(w).toBe(Math.round(352 * cardAspect(0, FOOT)))
    expect(w / 352).toBeCloseTo(cardAspect(0, FOOT), 2)
    expect(w).toBeLessThan(1232)
  })

  it('never widens a tall card (a table gets no shorter)', () => {
    expect(reflowWidth(1232, 1289, 0, FOOT)).toBe(1232)
  })

  it('never goes below the narrowest desktop layout', () => {
    expect(reflowWidth(1232, 200, 0, FOOT)).toBe(MIN_REFLOW_W)
  })

  it('skips a change under 5 percent', () => {
    const fit = Math.round(700 * cardAspect(0, FOOT))
    expect(reflowWidth(fit + 10, 700, 0, FOOT)).toBe(fit + 10)
  })
})

describe('frameLayout', () => {
  const inside = (l: ReturnType<typeof frameLayout>, titleH: number) => {
    expect(l.blockTop).toBeGreaterThanOrEqual(FRAME_MARGIN - 1e-9)
    expect(l.blockTop + titleH + l.h + FOOT).toBeLessThanOrEqual(FRAME_H - FRAME_MARGIN + 1e-9)
    expect(l.x).toBeGreaterThanOrEqual(FRAME_MARGIN - 1e-9)
    expect(l.x + l.w).toBeLessThanOrEqual(FRAME_W - FRAME_MARGIN + 1e-9)
  }

  it('fits a wide card by its width and a tall card by its height, both inside the margins', () => {
    const wide = frameLayout(1232, 352, 0, FOOT)
    inside(wide, 0)
    expect(wide.w).toBeCloseTo(FRAME_W - 2 * FRAME_MARGIN)
    const tall = frameLayout(1232, 1289, 76, FOOT)
    inside(tall, 76)
    expect(tall.h).toBeCloseTo(FRAME_H - 2 * FRAME_MARGIN - 76 - FOOT)
    expect(tall.x).toBeGreaterThan(FRAME_MARGIN) // centred, padded at the sides
  })

  it('fills both directions for a card at the reflow width', () => {
    const cardH = 352
    const l = frameLayout(reflowWidth(1232, cardH, 0, FOOT), cardH, 0, FOOT)
    expect(l.w / (FRAME_W - 2 * FRAME_MARGIN)).toBeGreaterThan(0.99)
    expect((l.h + FOOT) / (FRAME_H - 2 * FRAME_MARGIN)).toBeGreaterThan(0.99)
  })
})

describe('captureScale', () => {
  it('is never below the drawn pixel density', () => {
    expect(captureScale(2.5)).toBe(2.5 * FRAME_SCALE)
    expect(captureScale(0.5)).toBe(2)
  })
})

describe('export prefs', () => {
  const store = (v: string | null) => ({ getItem: () => v })
  it('reads what was saved and falls back on anything else', () => {
    expect(loadExportPrefs(store('{"format":"jpeg","aspect":"16x9"}'))).toEqual({ format: 'jpeg', aspect: '16x9' })
    expect(loadExportPrefs(store('{"format":"gif","aspect":"4x3"}'))).toEqual(DEFAULT_PREFS)
    expect(loadExportPrefs(store('not json'))).toEqual(DEFAULT_PREFS)
    expect(loadExportPrefs(store(null))).toEqual(DEFAULT_PREFS)
  })

  it('round-trips and survives a storage that throws', () => {
    let saved = ''
    saveExportPrefs({ format: 'jpeg', aspect: 'card' }, { setItem: (_k, v) => (saved = v) })
    expect(loadExportPrefs(store(saved))).toEqual({ format: 'jpeg', aspect: 'card' })
    expect(() => saveExportPrefs(DEFAULT_PREFS, { setItem: () => { throw new Error('quota') } })).not.toThrow()
  })
})

describe('exportFilename extensions', () => {
  it('names the format and the 16:9 shape', () => {
    expect(exportFilename(['2026 Qatar Grand Prix', 'Best sectors'])).toBe('telogify-2026-qatar-grand-prix-best-sectors.png')
    expect(exportFilename(['2026 Qatar Grand Prix', 'Best sectors'], { ext: 'jpg', suffix: '16x9' })).toBe(
      'telogify-2026-qatar-grand-prix-best-sectors-16x9.jpg',
    )
  })
})
