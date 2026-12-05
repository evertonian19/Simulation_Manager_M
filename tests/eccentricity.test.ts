import { describe, expect, it } from 'vitest'
import { eccentricity, findEcc, eccOfScore, type BRow } from '../scripts/data/eccentricity'
import { addTraitBias, type Built } from '../scripts/data/derive'
import { personalityOf } from '../src/engine/psyche'
import { PLAYERS } from '../src/data'

// 40 normal Mid players follow the champion's usual spells/keystone/items; "Wild" does not.
function rows(): BRow[] {
  const out: BRow[] = []
  let id = 0
  const champs = ['Ahri', 'Azir', 'Orianna']
  for (let p = 0; p < 12; p++) for (let g = 0; g < 40; g++) {
    const champ = champs[(p + g) % 3], wild = p === 0
    const noisy = wild ? g % 2 === 0 : g % 20 === 0 // normal players deviate a little now and then
    out.push({
      gameId: `g${id++}`, link: `P${p}`, role: 'Mid', champ: wild && g % 5 === 0 ? `Rare${g}` : champ, date: '2026-03-01 10:00:00',
      spells: noisy ? 'Flash,Ghost' : 'Flash,Ignite', keystone: noisy ? 'Aftershock' : 'Electrocute',
      items: noisy ? 'Odd1,Odd2,Odd3,Odd4' : 'Core1,Core2,Core3,Boots',
    })
  }
  return out
}

describe('eccentricity from real choices', () => {
  const e = eccentricity(rows())
  it('ranks the player who deviates most highest', () => {
    const wild = findEcc(e, 'P0', 'MID')!, normal = findEcc(e, 'P5', 'MID')!
    expect(wild.eccentricity).toBeGreaterThan(normal.eccentricity + 25)
    expect(wild.habit.spells).toBeGreaterThan(normal.habit.spells)
  })
  it('is deterministic and stays on the 1-95 scale', () => {
    const again = eccentricity(rows())
    expect([...again.values()].map((x) => x.eccentricity)).toEqual([...e.values()].map((x) => x.eccentricity))
    for (const v of e.values()) { expect(v.eccentricity).toBeGreaterThanOrEqual(1); expect(v.eccentricity).toBeLessThanOrEqual(95) }
  })
  it('does not rate players with few games', () => {
    const few = eccentricity([...rows(), ...rows().slice(0, 5).map((r) => ({ ...r, link: 'Newbie' }))])
    expect(findEcc(few, 'Newbie', 'MID')).toBeUndefined()
  })
  it('score maps monotonically', () => {
    expect(eccOfScore(2)).toBeGreaterThan(eccOfScore(0))
    expect(eccOfScore(0)).toBeGreaterThan(eccOfScore(-2))
  })
})

describe('shipped eccentricity and measured personality', () => {
  const real = PLAYERS.filter((p) => !p.placeholder && p.eccentricity != null)
  it('most real players have a measured eccentricity, mostly conventional', () => {
    expect(real.length).toBeGreaterThan(PLAYERS.filter((p) => !p.placeholder).length * 0.8)
    const v = real.map((p) => p.eccentricity!).sort((a, b) => a - b)
    expect(v[Math.floor(v.length / 2)]).toBeLessThan(40) // median player is conventional
    expect(v[v.length - 1]).toBeGreaterThan(45) // but there are real wildcards
  })
  it('trait bias is bounded and reaches personalityOf', () => {
    const withBias = PLAYERS.filter((p) => p.traitBias)
    expect(withBias.length).toBeGreaterThan(20)
    for (const p of withBias) for (const x of Object.values(p.traitBias!)) expect(Math.abs(x)).toBeLessThanOrEqual(12)
    const p = withBias[0]
    const a = personalityOf({ ign: p.ign, attrs: p.attrs, traitBias: p.traitBias }), b = personalityOf({ ign: p.ign, attrs: p.attrs, traitBias: { temper: 12, resilience: -12, ambition: 12, ego: -12 } })
    expect(b.temper).toBeGreaterThanOrEqual(a.temper)
    expect(b.resilience).toBeLessThanOrEqual(a.resilience)
  })
  it('addTraitBias gives a risk-taker more temper', () => {
    const mk = (i: number, deaths: number): Built => ({ id: `x${i}`, ign: `x${i}`, team: 't', role: 'TOP', stats: { games: 40, winRate: 50, kda: 3, kills: 3, deaths, assists: 5, csm: 8, gpm: 400, kp: 60, dmgPct: 20, goldPct: 20, dpm: 500, vspm: 1, gd15: 0, csd15: 0, xpd15: 0, fb: 20, fbVictim: 10, solo: 0.2 } } as unknown as Built)
    const g = [mk(0, 2), mk(1, 2.5), mk(2, 3), mk(3, 3.5), mk(4, 4)]
    addTraitBias(g)
    expect(g[4].traitBias!.temper).toBeGreaterThan(g[0].traitBias!.temper)
  })
})
