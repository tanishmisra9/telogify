import { describe, it, expect } from 'vitest'
import { isValidElement, type ReactElement } from 'react'
import { emphasize, bindMetricSpaces } from './emphasize'

// The accented segments are the odd-index spans carrying `text-accent-text`; pull their text.
function accents(text: string): string[] {
  return emphasize(text)
    .filter(
      (n): n is ReactElement<{ className?: string; children: string }> =>
        isValidElement(n) && String((n.props as { className?: string }).className).includes('text-accent-text'),
    )
    .map((n) => n.props.children)
}

describe('emphasize', () => {
  it('keeps a number and its spelled/symbol unit as one accent unit', () => {
    expect(accents('gained 3.994 seconds')).toEqual(['3.994 seconds'])
    expect(accents('hit 329 km/h at the line')).toEqual(['329 km/h'])
    expect(accents('used 95% of the lap')).toEqual(['95%'])
    expect(accents('530 metres before the braking zone')).toEqual(['530 metres'])
    expect(accents('240 meters of clipping')).toEqual(['240 meters'])
  })
  it('keeps ordinals whole', () => {
    expect(accents('finished 11th, up from 22nd')).toEqual(['11th', '22nd'])
  })
  it('keeps an acceleration and its m/s² unit whole (deployment verdicts)', () => {
    expect(accents('deployment (+4.6 m/s² through 250-290 km/h)')).toEqual(['4.6 m/s²', '250', '290 km/h'])
    expect(accents('run dry up top (-0.1 m/s² past 290 km/h)')).toEqual(['0.1 m/s²', '290 km/h'])
  })
  it('does not mistake a word ending in a label word for a label', () => {
    expect(accents('reached around 330 km/h')).toEqual(['330 km/h'])
    expect(accents('around 0.3 seconds a lap')).toEqual(['0.3 seconds'])
    expect(accents('in return 4 places')).toEqual(['4'])
  })
  it('keeps a label number in ink when it ends the sentence', () => {
    expect(accents('through Turns 8 and 9.')).toEqual([])
    expect(accents('in Sectors 1 and 2. Then 0.4 seconds.')).toEqual(['0.4 seconds'])
    expect(accents('Sector 2 and 1.5 seconds')).toEqual(['1.5 seconds'])
  })
  it('emphasizes nothing when there are no figures', () => {
    expect(accents('a clean lap')).toEqual([])
  })
  it('emphasizes bare numbers and decimals', () => {
    expect(accents('gained 0.22 seconds a lap')).toEqual(['0.22 seconds'])
    expect(accents('a gap of +2 positions')).toEqual(['2'])
  })
  it('does not swallow the first letter of the next word after a bare number', () => {
    expect(accents('on lap 7, served notice that it could win')).toEqual(['7'])
  })
  it('does not read digits embedded in name tokens as data', () => {
    expect(accents('Haas F1 Team lost 0.3 seconds')).toEqual(['0.3 seconds'])
    expect(accents('the W17 chassis')).toEqual([])
  })
  it('leaves label numbers and sentence punctuation in ink', () => {
    expect(accents('quickest in Sector 2 and through Turn 8, by 0.1 seconds.')).toEqual(['0.1 seconds'])
    expect(accents('finished 3rd, 1.5 seconds back, ahead of 2 cars.')).toEqual(['3rd', '1.5 seconds', '2'])
    expect(accents('Round 12 and sectors 1')).toEqual([])
    expect(accents('a 1,234 m run')).toEqual(['1,234 m'])
    expect(accents('through Turns 8 and 9, Sectors 1, 2 and 3, Turns 4-6 and Rounds 3 to 5')).toEqual([])
    expect(accents('in Sector 2 and 0.3 seconds clear')).toEqual(['0.3 seconds'])
    expect(accents('In Sector 2, 14 laps')).toEqual(['14'])
  })
  it('still accents the second number of a hyphenated range', () => {
    expect(accents('through 250-290 km/h')).toEqual(['250', '290 km/h'])
  })
})

describe('bindMetricSpaces', () => {
  it('keeps a number glued to its unit', () => {
    expect(bindMetricSpaces('0.058 s per lap')).toBe('0.058\u00a0s per lap')
    expect(bindMetricSpaces('~1150 m before braking')).toBe('~1150\u00a0m before braking')
    expect(bindMetricSpaces('329 km/h on the straight')).toBe('329\u00a0km/h on the straight')
  })
})
