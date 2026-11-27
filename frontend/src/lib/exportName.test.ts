import { describe, expect, it } from 'vitest'
import { exportFilename, footerLines, slug } from '@/lib/exportName'

describe('slug', () => {
  it('drops accents and punctuation', () => {
    expect(slug('São Paulo Grand Prix')).toBe('sao-paulo-grand-prix')
    expect(slug('  Top speeds (KM/H)! ')).toBe('top-speeds-km-h')
  })
})

describe('exportFilename', () => {
  it('joins the parts under the site prefix', () => {
    expect(exportFilename(['2026 British Grand Prix', 'Pace spread', 'Constructors'])).toBe(
      'telogify-2026-british-grand-prix-pace-spread-constructors.png',
    )
  })
  it('skips a missing or blank view', () => {
    expect(exportFilename(['2026 season', 'Pace ranking', undefined])).toBe('telogify-2026-season-pace-ranking.png')
    expect(exportFilename(['2026 season', 'Pace ranking', '  '])).toBe('telogify-2026-season-pace-ranking.png')
  })
})

describe('footerLines', () => {
  it('puts source, name and view on one line and the note under it', () => {
    expect(footerLines('2026 British Grand Prix', 'Pace spread', 'Drivers', 'Sorted by median.')).toEqual([
      '2026 British Grand Prix · Pace spread · Drivers',
      'Sorted by median.',
    ])
  })
  it('leaves out an absent view and note', () => {
    expect(footerLines('2026 season', 'Pace ranking')).toEqual(['2026 season · Pace ranking'])
  })
})
