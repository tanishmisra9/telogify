import { describe, expect, it } from 'vitest'
import { isRefetch } from '@/lib/api'

describe('isRefetch', () => {
  it('is true only when the query alone changed', () => {
    expect(isRefetch('/w/1/sectors', '/w/1/sectors?session=FP2')).toBe(true)
    expect(isRefetch('/w/1/sectors?session=FP2', '/w/1/sectors')).toBe(true)
    expect(isRefetch(null, '/w/1/sectors')).toBe(false)
    expect(isRefetch('/w/1/sectors', '/w/1/sectors')).toBe(false) // StrictMode re-run
    expect(isRefetch('/w/1/sectors?session=FP2', '/w/2/sectors')).toBe(false) // another weekend
  })
})
