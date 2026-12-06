import { describe, expect, it } from 'vitest'
import { BASE } from '../src/engine/mapGeo'
import { playGame } from './helpers'

const games = Array.from({ length: 6 }, (_, g) => playGame(['T1', 'GEN', 'HLE'][g % 3], ['KT', 'DK', 'NS'][g % 3], 5000 + g))

describe('deaths on the minimap', () => {
  it('a victim stays alive on the map in the frames before his kill, even when the kill was already decided', () => {
    let n = 0
    for (const r of games) for (const e of r.events) {
      if (e.type !== 'kill' || e.victim === undefined) continue
      const prev = [...r.frames].reverse().find((f) => f.t < e.t - 0.01)
      if (!prev || prev.deadFrom[e.victim] < e.t - 0.2) continue // an earlier death of his still showing
      expect(prev.alive[e.victim]).toBe(true)
      n++
    }
    expect(n).toBeGreaterThan(50)
  })
  it('frames mark a player dead exactly from his death time until the respawn', () => {
    for (const r of games) for (const f of r.frames) for (let i = 0; i < 10; i++) {
      const dead = f.t >= f.deadFrom[i] && f.t < f.respawnAt[i] - 0.5
      if (dead) expect(f.alive[i]).toBe(false)
    }
  })
})

describe('minion waves and recalls', () => {
  it('lanes have no minions before 1:05 and waves keep arriving afterwards', () => {
    for (const r of games) {
      for (const f of r.frames) if (f.t < 60) for (const w of f.waves) expect(w[1] + w[2]).toBe(0)
      const seen = r.frames.filter((f) => f.t > 90 && f.t < 600 && f.waves.some((w) => w[1] > 0 && w[2] > 0)).length
      expect(seen).toBeGreaterThan(20)
    }
  })
  it('the front line moves, stays on the lane and crashes happen', () => {
    for (const r of games) for (let li = 0; li < 3; li++) {
      const fs = r.frames.filter((f) => f.t > 120).map((f) => f.waves[li][0])
      expect(Math.max(...fs) - Math.min(...fs)).toBeGreaterThan(0.05)
      for (const x of fs) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(1) }
    }
  })
  it('a recall is an 8 s channel where he stands, then he is at the fountain', () => {
    let n = 0
    for (const r of games) for (const rc of r.recalls) {
      expect(rc.end - rc.start).toBeCloseTo(8, 5)
      const k = r.frames.findIndex((x, q) => q > 0 && r.frames[q - 1].t < rc.end && rc.end <= x.t)
      if (k < 1) continue
      const prev = r.frames[k - 1], f = r.frames[k], side = rc.idx < 5 ? 'blue' : 'red'
      if (!f.alive[rc.idx] || f.deadFrom[rc.idx] > prev.t - 1 || f.t - prev.t > 10.5) continue
      const at = (t: number) => f.track[rc.idx][Math.max(0, Math.min(9, Math.round(t - prev.t) - 1))]
      const after = at(rc.end + 0.5 > f.t ? f.t : rc.end + 1)
      if (rc.end + 1 <= f.t) expect(Math.hypot(after[0] - BASE[side][0], after[1] - BASE[side][1])).toBeLessThan(0.1)
      if (rc.start - 1 > prev.t && rc.end - 1 <= f.t) { const a = at(rc.start + 1), b = at(rc.end - 1); expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.005) }
      n++
    }
    expect(n).toBeGreaterThan(20)
  })
})

describe('wards', () => {
  it('supports ward more than anyone, wards last 90-150 s and sit on the map', () => {
    for (const r of games) {
      expect(r.wards.length).toBeGreaterThan(15)
      for (const w of r.wards) { expect(w.t1 - w.t0).toBeGreaterThanOrEqual(90); expect(w.t1 - w.t0).toBeLessThanOrEqual(150.001); expect(w.at[0]).toBeGreaterThan(0); expect(w.at[0]).toBeLessThan(1) }
      const by = (i: number) => r.wards.filter((w) => w.idx === i).length
      expect(by(4) + by(9)).toBeGreaterThan(by(2) + by(7))
    }
  })
  it('the ward placer stands at the ward when it goes down', () => {
    let n = 0
    for (const r of games) for (const w of r.wards) {
      const f = r.frames.find((x) => x.t >= w.t0 && x.t - w.t0 < 10)
      if (!f || !f.alive[w.idx]) continue
      expect(Math.hypot(f.pos[w.idx][0] - w.at[0], f.pos[w.idx][1] - w.at[1])).toBeLessThan(0.3); n++
    }
    expect(n).toBeGreaterThan(30)
  })
})
