import { describe, expect, it } from 'vitest'
import { RARE, RARE_LABEL, propensity, type RareKind } from '../src/engine/rareCases'
import { PLAYERS } from '../src/data'
import { strongWinRate } from '../scripts/skill-stats'
import { rareCounts } from '../scripts/rare-report'
import { playGame } from './helpers'

describe('rare situations', () => {
  const N = 160
  const { per, games, meanMin } = rareCounts(N, 41000)
  const rate = (k: RareKind) => (per[k] ?? 0) / games
  it('fire at believable rates: some common, most uncommon, none every game', () => {
    expect(rate('firstblood')).toBeCloseTo(1, 5) // exactly one first blood per game
    expect(rate('tilt')).toBeGreaterThan(0.1); expect(rate('tilt')).toBeLessThan(1)
    expect(rate('multikill')).toBeGreaterThan(0.05); expect(rate('multikill')).toBeLessThan(1)
    expect(rate('shutdown')).toBeLessThan(2.5)
    expect(rate('smite')).toBeLessThan(0.4)
    for (const k of ['clutch', 'choke', 'vision', 'scuttle', 'flash', 'ward', 'overextend'] as RareKind[]) { expect(rate(k), k).toBeGreaterThan(0.02); expect(rate(k), k).toBeLessThan(0.8) }
    // at least most of the situations show up in a few hundred games
    const seen = (Object.keys(RARE_LABEL) as RareKind[]).filter((k) => (per[k] ?? 0) > 0)
    expect(seen.length).toBeGreaterThanOrEqual(15)
  }, 600000)
  it('Teleport joins happen a few times a game, never too often', () => {
    expect(rate('tp')).toBeGreaterThan(0.1); expect(rate('tp')).toBeLessThan(4)
  })
  it('do not change how long games last', () => {
    expect(meanMin).toBeGreaterThan(29); expect(meanMin).toBeLessThan(36)
  })
  it('every rare event carries a known tag and sensible fields', () => {
    const r = playGame('T1', 'GEN', 777)
    for (const e of r.events.filter((x) => x.rare)) {
      expect(RARE_LABEL[e.rare!]).toBeTruthy()
      expect(e.t).toBeGreaterThanOrEqual(0); expect(e.t).toBeLessThanOrEqual(r.duration + 30)
      expect(e.text.length).toBeGreaterThan(3)
      if (e.killer !== undefined) expect(e.killer).toBeGreaterThanOrEqual(0)
    }
    expect(r.events.filter((e) => e.rare === 'firstblood')).toHaveLength(1)
  })
  it('are deterministic for a seed', () => {
    const a = playGame('T1', 'GEN', 321), b = playGame('T1', 'GEN', 321)
    expect(a.events.filter((e) => e.rare).map((e) => `${e.rare}@${e.t.toFixed(1)}`)).toEqual(b.events.filter((e) => e.rare).map((e) => `${e.rare}@${e.t.toFixed(1)}`))
  })
  it('real-stat propensities are bounded around 1', () => {
    for (const p of PLAYERS) for (const v of Object.values(propensity(p))) { expect(v).toBeGreaterThanOrEqual(0.5); expect(v).toBeLessThanOrEqual(2) }
    expect(RARE.formFx).toBeLessThanOrEqual(0.08); expect(RARE.clutchFx).toBeLessThanOrEqual(0.1)
  })
})

describe('Teleport', () => {
  const games = Array.from({ length: 24 }, (_, i) => playGame(['T1', 'GEN', 'HLE', 'KT'][i % 4], ['NS', 'BNK', 'DNS', 'DRX'][(i * 3) % 4], 61000 + i * 17))
  it('only players holding Teleport use it, with real cooldowns between two uses', () => {
    let uses = 0
    for (const g of games) {
      const byPlayer = new Map<number, { t: number; dur: number }[]>()
      for (const e of g.events.filter((x) => x.type === 'tp')) {
        uses++
        expect(g.parts[e.killer!].spells, `${g.parts[e.killer!].ign} has no Teleport`).toContain('Teleport')
        expect(e.dur).toBeGreaterThanOrEqual(3.5); expect(e.dur).toBeLessThanOrEqual(8.1) // 3 s channel + 0.5-5 s dash
        const list = byPlayer.get(e.killer!) ?? []; list.push({ t: e.t, dur: e.dur! }); byPlayer.set(e.killer!, list)
      }
      for (const list of byPlayer.values()) {
        list.sort((a, b) => a.t - b.t)
        for (let i = 1; i < list.length; i++) {
          const gap = list[i].t - (list[i - 1].t + list[i - 1].dur) // from the end of the dash to the next channel
          // after 10:00 the spell upgrades and a spell on cooldown is ready again after 2 s; otherwise at least the Unleashed minimum of 240 s
          const crossed = list[i - 1].t < 600 && list[i].t >= 600
          expect(gap, `gap ${gap.toFixed(0)} s at ${list[i].t.toFixed(0)} s`).toBeGreaterThanOrEqual(crossed ? 0 : 239)
        }
      }
    }
    expect(uses).toBeGreaterThan(10)
  }, 300000)
  it('a Teleport lands inside the map and is deterministic', () => {
    const a = playGame('T1', 'GEN', 4321), b = playGame('T1', 'GEN', 4321)
    const key = (r: typeof a) => r.events.filter((e) => e.type === 'tp').map((e) => `${e.killer}@${e.t.toFixed(1)}>${e.x.toFixed(3)},${e.y.toFixed(3)}`)
    expect(key(a)).toEqual(key(b))
    for (const e of a.events.filter((x) => x.type === 'tp')) for (const v of [e.x, e.y, ...(e.from ?? [0.5, 0.5])]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) }
  })
})

describe('every attribute matters in its own way', () => {
  it('teamfight, mechanics and mental each help (large gap), and the all-attribute +10 gap is still decisive but not a lock', () => {
    for (const k of ['teamfight', 'mechanics', 'mental'] as const) expect(strongWinRate(60, [k], 90, 83000), k).toBeGreaterThan(0.5)
    const g10 = strongWinRate(10, undefined, 200, 84000)
    expect(g10).toBeGreaterThan(0.56); expect(g10).toBeLessThan(0.78)
  }, 900000)
})
