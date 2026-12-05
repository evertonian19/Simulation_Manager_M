import { describe, expect, it } from 'vitest'
import { PATCHES } from '../src/data'
import { DRAFT_ORDER, applyAction, firstOf, isDone, newDraft, orderFor, currentStep } from '../src/engine/draft'
import { AFTER_LOSS, GAME1_FIRST_RED, SIDE_OPTIONS, aiSideChoice, firstGameSides, sidesAfterLoss } from '../src/engine/sides'
import { simulateAutoSeries } from '../src/engine/series'
import { aiChoose } from '../src/ai/draftAI'
import { Rng } from '../src/engine/rng'
import { roster } from './helpers'

describe('first pick vs map side (2026 rules)', () => {
  it('a red-first draft swaps who acts while map sides stay', () => {
    const red = orderFor('red')
    expect(red).toHaveLength(DRAFT_ORDER.length)
    red.forEach((s, i) => { expect(s.kind).toBe(DRAFT_ORDER[i].kind); expect(s.side).not.toBe(DRAFT_ORDER[i].side) })
    expect(currentStep(newDraft([], 'red'))!.side).toBe('red')
    expect(firstOf(newDraft())).toBe('blue')
  })
  it('a full AI draft with the first-pick team on red completes with 5+5 picks and 5+5 bans', () => {
    const rng = new Rng(4)
    let d = newDraft([], 'red')
    while (!isDone(d)) {
      const side = currentStep(d)!.side
      d = applyAction(d, aiChoose({ d, side, patch: PATCHES[0], rng, mine: roster(side === 'blue' ? 'T1' : 'GEN'), theirs: roster(side === 'blue' ? 'GEN' : 'T1') }))
    }
    expect(d.first).toBe('red')
    expect(d.picks.blue).toHaveLength(5); expect(d.picks.red).toHaveLength(5)
    expect(d.bans.blue).toHaveLength(5); expect(d.bans.red).toHaveLength(5)
    expect(new Set([...d.picks.blue, ...d.picks.red, ...d.bans.blue, ...d.bans.red]).size).toBe(20)
  })
})

describe('side choice from real data', () => {
  it('sidesAfterLoss gives the loser exactly what it chose', () => {
    for (const first of [true, false]) for (const blue of [true, false]) {
      const s = sidesAfterLoss('L', 'W', { first, blue })
      expect(s.blue).toBe(blue ? 'L' : 'W'); expect(s.red).toBe(blue ? 'W' : 'L')
      const firstTeam = s.first === 'blue' ? s.blue : s.red
      expect(firstTeam).toBe(first ? 'L' : 'W')
    }
  })
  it('AI losing teams choose like real ones (first pick about two thirds, mostly on red)', () => {
    const rng = new Rng(11), n = 6000, c = { fr: 0, fb: 0, sb: 0, sr: 0 }
    for (let i = 0; i < n; i++) { const x = aiSideChoice(rng); if (x.first) x.blue ? c.fb++ : c.fr++; else x.blue ? c.sb++ : c.sr++ }
    const tot = SIDE_OPTIONS.reduce((a, o) => a + o.share, 0)
    expect(Math.abs(c.fr / n - AFTER_LOSS.firstPickRed / tot)).toBeLessThan(0.03)
    expect(Math.abs(c.fb / n - AFTER_LOSS.firstPickBlue / tot)).toBeLessThan(0.03)
    expect(Math.abs(c.sb / n - AFTER_LOSS.secondPickBlue / tot)).toBeLessThan(0.03)
    expect(Math.abs(c.sr / n - AFTER_LOSS.secondPickRed / tot)).toBeLessThan(0.03)
    expect((c.fr + c.fb) / n).toBeGreaterThan(0.6)
  })
  it('game 1: the first-pick team plays red as often as in real 2026 games', () => {
    const rng = new Rng(3), n = 4000
    let red = 0, aFirst = 0
    for (let i = 0; i < n; i++) { const s = firstGameSides('A', 'B', rng); if (s.first === 'red') red++; if ((s.first === 'blue' ? s.blue : s.red) === 'A') aFirst++ }
    expect(Math.abs(red / n - GAME1_FIRST_RED)).toBeLessThan(0.03)
    expect(Math.abs(aFirst / n - 0.5)).toBeLessThan(0.04)
  })
})

describe('series with 2026 sides', () => {
  it('records who picked first, stays fearless, and the loser mostly takes first pick', () => {
    let after = 0, loserFirst = 0, red1 = 0, games1 = 0
    for (let s = 0; s < 14; s++) {
      const games = simulateAutoSeries('T1', 'GEN', 5, PATCHES[0], 500 + s)
      const used = new Set<string>()
      games.forEach((g, i) => {
        expect(g.firstSide === 'blue' || g.firstSide === 'red').toBe(true)
        for (const c of [...g.picks.blue, ...g.picks.red]) { expect(used.has(c)).toBe(false); used.add(c) }
        if (i === 0) { games1++; if (g.firstSide === 'red') red1++ }
        if (i > 0) { after++; const prevLoser = games[i - 1].winner === g.blueTeam ? g.redTeam : g.blueTeam; const firstTeam = g.firstSide === 'blue' ? g.blueTeam : g.redTeam; if (firstTeam === prevLoser) loserFirst++ }
      })
    }
    expect(after).toBeGreaterThan(20)
    expect(loserFirst / after).toBeGreaterThan(0.45)
    expect(red1 / games1).toBeGreaterThan(0.4)
  }, 240000)
})
