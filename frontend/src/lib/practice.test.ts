import { describe, expect, it } from 'vitest'
import { formatLap, practiceFormSentence, practiceViewLabel } from '@/lib/practice'

describe('practice wording', () => {
  it('names the data shown', () => {
    expect(practiceViewLabel('FP2')).toBe('FP2')
    expect(practiceViewLabel(null)).toBe('All practice')
    expect(practiceViewLabel(undefined)).toBe('Practice')
  })

  it('says what the arrow compares', () => {
    expect(practiceFormSentence(2, 'FP2', 'FP1', 'FP2')).toBe('Gains 2 places compared with FP1')
    expect(practiceFormSentence(-1, null, 'FP2', 'FP3')).toBe('Loses 1 place once FP3 is added')
    expect(practiceFormSentence(0, null, 'FP2', 'FP3')).toBe('Same place once FP3 is added')
    expect(practiceFormSentence(null, null, 'FP2', 'FP3')).toBeNull()
    expect(practiceFormSentence(1, 'FP1', null, 'FP1')).toBeNull()
  })

  it('formats a lap, carrying rounding into the minute', () => {
    expect(formatLap(92.456)).toBe('1:32.456')
    expect(formatLap(65.004)).toBe('1:05.004')
    expect(formatLap(119.9999)).toBe('2:00.000')
  })
})
