import { describe, expect, it } from 'vitest'
import { podiumTally } from '@/components/PodiumGrid'

describe('podiumTally', () => {
  it('counts podiums and wins per team, most podiums first', () => {
    const p = (position: number, constructor: string) => ({ position, driver: 'X', constructor })
    expect(
      podiumTally([
        { round: 1, event_name: 'A', podium: [p(1, 'McLaren'), p(2, 'Ferrari'), p(3, 'McLaren')] },
        { round: 2, event_name: 'B', podium: [p(1, 'Ferrari'), p(2, 'Mercedes'), p(3, 'Haas')] },
      ]),
    ).toEqual([
      { team: 'McLaren', podiums: 2, wins: 1 },
      { team: 'Ferrari', podiums: 2, wins: 1 },
      { team: 'Mercedes', podiums: 1, wins: 0 },
      { team: 'Haas', podiums: 1, wins: 0 },
    ])
  })
})
