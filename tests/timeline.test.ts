import { describe, expect, it } from 'vitest'
import timeline from '../src/data/gameTimeline.json'

type Stat = { games: number; dur: number; kills: number; towers: number; fb: number; ft: number; dragons: number; grubs: number; herald: number; barons: number; gd15: number; csm: number }
const T = timeline as unknown as Record<string, { lck: Stat; world: Stat; teams: Record<string, Stat> }>

describe('real team game shape (gol.gg team statistics)', () => {
  it('has the three seasons with the ten LCK main rosters each', () => {
    for (const y of ['2024', '2025', '2026']) {
      expect(Object.keys(T[y].teams).length, y).toBe(10)
      expect(T[y].lck.games, y).toBeGreaterThan(400)
    }
  })
  it('league averages sit where pro games sit', () => {
    for (const y of ['2024', '2025', '2026']) {
      const s = T[y].lck
      expect(s.dur).toBeGreaterThan(30); expect(s.dur).toBeLessThan(35)
      expect(s.dragons).toBeGreaterThan(1.9); expect(s.dragons).toBeLessThan(2.6) // per team per game
      expect(s.barons).toBeGreaterThan(0.4); expect(s.barons).toBeLessThan(0.9)
      expect(s.towers).toBeGreaterThan(5); expect(s.towers).toBeLessThan(7)
      expect(Math.abs(s.fb - 50)).toBeLessThan(3) // every game has exactly one first blood
    }
  })
  it('teams differ: first blood and first tower rates are spread, not identical', () => {
    const fb = Object.values(T['2026'].teams).map((t) => t.fb)
    expect(Math.max(...fb) - Math.min(...fb)).toBeGreaterThan(5)
    for (const t of Object.values(T['2026'].teams)) { expect(t.fb).toBeGreaterThan(30); expect(t.fb).toBeLessThan(70); expect(t.games).toBeGreaterThanOrEqual(15) }
  })
})
