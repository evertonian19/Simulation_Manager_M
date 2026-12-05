import { describe, expect, it } from 'vitest'
import { CHAMP_BY_ID, PATCHES, PLAYERS } from '../src/data'
import { banChoice, pickChoice, aiChoose } from '../src/ai/draftAI'
import { laneEdge, synergy, presence, roleProb, compNeeds } from '../src/ai/draftBrain'
import { DRAFT_ORDER, applyAction, isDone, newDraft, slotPlayers, type DraftState } from '../src/engine/draft'
import { analyzeComp } from '../src/engine/compAnalysis'
import { Rng } from '../src/engine/rng'
import type { Side } from '../src/types'

const roster = (t: string) => PLAYERS.filter((p) => p.team === t)
const patch = PATCHES[0]
const base = (blue: string[], red: string[]): DraftState => ({ ...newDraft([]), picks: { blue, red } })

function fullDraft(a: string, b: string, seed: number) {
  let d = newDraft([]); const rng = new Rng(seed)
  while (!isDone(d)) {
    const side: Side = DRAFT_ORDER[d.step].side
    d = applyAction(d, aiChoose({ d, side, patch, rng, mine: roster(side === 'blue' ? a : b), theirs: roster(side === 'blue' ? b : a) }))
  }
  return d
}

describe('draft brain data', () => {
  it('has pro stats: presence, roles, lane edges are antisymmetric', () => {
    expect(presence('Varus')).toBeGreaterThan(0.1)
    expect(roleProb('Rakan', 'SUP')).toBeGreaterThan(0.9)
    expect(laneEdge('Azir', 'Yone', 'MID')).toBeCloseTo(-laneEdge('Yone', 'Azir', 'MID'), 5)
    expect(synergy('Vi', 'Xayah')).toBe(synergy('Xayah', 'Vi'))
    expect(compNeeds(['Ornn', 'Vi', 'Azir', 'Jinx', 'Rell'])).toBeGreaterThan(compNeeds(['Jinx', 'Caitlyn', 'Ashe', 'Jhin', 'Ezreal']))
  })
})

describe('pro-style drafting', () => {
  it('last picks never walk into a lane counter against the revealed laner', () => {
    // red already revealed MID Azir and TOP Ornn; blue still needs top and mid
    const d = base(['JarvanIV', 'Caitlyn', 'Nautilus'], ['Azir', 'Vi', 'Ornn', 'Jinx', 'Rakan'])
    let good = 0
    for (let seed = 1; seed <= 40; seed++) {
      const id = pickChoice({ d, side: 'blue', patch, rng: new Rng(seed), mine: roster('T1'), theirs: roster('GEN') })
      const c = CHAMP_BY_ID[id]
      const edge = Math.max(...[['MID', 'Azir'], ['TOP', 'Ornn']].filter(([r]) => c.positions.includes(r as never)).map(([r, foe]) => laneEdge(id, foe, r as never)), -1)
      if (edge >= -0.02) good++ // the role is drawn from real drafts (top or mid), then the pick counters that lane
    }
    expect(good).toBeGreaterThanOrEqual(38)
  })

  it('takes contested picks first', () => {
    let firstPres = 0, lastPres = 0, n = 0
    for (const [a, b] of [['T1', 'GEN'], ['HLE', 'DK'], ['KT', 'NS']]) for (let seed = 1; seed <= 15; seed++) {
      const d = fullDraft(a, b, seed * 3)
      for (const side of ['blue', 'red'] as Side[]) {
        firstPres += presence(d.picks[side][0]) + presence(d.picks[side][1]); lastPres += presence(d.picks[side][3]) + presence(d.picks[side][4])
        n++
      }
    }
    expect(firstPres / n).toBeGreaterThan(lastPres / n)
  }, 60000)

  it('builds playable comps: damage mix and some frontline', () => {
    let bad = 0, total = 0
    for (let seed = 1; seed <= 40; seed++) {
      const d = fullDraft(seed % 2 ? 'T1' : 'HLE', seed % 2 ? 'GEN' : 'DK', seed)
      for (const side of ['blue', 'red'] as Side[]) {
        const picks = d.picks[side], c = analyzeComp(picks)
        const front = picks.filter((id) => CHAMP_BY_ID[id].tags.includes('Tank') || CHAMP_BY_ID[id].tags.includes('Fighter')).length
        total++
        if (c.ap < 0.1 || c.ap > 0.9 || front < 1) bad++
      }
    }
    expect(bad / total).toBeLessThan(0.1)
  }, 60000)

  it('bans the partner that completes an enemy duo (Xayah -> Rakan)', () => {
    const count = (red: string[]) => {
      let n = 0
      for (let seed = 1; seed <= 80; seed++) {
        const d = { ...base(['Ornn', 'Azir'], red), step: 12 }
        if (banChoice({ d, side: 'blue', patch, rng: new Rng(seed), mine: roster('GEN'), theirs: roster('T1') }) === 'Rakan') n++
      }
      return n
    }
    expect(count(['Xayah', 'Vi'])).toBeGreaterThan(count(['Jinx', 'Vi']))
  })

  it('a draft step is fast', () => {
    const t0 = performance.now()
    fullDraft('T1', 'GEN', 99)
    expect((performance.now() - t0) / 20).toBeLessThan(25)
  })
})

describe('AI bans vary and fit the team', () => {
  const bansOf = (a: string, b: string, seed: number) => {
    const rng = new Rng(seed)
    let d = newDraft()
    while (!isDone(d)) {
      const side = DRAFT_ORDER[d.step].side
      d = applyAction(d, aiChoose({ d, side, patch: PATCHES[0], rng, mine: roster(side === 'blue' ? a : b), theirs: roster(side === 'blue' ? b : a) }))
    }
    return [...d.bans.blue, ...d.bans.red].filter(Boolean)
  }
  it('the same matchup does not repeat the same bans', () => {
    const sets = Array.from({ length: 16 }, (_, i) => bansOf('T1', 'GEN', 500 + i * 37))
    let ov = 0, n = 0
    for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) { const sj = new Set(sets[j]); ov += sets[i].filter((x) => sj.has(x)).length; n++ }
    expect(ov / n).toBeLessThan(4.6) // was about 5.9 of 10 before bans were sampled per plan
    const freq = new Map<string, number>()
    sets.flat().forEach((x) => freq.set(x, (freq.get(x) ?? 0) + 1))
    expect(new Set(sets.flatMap((s) => s.slice(0, 6))).size).toBeGreaterThanOrEqual(20)
  })
  it('different opponents lead to different bans', () => {
    const top = (b: string) => {
      const freq = new Map<string, number>()
      for (let i = 0; i < 12; i++) bansOf('T1', b, 900 + i * 41).slice(0, 6).forEach((x) => freq.set(x, (freq.get(x) ?? 0) + 1))
      return new Set([...freq].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k]) => k))
    }
    const a = top('GEN'), b = top('BNK')
    expect([...a].filter((x) => b.has(x)).length).toBeLessThan(8)
  })
})
