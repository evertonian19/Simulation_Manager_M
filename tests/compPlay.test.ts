import { describe, expect, it } from 'vitest'
import { STYLE_EDGE } from '../src/engine/compAnalysis'
import { playGame } from './helpers'

const teams = ['T1', 'GEN', 'HLE', 'KT', 'DK', 'NS', 'BNK', 'DNS', 'DRX', 'BRO']
const games = Array.from({ length: 40 }, (_, i) => playGame(teams[i % 10], teams[(i * 3 + 1) % 10 === i % 10 ? (i + 2) % 10 : (i * 3 + 1) % 10], 70000 + i * 19))

describe('comp styles play differently without deciding games', () => {
  it('style edges stay small: styles win in their own way, not by a different strength', () => {
    for (const v of Object.values(STYLE_EDGE)) { expect(v).toBeGreaterThan(0.9); expect(v).toBeLessThan(1.12) }
  })
  it('poke comps open objective fights with a poke edge that shows in the log', () => {
    const lines = games.flatMap((g) => g.events.filter((e) => e.text.includes('포킹으로 오브젝트')))
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.length).toBeLessThan(games.length * 4) // clear cases only, not every pit
  })
  it('deterministic: the same seed gives the same game', () => {
    const a = playGame('T1', 'GEN', 4242), b = playGame('T1', 'GEN', 4242)
    expect(a.events.map((e) => `${e.t.toFixed(1)}${e.type}${e.text}`)).toEqual(b.events.map((e) => `${e.t.toFixed(1)}${e.type}${e.text}`))
  })
})

describe('early game', () => {
  it('turret plates fall before 14:00 at about the real rate (3.6 per team in 2025) and never after', () => {
    const per = games.map((g) => { const f = g.frames[g.frames.length - 1]; return ((f.plates?.[0] ?? 0) + (f.plates?.[1] ?? 0)) / 2 })
    const avg = per.reduce((a, b) => a + b, 0) / per.length
    expect(avg).toBeGreaterThan(2); expect(avg).toBeLessThan(5.5)
    for (const g of games) { const early = g.frames.filter((f) => f.t > 900); if (early.length > 1) expect(early[early.length - 1].plates).toEqual(early[0].plates) }
  })
  it('the first scuttle fight is rare and happens at the river crabs', () => {
    const fights = games.flatMap((g) => g.events.filter((e) => e.rare === 'scuttle'))
    expect(fights.length).toBeLessThan(games.length * 0.5)
    for (const e of fights) { expect(e.t).toBeGreaterThanOrEqual(215); expect(e.t).toBeLessThan(260) }
  })
})

describe('objectives follow the current season', () => {
  it('only three drake elements spawn in a game and the third one repeats', () => {
    for (const g of games) {
      const order = g.dragonOrder
      expect(new Set(order).size, order.join()).toBe(3)
      expect(order[3]).toBe(order[2]); expect(order[7]).toBe(order[2])
    }
  })
  it('baron never spawns before 20:00, grubs not before 8:00 and the herald not before 15:00', () => {
    for (const g of games) for (const e of g.events) {
      if (e.type === 'baron') expect(e.t).toBeGreaterThanOrEqual(1200)
      if (e.type === 'grubs') expect(e.t).toBeGreaterThanOrEqual(480)
      if (e.type === 'herald') expect(e.t).toBeGreaterThanOrEqual(900)
    }
  })
  it('a second baron needs the 6:00 respawn', () => {
    for (const g of games) {
      const t = g.events.filter((e) => e.type === 'baron').map((e) => e.t)
      for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeGreaterThanOrEqual(355)
    }
  })
})

describe('individual play', () => {
  it('mistake events happen to someone on the field and stay a minority of games', () => {
    for (const k of ['flash', 'ward', 'overextend'] as const) {
      const n = games.filter((g) => g.events.some((e) => e.rare === k)).length
      expect(n / games.length, k).toBeLessThan(0.4)
    }
  })
})
