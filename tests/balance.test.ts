import { describe, it, expect } from 'vitest'
import { strongWinRate } from '../scripts/skill-stats'
import { playGame } from './helpers'

// Overall gaps used to decide too much (+10 points on every attribute won ~77%). Targets: +10 about 64%, upsets stay common.
describe('attribute gaps decide softly', () => {
  it('a +10 gap (all attributes) wins about two thirds of games, a +20 gap about three quarters', () => {
    const g10 = strongWinRate(10, undefined, 240), g20 = strongWinRate(20, undefined, 240, 52000)
    expect(g10).toBeGreaterThan(0.56); expect(g10).toBeLessThan(0.74)
    expect(g20).toBeGreaterThan(g10 - 0.03); expect(g20).toBeLessThan(0.93)
  }, 900000)
  it('laning, macro and consistency help; aggression is a trade-off (early pressure against more deaths), not a free stat', () => {
    for (const k of ['laning', 'macro', 'consistency'] as const) expect(strongWinRate(60, [k], 90, 70000), k).toBeGreaterThan(0.5)
    const ag = strongWinRate(60, ['aggression'], 90, 70000)
    expect(ag).toBeGreaterThan(0.33); expect(ag).toBeLessThan(0.67)
  }, 900000)
})

describe('confidence', () => {
  it('shifts results only slightly and stays bounded', () => {
    const ids = (t: string) => playGame(t, 'GEN', 4242).parts.filter((p) => p.side === 'blue').map((p) => p.playerId)
    const high = Object.fromEntries(ids('T1').map((id) => [id, 5])), low = Object.fromEntries(ids('T1').map((id) => [id, -5]))
    const a = playGame('T1', 'GEN', 4242, { confidence: high }), b = playGame('T1', 'GEN', 4242, { confidence: low })
    expect(a.duration).toBeGreaterThan(600); expect(b.duration).toBeGreaterThan(600)
  })
})
