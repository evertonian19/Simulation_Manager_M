import { describe, expect, it } from 'vitest'
import { PHASES, filterKills, killPoints } from '../src/engine/killMap'
import { playGame } from './helpers'

describe('kill map', () => {
  const g = playGame('T1', 'GEN', 321)
  const pts = killPoints(g)
  it('has one point per kill with sane coordinates and the right sides', () => {
    expect(pts.length).toBe(g.events.filter((e) => e.type === 'kill').length)
    expect(pts.length).toBeGreaterThan(5)
    for (const k of pts) {
      expect(k.x).toBeGreaterThanOrEqual(0); expect(k.x).toBeLessThanOrEqual(1)
      expect(k.y).toBeGreaterThanOrEqual(0); expect(k.y).toBeLessThanOrEqual(1)
      expect(g.parts[k.killer.idx].side).toBe(k.side)
      expect(g.parts[k.victim.idx].side).not.toBe(k.side)
    }
  })
  it('side and phase filters partition the kills', () => {
    expect(filterKills(pts, 'blue', 'all').length + filterKills(pts, 'red', 'all').length).toBe(pts.length)
    const phases = PHASES.filter((p) => p.id !== 'all').reduce((a, p) => a + filterKills(pts, 'all', p.id).length, 0)
    expect(phases).toBe(pts.length)
  })
})
