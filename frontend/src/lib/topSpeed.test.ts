import { describe, expect, it } from 'vitest'
import { maxHalfStack, speedAxis, stackLayout, type SpeedLap } from './topSpeed'

const lap = (n: number, kmh: number): SpeedLap => ({ lap: n, kmh, near_car_ahead: false })

describe('stackLayout', () => {
  it('splits a shared km/h row into two sub-rows by lap order, each spreading outward from the centre', () => {
    // input order is not lap order; laps 1-5 share the 330 row, lap 6 is alone at 341
    const laps = [lap(3, 330.2), lap(1, 329.8), lap(2, 330.4), lap(4, 330.0), lap(5, 330.1), lap(6, 341)]
    expect(stackLayout(laps)).toEqual([
      { slot: 1, sub: 0 }, // lap 3: third in the row -> upper sub-row, second there
      { slot: 0, sub: 0 }, // lap 1
      { slot: 0, sub: 1 }, // lap 2
      { slot: 1, sub: 1 }, // lap 4
      { slot: -1, sub: 0 }, // lap 5
      { slot: 0, sub: -1 }, // lap 6: alone, centred
    ])
  })

  it('centres a lap alone in its row', () => {
    expect(stackLayout([lap(1, 320), lap(2, 321)])).toEqual([{ slot: 0, sub: -1 }, { slot: 0, sub: -1 }])
  })
})

describe('maxHalfStack', () => {
  it('is the widest stack across every column', () => {
    const narrow = [lap(1, 300), lap(2, 300)]
    const wide = Array.from({ length: 6 }, (_, i) => lap(i + 1, 310)) // 3 per sub-row: 0, +1, -1
    expect(maxHalfStack([narrow, wide])).toBe(1)
    expect(maxHalfStack([Array.from({ length: 15 }, (_, i) => lap(i + 1, 347))])).toBe(4) // was 7 in one row
    expect(maxHalfStack([])).toBe(0)
  })
})

describe('speedAxis', () => {
  it('pads every lap out to whole 5 km/h steps', () => {
    expect(speedAxis([[lap(1, 312.4)], [lap(1, 347.1)]])).toEqual({ min: 310, max: 350 })
  })

  it('never collapses to a zero range', () => {
    expect(speedAxis([[lap(1, 320)]])).toEqual({ min: 320, max: 325 })
    expect(speedAxis([])).toEqual({ min: 0, max: 5 })
  })
})
