import { describe, it, expect } from 'vitest'
import bench from '../src/data/proBenchmarks.json'
import patterns from '../src/data/draftPatterns.json'
import { measure } from '../scripts/sim-stats'

const lengthStats = (patterns as unknown as { length: { byLead: { from: number; to: number; share: number; minutes: number }[] } }).length

// Pacing is calibrated against real LCK 2025-26 games (npm run calibrate-sim prints the full comparison).
describe('pro-like game pacing', () => {
  const s = measure(150)
  it('game length follows real LCK games and its spread', () => {
    expect(Math.abs(s.minutes.mean - bench.lck.minutes.mean)).toBeLessThan(1.8)
    expect(Math.abs(s.minutes.p50 - bench.lck.minutes.p50)).toBeLessThan(2.5)
    expect(Math.abs(s.minutes.p90 - bench.lck.minutes.p90)).toBeLessThan(5) // known: the long tail runs about 3.5 min over the real p90 (over-40 share 0.13-0.17 vs 0.09), see calibrate-sim
    expect(s.minutes.p10).toBeGreaterThan(23)
    expect(s.under25).toBeLessThan(0.14)
    expect(s.over40).toBeGreaterThan(0.04); expect(s.over40).toBeLessThan(0.18)
    expect(s.over45).toBeLessThan(0.09)
  })
  it('length comes from the game state: the bigger the winner\'s gold lead per minute, the shorter the game', () => {
    expect(s.lengthVsLead).toBeLessThan(-0.45) // real LCK: -0.71
    expect(s.winnerLead).toBeGreaterThan(6.5) // real: 10.0k
    expect(s.winnerKillShare).toBeGreaterThan(0.55) // real: 0.68
    const r = lengthStats.byLead
    s.byLead.forEach((b, i) => { if (b.share >= 0.1 && r[i].share >= 0.1) expect(Math.abs(b.minutes - r[i].minutes), `lead ${r[i].from}..${r[i].to}k`).toBeLessThan(3.5) })
    // close games run longer than stomps
    // (share-weighted means: a sparse bucket of a 150-game sample is too noisy for a min/max comparison)
    const wmean = (bs: typeof s.byLead) => bs.reduce((a, b) => a + b.minutes * b.share, 0) / Math.max(1e-9, bs.reduce((a, b) => a + b.share, 0))
    expect(wmean(s.byLead.slice(0, 2))).toBeGreaterThan(wmean(s.byLead.slice(3)) + 2)
  })
  it('objectives and structures come at pro tempo', () => {
    expect(s.firstDragon).toBeGreaterThan(6); expect(s.firstDragon).toBeLessThan(8.5)
    expect(s.firstTower).toBeGreaterThan(11); expect(s.firstTower).toBeLessThan(15.5)
    expect(s.firstBaron).toBeGreaterThan(21); expect(s.firstBaron).toBeLessThan(27.5) // baron spawns at 20:00 since V26.01 (it was 25:00 in 2025), so the first one falls around 22-25 min
    expect(s.dragons).toBeGreaterThan(bench.lck.dragons - 0.8); expect(s.dragons).toBeLessThan(bench.lck.dragons + 0.8)
    expect(s.barons).toBeGreaterThan(0.9); expect(s.barons).toBeLessThan(bench.lck.barons + 0.7)
    expect(s.inhibitors).toBeGreaterThan(0.9); expect(s.inhibitors).toBeLessThan(2.1)
    expect(s.towers).toBeGreaterThan(8); expect(s.towers).toBeLessThan(12.5)
  })
  it('kill volume is near real games and sides are balanced', () => {
    expect(s.winnerFewerKills).toBeLessThan(0.2) // real: 0.03
    expect(s.kills).toBeGreaterThan(bench.lck.kills - 3); expect(s.kills).toBeLessThan(bench.lck.kills + 8)
    expect(s.blueWin).toBeGreaterThan(0.4); expect(s.blueWin).toBeLessThan(0.62)
  })
}, 300000)
