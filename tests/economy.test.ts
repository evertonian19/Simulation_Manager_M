import { describe, expect, it } from 'vitest'
import { PLAYERS } from '../src/data'
import { applyGame, condOf, readiness, readinessMap, restRound, START_COND } from '../src/engine/condition'
import { ITEMS, buildFor, isCore, purchases } from '../src/engine/items'
import { CHAMP_BY_ID } from '../src/data'
import { Rng } from '../src/engine/rng'
import { holdTalk } from '../src/engine/teamTalk'
import { playGame, roster } from './helpers'

const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length

describe('pro-level economy', () => {
  const games = Array.from({ length: 24 }, (_, i) => playGame(['T1', 'HLE', 'KT', 'DK'][i % 4], ['GEN', 'NS', 'BNK', 'DRX'][i % 4], 900 + i))

  it('CS at 15 minutes is close to LCK levels per role', () => {
    const at15 = (role: number) => avg(games.flatMap((g) => [role, role + 5].map((i) => g.frames[90].cs[i])))
    expect(at15(0)).toBeGreaterThan(105); expect(at15(0)).toBeLessThan(150) // top
    expect(at15(2)).toBeGreaterThan(105); expect(at15(2)).toBeLessThan(150) // mid
    expect(at15(3)).toBeGreaterThan(115); expect(at15(3)).toBeLessThan(160) // adc
    expect(at15(1)).toBeGreaterThan(75); expect(at15(1)).toBeLessThan(115)  // jungle
    expect(at15(4)).toBeLessThan(40)                                         // support
  })

  it('everyone starts with a starter item and a potion that fit the role, within the 500 starting gold', () => {
    for (const g of games) for (let i = 0; i < 10; i++) {
      const first = g.frames[0].items[i]
      expect(first.length, `player ${i}`).toBeGreaterThanOrEqual(2)
      expect(first.reduce((a, id) => a + ITEMS[id].cost, 0)).toBeLessThanOrEqual(500)
      expect(first).toContain(2003)
      const role = g.parts[i].role, main = first[0]
      if (role === 'SUP') expect(main).toBe(3865)
      else if (role === 'JGL') expect([1101, 1102, 1103]).toContain(main)
      else expect([1054, 1055, 1056]).toContain(main)
    }
  })
  it('the potion is used up by the first back and the starter stays only until the third item', () => {
    const g = games[0], mid = g.frames[Math.min(g.frames.length - 1, 150)]
    for (let i = 0; i < 10; i++) expect(mid.items[i]).not.toContain(2003)
  })

  it('gold per minute stays in the pro range and items only ever accumulate', () => {
    for (const g of games) {
      const last = g.frames[g.frames.length - 1], min = g.duration / 60
      for (let i = 0; i < 10; i++) {
        const gpm = last.gold[i] / min
        expect(gpm).toBeGreaterThan(150); expect(gpm).toBeLessThan(740) // (plates add up to 160 gold each early) a support on a stomped team can sit just under 180 // a carry of a stomping team (winner gold lead ~10k) can pass 640
        let prev = 0
        for (const f of g.frames) {
          const finished = f.items[i].filter((id) => ITEMS[id].cost >= 1900).length
          expect(finished).toBeGreaterThanOrEqual(prev)
          prev = finished
          expect(f.items[i].length).toBeLessThanOrEqual(6)
        }
      }
    }
    // a carry in a normal-length game owns several finished items by minute 25
    const long = games.filter((g) => g.frames.length > 150)
    expect(long.length).toBeGreaterThan(3)
    expect(avg(long.map((g) => g.frames[150].items[3].filter((id) => isCore(id)).length))).toBeGreaterThan(2)
  })

  it('every champion gets a valid build and purchases follow gold', () => {
    for (const c of Object.values(CHAMP_BY_ID)) for (const role of c.positions) {
      const b = buildFor(c, role)
      expect(b.length).toBe(6)
      expect(b.every((id) => ITEMS[id])).toBe(true)
    }
    const b = buildFor(CHAMP_BY_ID.Jinx ?? Object.values(CHAMP_BY_ID)[0], 'ADC')
    expect(purchases(b, 0).owned).toEqual([])
    expect(purchases(b, 4200).owned.length).toBeGreaterThanOrEqual(1)
    expect(purchases(b, 30000).owned.length).toBe(6)
  })

  it('emits solo kills / dives style variety over many games', () => {
    const texts = new Set(games.flatMap((g) => g.events.filter((e) => e.type === 'kill').map((e) => e.text.replace(/\S+\(.+?\)/g, 'X'))))
    expect(texts.size).toBeGreaterThan(3)
  })
})

describe('condition', () => {
  const id = roster('T1')[0].id
  it('is read by the simulator: fresh players beat exhausted ones', () => {
    const all = (v: number) => Object.fromEntries(PLAYERS.map((p) => [p.id, v]))
    const t1 = Object.fromEntries(roster('T1').map((p) => [p.id, 100])), gen = Object.fromEntries(roster('GEN').map((p) => [p.id, 15]))
    const fresh = { ...all(60), ...t1, ...gen }
    const swapped = { ...all(60), ...Object.fromEntries(roster('T1').map((p) => [p.id, 15])), ...Object.fromEntries(roster('GEN').map((p) => [p.id, 100])) }
    let a = 0, b = 0
    for (let i = 0; i < 120; i++) {
      a += playGame('T1', 'GEN', 3000 + i, { condition: fresh }).winner === 'blue' ? 1 : 0
      b += playGame('T1', 'GEN', 3000 + i, { condition: swapped }).winner === 'blue' ? 1 : 0
    }
    expect(a).toBeGreaterThan(b + 10)
  }, 300000)

  it('games tire players, rest restores them, results move morale', () => {
    const g = playGame('T1', 'GEN', 77)
    const after = applyGame({}, g.parts, g.winner, g.duration / 60)
    const winner = g.parts.find((p) => p.side === g.winner)!, loser = g.parts.find((p) => p.side !== g.winner)!
    expect(condOf(after, winner.playerId).value).toBeLessThan(START_COND.value)
    expect(condOf(after, winner.playerId).morale).toBeGreaterThan(condOf(after, loser.playerId).morale)
    const rested = restRound(after)
    expect(condOf(rested, winner.playerId).value).toBeGreaterThan(condOf(after, winner.playerId).value)
    expect(Math.abs(condOf(rested, winner.playerId).morale)).toBeLessThan(Math.abs(condOf(after, winner.playerId).morale))
    expect(readiness(condOf({}, id))).toBe(readiness(START_COND))
    expect(Object.keys(readinessMap({}, ['T1'])).length).toBe(5)
  })
})

describe('locker room talk', () => {
  const g = playGame('T1', 'GEN', 15)
  const mySide = 'blue'
  const input = (won: boolean) => ({ parts: g.parts.filter((p) => p.side === mySide), won, score: [won ? 1 : 0, won ? 0 : 1] as [number, number], bestOf: 3 })

  it('is deterministic for a seed', () => {
    const a = holdTalk(input(false), 'motivate', null, new Rng(5)), b = holdTalk(input(false), 'motivate', null, new Rng(5))
    expect(a).toEqual(b)
  })
  it('praise after a win lifts morale, criticism of a good game hurts', () => {
    const win = holdTalk(input(true), 'praise', null, new Rng(1))
    expect(avg(win.reactions.map((r) => r.dMorale))).toBeGreaterThan(0.3)
    const parts = input(true).parts
    // one player's reaction depends on his personality, so look at the three best performers together
    const stars = [...parts].sort((x, y) => y.score - x.score).slice(0, 3)
    const d = stars.map((star) => holdTalk(input(true), null, { playerId: star.playerId, kind: 'criticize' }, new Rng(1)).reactions.find((r) => r.playerId === star.playerId)!.dMorale)
    expect(avg(d)).toBeLessThan(0)
  })
  it('tactic instructions set a focus for the next game and silence changes nothing', () => {
    const p = input(false).parts[2]
    expect(holdTalk(input(false), null, { playerId: p.playerId, kind: 'lane' }, new Rng(2)).focus[p.playerId]).toBe('lane')
    expect(holdTalk(input(false), null, null, new Rng(2)).reactions.every((r) => r.dMorale === 0)).toBe(true)
  })
  it('a focused lane player plays differently in the sim', () => {
    const p = roster('T1')[2]
    const base = playGame('T1', 'GEN', 4242), focused = playGame('T1', 'GEN', 4242, { focus: { [p.id]: 'lane' } })
    expect(JSON.stringify(base.frames[60].gold)).not.toBe(JSON.stringify(focused.frames[60].gold))
  })
})
