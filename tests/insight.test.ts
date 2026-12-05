import { describe, expect, it } from 'vitest'
import { PLAYERS } from '../src/data'
import { playerTags, poolBreadth, signature, statLines } from '../src/engine/playerInsight'

describe('playerInsight', () => {
  it('every player gets at least one tag and sensible numbers', () => {
    for (const p of PLAYERS) {
      const tags = playerTags(p)
      expect(tags.length).toBeGreaterThan(0)
      expect(tags.filter((t) => t.kind === 'strength').length).toBeLessThanOrEqual(4)
      expect(poolBreadth(p)).toBeGreaterThan(0)
      expect(statLines(p).length).toBe(p.stats ? 14 : 0)
    }
  })
  it('signature champions are the highest-mastery ones, sorted', () => {
    const p = PLAYERS[0]
    const s = signature(p, 3)
    expect(s).toHaveLength(3)
    expect(s[0].mastery).toBeGreaterThanOrEqual(s[1].mastery)
    expect(s[1].mastery).toBeGreaterThanOrEqual(s[2].mastery)
    expect(Math.max(...Object.values(p.pool))).toBe(s[0].mastery)
  })
  it('tags reflect a clear strength and a clear weakness', () => {
    const base = { ...PLAYERS[0], attrs: { laning: 70, teamfight: 70, macro: 70, mechanics: 70, mental: 70, consistency: 70, aggression: 70 } }
    const p = { ...base, attrs: { ...base.attrs, mechanics: 95, mental: 45 } }
    const texts = playerTags(p).map((t) => t.text)
    expect(texts).toContain('피지컬좃댐')
    expect(texts).toContain('멘헤라')
  })
})
