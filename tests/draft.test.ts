import { describe, expect, it } from 'vitest'
import { PLAYERS, PATCHES } from '../src/data'
import { aiChoose, openPlayers } from '../src/ai/draftAI'
import { canPlayRole } from '../src/ai/draftBrain'
import { pickCard } from '../src/engine/pickStats'
import { CHAMP_BY_ID } from '../src/data'
import { DRAFT_ORDER, applyAction, assignRoles, finalPlayers, canSelect, isDone, lockAfterGame, newDraft, ownerPlayers, arrangeBest, swapAction } from '../src/engine/draft'
import { setupFromDraft } from '../src/engine/series'
import { Rng } from '../src/engine/rng'
import type { Side } from '../src/types'

const roster = (t: string) => PLAYERS.filter((p) => p.team === t)

function runDraft(locked: string[], seed: number) {
  let d = newDraft(locked)
  const rng = new Rng(seed)
  while (!isDone(d)) {
    const side: Side = DRAFT_ORDER[d.step].side
    const mine = roster(side === 'blue' ? 'T1' : 'GEN'), theirs = roster(side === 'blue' ? 'GEN' : 'T1')
    d = applyAction(d, aiChoose({ d, side, patch: PATCHES[0], rng, mine, theirs }))
  }
  return d
}

describe('draft', () => {
  it('has 20 steps: 10 bans and 10 picks', () => {
    expect(DRAFT_ORDER).toHaveLength(20)
    expect(DRAFT_ORDER.filter((s) => s.kind === 'ban')).toHaveLength(10)
    expect(DRAFT_ORDER.filter((s) => s.kind === 'pick')).toHaveLength(10)
  })
  it('AI drafts a legal game with no duplicates', () => {
    const d = runDraft([], 1)
    const all = [...d.bans.blue, ...d.bans.red, ...d.picks.blue, ...d.picks.red]
    expect(new Set(all).size).toBe(20)
    expect(d.picks.blue).toHaveLength(5)
  })
  it('fearless: previous picks are locked for both teams', () => {
    const g1 = runDraft([], 2)
    const locked = lockAfterGame([], g1.picks.blue, g1.picks.red)
    expect(locked).toHaveLength(10)
    const g2 = runDraft(locked, 3)
    for (const c of [...g2.picks.blue, ...g2.picks.red, ...g2.bans.blue, ...g2.bans.red]) expect(locked).not.toContain(c)
    expect(canSelect(newDraft(locked), locked[0])).toBe(false)
  })
  it('assigns every player a distinct champion', () => {
    const d = runDraft([], 4)
    const fits = assignRoles(d.picks.blue, roster('T1'))
    expect(new Set(fits.map((f) => f.champId)).size).toBe(5)
  })
})

import { skipAction, unavailable } from '../src/engine/draft'
import { fillMissingPicks } from '../src/ai/draftAI'

describe('draft timeout', () => {
  it('a skipped ban stays empty and blocks nothing', () => {
    const d = skipAction(newDraft())
    expect(d.bans.blue).toEqual([''])
    expect(unavailable(d).has('')).toBe(false)
    expect(d.step).toBe(1)
  })
  it('skipped picks are filled automatically with distinct champions', () => {
    // blue skips every one of its steps, red is played by the AI
    let d = newDraft()
    const rng = new Rng(8)
    while (!isDone(d)) {
      const side: Side = DRAFT_ORDER[d.step].side
      d = side === 'blue' ? skipAction(d) : applyAction(d, aiChoose({ d, side, patch: PATCHES[0], rng, mine: roster('GEN'), theirs: roster('T1') }))
    }
    expect(d.picks.blue).toHaveLength(0)
    expect(d.skips.blue).toBe(5)
    const f = fillMissingPicks(d, PATCHES[0], rng, { blue: roster('T1'), red: roster('GEN') })
    expect(f.picks.blue).toHaveLength(5)
    expect(f.autoFilled.blue).toHaveLength(5)
    expect(f.autoFilled.red).toHaveLength(0)
    const all = [...f.picks.blue, ...f.picks.red]
    expect(new Set(all).size).toBe(all.length)
  })

  it('ban AI only bans champions the opponent can still play in an open role', () => {
    const pairs: [string, string][] = [['T1', 'GEN'], ['HLE', 'DK'], ['KT', 'NS']]
    let lateBans = 0
    for (const [a, b] of pairs) for (let seed = 1; seed <= 40; seed++) {
      let d = newDraft([])
      const rng = new Rng(seed * 7)
      while (!isDone(d)) {
        const step = DRAFT_ORDER[d.step]
        const mine = roster(step.side === 'blue' ? a : b), theirs = roster(step.side === 'blue' ? b : a)
        const enemy: Side = step.side === 'blue' ? 'red' : 'blue'
        const id = aiChoose({ d, side: step.side, patch: PATCHES[0], rng, mine, theirs })
        if (step.kind === 'ban' && d.step >= 12) {
          const open = openPlayers(d.picks[enemy], theirs)
          expect(open.length).toBeLessThan(5)
          expect(open.some((p) => CHAMP_BY_ID[id].positions.includes(p.role)), `${id} step ${d.step}`).toBe(true)
          lateBans++
        }
        d = applyAction(d, id)
      }
    }
    expect(lateBans).toBe(3 * 40 * 4)
  }, 240000)
  it('does not ban support-only champions once the enemy support is locked', () => {
    const supOnly = ['Soraka', 'Sona', 'Yuumi', 'Janna', 'Nami', 'Lulu', 'Karma', 'Rakan', 'Nautilus', 'Alistar', 'Braum', 'Rell', 'Leona', 'Thresh', 'Milio', 'Renata', 'Taric', 'Seraphine']
      .filter((id) => CHAMP_BY_ID[id] && CHAMP_BY_ID[id].positions.length === 1 && CHAMP_BY_ID[id].positions[0] === 'SUP')
    expect(supOnly.length).toBeGreaterThan(5)
    let bans = 0, supBans = 0
    for (let seed = 1; seed <= 60; seed++) {
      const theirs = roster('GEN'), mine = roster('T1')
      const sup = supOnly.find((id) => id === 'Rakan')!
      // enemy (red) has locked its support plus three more; blue is about to ban
      let d = newDraft([])
      d = { ...d, step: 12, picks: { blue: ['Ornn', 'Vi', 'Azir', 'Jinx', 'Ashe'].slice(0, 3), red: [sup, 'Aatrox', 'Viego', 'Ahri'] } }
      const id = aiChoose({ d, side: 'blue', patch: PATCHES[0], rng: new Rng(seed), mine, theirs })
      bans++
      if (supOnly.includes(id)) supBans++
    }
    expect(supBans / bans).toBe(0)
  })

  it('pick i belongs to the roster player i; swaps trade exactly two owners and later picks never move earlier owners', () => {
    const d = runDraft([], 5)
    const r = roster('T1')
    const base = ownerPlayers(d.picks.blue, r)
    base.forEach((p, i) => expect(p.id).toBe(r[i].id))
    const sw = swapAction(d, 'blue', 0, 3, r)
    const after = ownerPlayers(sw.picks.blue, r, sw.assign?.blue)
    expect(after[0].id).toBe(base[3].id)
    expect(after[3].id).toBe(base[0].id)
    ;[1, 2, 4].forEach((i) => expect(after[i].id).toBe(base[i].id))
    expect(new Set(after.map((p) => p.id)).size).toBe(5)
    // the same swap made when only 3 picks existed stays after two more picks
    const early = swapAction({ ...d, picks: { ...d.picks, blue: d.picks.blue.slice(0, 3) } }, 'blue', 0, 1, r)
    const later = ownerPlayers(d.picks.blue, r, early.assign?.blue)
    expect(later.slice(0, 2).map((p) => p.id)).toEqual([r[1].id, r[0].id])
    expect(later.slice(2).map((p) => p.id)).toEqual([r[2].id, r[3].id, r[4].id])
  })
  it('AI never ends up with a champion on a role nobody plays it in (e.g. Yunara in the jungle)', () => {
    const bad: string[] = []
    for (let seed = 1; seed <= 40; seed++) {
      const d = runDraft([], seed)
      for (const [side, team] of [['blue', 'T1'], ['red', 'GEN']] as const) {
        const fits = assignRoles(d.picks[side], roster(team))
        for (const f of fits) if (!canPlayRole(f.champId, f.pos)) bad.push(`seed ${seed} ${side}: ${f.champId} as ${f.pos}`)
      }
    }
    expect(bad).toEqual([])
  })
  it('pick card: the lane player\'s season W - L on the champion and the pro pick/ban rates', () => {
    const p = { poolStats: { Ahri: { games: 3, wins: 2, kda: 4 }, Zed: { games: 0, wins: 0, kda: 0 } } }
    expect(pickCard(p, 'Ahri')).toMatchObject({ record: '2W - 1L', wins: 2, losses: 1, hasRecord: true })
    expect(pickCard(p, 'Zed').hasRecord).toBe(false)
    expect(pickCard(p, 'Jinx').record).toBe('기록 없음')
    expect(pickCard(undefined, 'Ahri').hasRecord).toBe(false)
    const c = pickCard(p, 'Ahri')
    expect(c.fearless).toMatch(/^\d+\.\d%$/); expect(c.pickRate).toMatch(/^\d+\.\d%$/)
    expect(parseFloat(c.pickRate)).toBeLessThanOrEqual(parseFloat(c.fearless))
  })
  it('arrangeBest equals the assignRoles optimum', () => {
    const d = runDraft([], 7)
    const r = roster('T1')
    const nd = arrangeBest(d, 'blue', r)
    const fits = assignRoles(d.picks.blue, r)
    ownerPlayers(nd.picks.blue, r, nd.assign?.blue).forEach((p, i) => expect(fits.find((f) => f.playerId === p.id)!.champId).toBe(d.picks.blue[i]))
  })
  it('setupFromDraft honours the finalized assignment and keeps one slot per role', () => {
    const d = arrangeBest(arrangeBest(runDraft([], 6), 'blue', roster('T1')), 'red', roster('GEN'))
    const r = roster('T1')
    const sw = swapAction(d, 'blue', 1, 2, r)
    const base = setupFromDraft('T1', 'GEN', d, PATCHES[0], 1).blue.slots
    const swp = setupFromDraft('T1', 'GEN', sw, PATCHES[0], 1).blue.slots
    expect(swp.map((x) => x.playerId)).toEqual(base.map((x) => x.playerId)) // role-ordered slots
    const a = base.findIndex((x) => x.champId === d.picks.blue[1]), b = base.findIndex((x) => x.champId === d.picks.blue[2])
    expect(swp[a].champId).toBe(d.picks.blue[2])
    expect(swp[b].champId).toBe(d.picks.blue[1])
    expect(new Set(swp.map((x) => x.champId)).size).toBe(5)
  })
  it('a swap made in the final window reaches the match; the AI arranges itself with nobody off-role', () => {
    const d0 = runDraft([], 21)
    const r = roster('T1'), g = roster('GEN')
    // user (blue): the final window swaps champions between two plates, then everything is confirmed
    const sw = swapAction(d0, 'blue', 0, 3, r)
    const confirmed = { ...arrangeBest(sw, 'red', g), assign: { ...sw.assign, red: arrangeBest(sw, 'red', g).assign!.red }, final: true }
    expect(sw.assign?.blue).toHaveLength(5)
    const mine = finalPlayers(confirmed, 'blue', r)
    expect(mine[0].id).toBe(r[3].id); expect(mine[3].id).toBe(r[0].id) // pick 0 now belongs to the old pick 3's player
    const slots = setupFromDraft('T1', 'GEN', confirmed, PATCHES[0], 1).blue.slots
    expect(slots.find((x) => x.playerId === r[3].id)!.champId).toBe(d0.picks.blue[0])
    expect(slots.find((x) => x.playerId === r[0].id)!.champId).toBe(d0.picks.blue[3])
    for (const f of assignRoles(confirmed.picks.red, g)) expect(canPlayRole(f.champId, f.pos)).toBe(true)
  })
  it('swap survives later draft actions', () => {
    let d = newDraft([])
    for (let i = 0; i < 6; i++) d = applyAction(d, ['Ahri', 'Vi', 'Ornn', 'Jinx', 'Rell', 'Azir'][i])
    d = { ...d, picks: { blue: ['Ahri', 'Vi', 'Ornn'], red: [] } }
    const sw = swapAction(d, 'blue', 0, 1, roster('T1'))
    expect(sw.assign?.blue).toHaveLength(3)
    expect(applyAction(sw, 'Rakan').assign).toEqual(sw.assign)
  })
})

describe('aiTurnSafe', () => {
  it('always advances exactly one step, even when the AI itself fails', async () => {
    const { aiTurnSafe } = await import('../src/engine/series')
    const { newDraft, isDone, unavailable } = await import('../src/engine/draft')
    const { Rng } = await import('../src/engine/rng')
    const { PATCHES } = await import('../src/data')
    for (const bad of [false, true]) {
      let d = newDraft([], 'red'); const rng = new Rng(5)
      while (!isDone(d)) {
        const before = d.step, taken = unavailable(d).size
        d = aiTurnSafe(d, 'T1', bad ? 'NOPE' : 'GEN', bad ? (undefined as never) : PATCHES[0], rng)
        expect(d.step).toBe(before + 1)
        expect(unavailable(d).size).toBeGreaterThanOrEqual(taken)
      }
      expect(d.picks.blue.length + d.picks.red.length).toBe(10)
    }
  })
})
