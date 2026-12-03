import { describe, expect, it } from 'vitest'
import { podiumTally } from '@/components/PodiumGrid'

const p = (position: number, driver: string, constructor: string) => ({ position, driver, constructor })
const races = [
  { round: 1, event_name: 'A', podium: [p(1, 'NOR', 'McLaren'), p(2, 'LEC', 'Ferrari'), p(3, 'PIA', 'McLaren')] },
  { round: 2, event_name: 'B', podium: [p(1, 'LEC', 'Ferrari'), p(2, 'NOR', 'McLaren'), p(3, 'BEA', 'Haas')] },
  { round: 3, event_name: 'C', podium: [p(1, 'LEC', 'Ferrari'), p(2, 'RUS', 'Mercedes'), p(3, 'NOR', 'McLaren')] },
]

describe('podiumTally', () => {
  it('counts wins and podiums per driver, most wins first, then podiums, then name', () => {
    expect(podiumTally(races).map((t) => [t.key, t.wins, t.podiums])).toEqual([
      ['LEC', 2, 3],
      ['NOR', 1, 3],
      ['BEA', 0, 1],
      ['PIA', 0, 1],
      ['RUS', 0, 1],
    ])
  })

  it('counts per team, and a driver carries the team of their latest podium', () => {
    expect(podiumTally(races, 'team').map((t) => [t.key, t.wins, t.podiums])).toEqual([
      ['Ferrari', 2, 3],
      ['McLaren', 1, 4],
      ['Haas', 0, 1],
      ['Mercedes', 0, 1],
    ])
    const moved = [...races, { round: 4, event_name: 'D', podium: [p(1, 'BEA', 'Ferrari'), p(2, 'X', 'Y'), p(3, 'Z', 'W')] }]
    expect(podiumTally(moved).find((t) => t.key === 'BEA')?.team).toBe('Ferrari')
  })
  it('counts a podium with no team name under a placeholder, never crashing the sort', () => {
    const blank = [{ round: 1, event_name: 'A', podium: [p(1, 'HIR', null as unknown as string), p(2, 'NOR', 'McLaren'), p(3, 'LEC', 'Ferrari')] }]
    expect(podiumTally(blank, 'team').map((t) => t.key)).toEqual(['Team not recorded', 'Ferrari', 'McLaren'])
  })
})
