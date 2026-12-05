import { describe, expect, it } from 'vitest'
import { ACADEMY, COACHES, PLAYERS, TEAMS } from '../src/data'
import { developRound, effectiveOverall, potentialOf, stars } from '../src/engine/development'
import { eccentricityOf, makeRookie } from '../src/engine/rookies'
import { Rng } from '../src/engine/rng'
import { ITEMS } from '../src/engine/items'
import { preTalk, holdTalk } from '../src/engine/teamTalk'
import { SPELLS } from '../src/engine/spells'
import type { Coach } from '../src/types'
import { playGame, roster } from './helpers'

const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
const mkCoach = (v: number): Coach => ({ id: 'c', ign: 'C', team: 'T1', title: 'Head Coach', since: null, placeholder: false, attrs: { leadership: v, motivation: v, tactics: v, development: v, discipline: v } })

describe('staff and academy data', () => {
  it('has a head coach slot per team with valid ratings', () => {
    expect(COACHES.length).toBe(TEAMS.length)
    for (const c of COACHES) for (const v of Object.values(c.attrs)) { expect(v).toBeGreaterThanOrEqual(30); expect(v).toBeLessThanOrEqual(99) }
    expect(COACHES.filter((c) => !c.placeholder).length).toBeGreaterThanOrEqual(8)
  })
  it('every club has at least one academy prospect per role, with potential above current level', () => {
    for (const t of TEAMS) for (const r of ['TOP', 'JGL', 'MID', 'ADC', 'SUP']) expect(ACADEMY.some((p) => p.team === t.id && p.role === r)).toBe(true)
    for (const p of ACADEMY) { expect(p.potential!).toBeGreaterThanOrEqual(p.overall); expect(p.squad).toBe('academy') }
  })
})

describe('development', () => {
  const young = makeRookie({ seed: 5, team: 'T1', role: 'MID', mains: PLAYERS.filter((p) => p.team === 'T1'), year: 0, index: 1 })
  const run = (coach: Coach, rounds: number, focus: 'auto' | 'rest' = 'auto', seed = 1) => {
    let g = {}, c = {}
    const rng = new Rng(seed)
    for (let i = 0; i < rounds; i++) { const r = developRound([young], g, { [young.id]: focus }, c, coach, 0, rng); g = r.growth; c = r.cond }
    return { g, c }
  }
  it('is deterministic and never exceeds potential', () => {
    expect(run(mkCoach(70), 40)).toEqual(run(mkCoach(70), 40))
    const { g } = run(mkCoach(95), 400)
    expect(effectiveOverall(young, g)).toBeLessThanOrEqual(potentialOf(young))
  })
  it('a better developer grows prospects faster, and resting stops growth', () => {
    const gain = (v: number) => avg(Array.from({ length: 20 }, (_, i) => Object.values(((run(mkCoach(v), 18, 'auto', i + 1).g as Record<string, Record<string, number>>)[young.id]) ?? {}).reduce((a, b) => a + b, 0)))
    expect(gain(90)).toBeGreaterThan(gain(35))
    expect(Object.keys(run(mkCoach(90), 10, 'rest').g).length).toBe(0)
    expect(stars(potentialOf(young))).toBeGreaterThanOrEqual(1)
  })
})

describe('eccentricity', () => {
  it('is skewed low, stable per player, and shows up as sensible quirks', () => {
    const e = PLAYERS.map((p) => eccentricityOf(p))
    expect(avg(e)).toBeLessThan(40)
    expect(eccentricityOf(PLAYERS[0])).toBe(eccentricityOf(PLAYERS[0]))
    const games = Array.from({ length: 30 }, (_, i) => playGame(['T1', 'HLE', 'KT'][i % 3], ['GEN', 'DK', 'NS'][i % 3], 7000 + i))
    const parts = games.flatMap((g) => g.parts)
    const quirky = parts.filter((p) => p.quirk)
    const rate = quirky.length / parts.length
    expect(rate).toBeGreaterThan(0.01); expect(rate).toBeLessThan(0.2)
    for (const p of parts) { expect(p.spells!.every((s) => s in SPELLS)).toBe(true); expect(p.spells![0] === 'Flash' || p.spells![1] === 'Flash' || p.spells![0] === 'Ghost').toBe(true) }
    for (const g of games) expect(g.events.filter((x) => x.type === 'quirk' && !x.rare).length).toBe(g.parts.filter((p) => p.quirk).length)
    for (const p of parts) for (const id of p.items ?? []) expect(ITEMS[id]).toBeTruthy()
  }, 120000)
  it('spells and quirks do not depend on condition (the lineup preview stays valid)', () => {
    const a = playGame('T1', 'GEN', 99), b = playGame('T1', 'GEN', 99, { condition: Object.fromEntries(PLAYERS.map((p) => [p.id, 20])) })
    expect(a.parts.map((p) => [p.spells, p.quirk])).toEqual(b.parts.map((p) => [p.spells, p.quirk]))
  })
})

describe('coach talks', () => {
  const g = playGame('T1', 'GEN', 12)
  const parts = g.parts.filter((p) => p.side === 'blue')
  const input = (coach?: Coach) => ({ parts, won: true, score: [1, 0] as [number, number], bestOf: 3, coach })
  it('a charismatic coach moves morale more than a weak one', () => {
    const lift = (c: Coach) => avg(Array.from({ length: 30 }, (_, i) => avg(holdTalk(input(c), 'praise', null, new Rng(i)).reactions.map((r) => r.dMorale))))
    expect(lift(mkCoach(90))).toBeGreaterThan(lift(mkCoach(35)) + 0.1)
  })
  it('pre-match words are deterministic and bounded', () => {
    const pl = roster('T1').map((p) => ({ id: p.id, ign: p.ign }))
    expect(preTalk(pl, 'motivate', mkCoach(70), new Rng(3))).toEqual(preTalk(pl, 'motivate', mkCoach(70), new Rng(3)))
    for (const r of preTalk(pl, 'joke', mkCoach(70), new Rng(4)).reactions) expect(Math.abs(r.dMorale)).toBeLessThan(1)
  })
})
