import { describe, it, expect } from 'vitest'
import { PATCHES } from '../src/data'
import { aiChoose } from '../src/ai/draftAI'
import { RESPONSE_CHECK, SERIES_BAN_REPEAT, banResponseLift, blindFit, draftPlan, poolShare, protectLift, roleProb, teamLift, teamPick } from '../src/ai/draftBrain'
import { DRAFT_ORDER, applyAction, carryOver, isDone, newDraft, type DraftState } from '../src/engine/draft'
import responses from '../src/data/draftResponse.json'
import { typeMatchup } from '../src/engine/compAnalysis'
import { Rng } from '../src/engine/rng'
import type { Side } from '../src/types'
import { roster } from './helpers'
import { simulate, seriesStats } from '../scripts/draft-report'
import patterns from '../src/data/draftPatterns.json'
import teamDraft from '../src/data/teamDraft.json'

const real = patterns as unknown as { slotRole: { overall: number[][] }; banRole: { bySlot: number[][] } }
const ROLES = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'] as const
const N = 120
const sim = simulate(N) // role-by-slot counts use the role each AI pick was made for (pick order, not the later swap)

describe('draft tactics follow measured LCK drafts', () => {
  it('role taken at every pick slot matches the real distribution', () => {
    sim.slot.forEach((row, i) => {
      const t = row.reduce((a, b) => a + b, 0), r = real.slotRole.overall[i]
      const tv = row.reduce((a, v, k) => a + Math.abs(v / t - r[k]), 0) / 2
      expect(tv, `slot ${i}`).toBeLessThan(0.25) // 120 drafts: sampling noise alone is about 0.08
    })
    const top = (i: number) => ROLES[sim.slot[i].indexOf(Math.max(...sim.slot[i]))]
    expect(top(2)).toBe('JGL') // R2 is usually the jungler
    expect(top(7)).toBe('ADC') // B4
    expect(top(8)).toBe('SUP') // B5: support is the last blue pick
    const open = sim.slot[0][1] + sim.slot[0][2]
    expect(open / sim.slot[0].reduce((a, b) => a + b, 0)).toBeGreaterThan(0.45) // first picks are jungle or mid, as in real games
  })
  it('first-rotation bans hit the roles real teams ban', () => {
    const got = ROLES.map(() => 0)
    let n = 0
    for (const d of sim.drafts) for (const side of ['blue', 'red'] as Side[]) for (const b of d.bans[side].slice(0, 3)) {
      const best = ROLES.map((r) => roleProb(b, r)); got[best.indexOf(Math.max(...best))]++; n++
    }
    const want = ROLES.map((_, k) => real.banRole.bySlot.slice(0, 6).reduce((a, row) => a + row[k], 0) / 6)
    ROLES.forEach((r, k) => expect(Math.abs(got[k] / n - want[k]), r).toBeLessThan(0.12))
  })
  it('teams show their own habits', () => {
    const PAIRS: [string, string][] = [['T1', 'GEN'], ['HLE', 'DK'], ['KT', 'NS'], ['BNK', 'DRX'], ['BRO', 'DNS'], ['GEN', 'HLE'], ['DK', 'T1']]
    const drafts = PAIRS.map(([a, b]) => ({ a, b, d: draftOf(a, b, 11) })) // one draft per pairing
    const habit = (team: string) => {
      const fav = Object.keys((teamDraft as Record<string, { pick: Record<string, number> }>)[team].pick).sort((x, y) => teamLift(team, y) - teamLift(team, x)).slice(0, 6)
      return (t: string) => {
        let n = 0, k = 0
        for (const { a, b, d } of drafts) { if (a === t) { n++; k += d.picks.blue.filter((c) => fav.includes(c)).length } if (b === t) { n++; k += d.picks.red.filter((c) => fav.includes(c)).length } }
        return k / Math.max(1, n)
      }
    }
    let own = 0, others = 0
    for (const [t] of PAIRS) { const h = habit(t); own += h(t); others += PAIRS.map(([x]) => x).filter((x) => x !== t).reduce((s, x) => s + h(x), 0) / (PAIRS.length - 1) }
    expect(own).toBeGreaterThan(others)
    expect(teamPick('T1', 'XinZhao')).toBeGreaterThan(0.05)
  })
  it('the draft plan varies by team and opponent but is stable within a draft', () => {
    const seen = new Set<string>()
    for (const [a, b] of [['T1', 'GEN'], ['HLE', 'DK'], ['KT', 'NS'], ['BNK', 'DRX'], ['BRO', 'DNS']]) { seen.add(draftPlan(a, b, PATCHES[0].id, [], roster(a))); seen.add(draftPlan(b, a, PATCHES[0].id, [], roster(b))) }
    expect(seen.size).toBeGreaterThan(1)
    expect(draftPlan('T1', 'GEN', PATCHES[0].id, [], roster('T1'))).toBe(draftPlan('T1', 'GEN', PATCHES[0].id, [], roster('T1')))
  })
  it('comp type matchups come from real results: antisymmetric and small', () => {
    const T = ['teamfight', 'pick', 'split', 'poke', 'snowball', 'scaling'] as const
    for (const a of T) for (const b of T) { expect(typeMatchup(a, b)).toBeCloseTo(-typeMatchup(b, a), 9); expect(Math.abs(typeMatchup(a, b))).toBeLessThanOrEqual(0.03) }
  })
  it('the same matchup still drafts differently across seeds', () => {
    const sig = (d: DraftState) => [...d.picks.blue, ...d.picks.red].sort().join()
    expect(new Set(Array.from({ length: 8 }, (_, i) => sig(draftOf('T1', 'GEN', 40 + i * 13)))).size).toBeGreaterThan(5)
  })
})

function draftOf(a: string, b: string, seed: number): DraftState {
  const rng = new Rng(seed)
  let d = newDraft()
  while (!isDone(d)) { const side: Side = DRAFT_ORDER[d.step].side; d = applyAction(d, aiChoose({ d, side, patch: PATCHES[0], rng, mine: roster(side === 'blue' ? a : b), theirs: roster(side === 'blue' ? b : a) })) }
  return d
}

describe('series drafts follow the measured tables', () => {
  const r = seriesStats(60)
  const real = patterns as unknown as { slotChamp: { ban: { c: string; share: number }[][] }; fearlessByGame: { top20Share: number }[] }
  it('fearless drift: picks get less popular game by game, as in real series', () => {
    expect(r.byGame[0].top20).toBeGreaterThan(r.byGame[1].top20)
    expect(r.byGame[1].top20).toBeGreaterThan(r.byGame[2].top20)
    expect(r.byGame[0].top20).toBeLessThan(real.fearlessByGame[0].top20Share + 0.15)
    expect(r.byGame[0].rank).toBeLessThan(r.byGame[2].rank)
  })
  it('the first ban is spread like the real one (top ban near its real share, many different bans)', () => {
    const tot = Object.values(r.ban0).reduce((a, b) => a + b, 0)
    const [topC, topN] = Object.entries(r.ban0).sort((a, b) => b[1] - a[1])[0]
    const realTop = real.slotChamp.ban[0].find((x) => x.c === topC)?.share ?? 0
    expect(topN / tot).toBeLessThan(0.3)
    expect(realTop).toBeGreaterThan(0.03) // the AI's favourite is also a real favourite
    expect(Object.keys(r.ban0).length).toBeGreaterThan(8)
  })
  it('the opening pick is not one champion every time', () => {
    const tot = Object.values(r.b1).reduce((a, b) => a + b, 0)
    expect(Math.max(...Object.values(r.b1)) / tot).toBeLessThan(0.2)
    expect(Object.keys(r.b1).length).toBeGreaterThan(12)
  })
  it('real duo pairs appear in AI drafts at a similar rate (within 6 points of the real 12.8%)', () => {
    expect(Math.abs(r.duo - r.realDuo)).toBeLessThan(0.06)
    expect(r.duo).toBeGreaterThan(0.06)
  })
}, 240000)

describe('teams answer each other the way the 2022-26 drafts show', () => {
  const r = seriesStats(100)
  it('looks up measured responses and falls back to no link', () => {
    const table = (responses as unknown as { banResponse: Record<string, [string, number][]> }).banResponse
    const [x, rows] = Object.entries(table)[0], [y, lift] = rows[0]
    expect(banResponseLift([x], y)).toBe(lift)
    expect(banResponseLift([x], y)).toBeGreaterThan(1.4)
    expect(banResponseLift(['NoSuchChampion'], y)).toBe(1)
    expect(protectLift([], y)).toBe(1)
  })
  it('second-rotation answer bans and protect bans happen at about the real rate', () => {
    expect(Math.abs(r.link.resp[1] / r.link.resp[0] - RESPONSE_CHECK.respBan)).toBeLessThan(0.1)
    expect(Math.abs(r.link.protect[1] / r.link.protect[0] - RESPONSE_CHECK.protectBan)).toBeLessThan(0.1)
  })
  it('pool shares follow the pool rank and are zero for champions a player never plays', () => {
    const pool = { A: 90, B: 80, C: 70, D: 60 }
    expect(poolShare(pool, 'A')).toBeGreaterThan(poolShare(pool, 'B'))
    expect(poolShare(pool, 'C')).toBeGreaterThanOrEqual(0.1)
    expect(poolShare(pool, 'D')).toBeLessThan(0.1)
    expect(poolShare(pool, 'Z')).toBe(0)
  })
  it('blind picks fit the early slots and answers the late ones', () => {
    const blind = Object.entries((responses as unknown as { blindCounter: Record<string, { blind: number }> }).blindCounter).sort((a, b) => b[1].blind - a[1].blind)
    expect(blindFit(blind[0][0], 0)).toBeGreaterThan(blindFit(blind[0][0], 9))
    expect(blindFit(blind[blind.length - 1][0], 9)).toBeGreaterThan(blindFit(blind[blind.length - 1][0], 0))
  })
  it('a series carries the previous bans over: real teams repeat about 43%, the AI lands within 10 points', () => {
    expect(Math.abs(r.banRepeat - (SERIES_BAN_REPEAT.win + SERIES_BAN_REPEAT.loss) / 2)).toBeLessThan(0.1)
    const prev = carryOver({ blueTeam: 'T1', redTeam: 'GEN', bans: { blue: ['Ahri'], red: ['Vi'] }, winner: 'T1' })
    expect(prev.T1).toEqual({ bans: ['Ahri'], lost: false }); expect(prev.GEN.lost).toBe(true)
    let d = newDraft([], 'blue', prev)
    d = applyAction(d, 'Aatrox')
    expect(d.prev).toEqual(prev) // survives every draft action
  })
}, 240000)
