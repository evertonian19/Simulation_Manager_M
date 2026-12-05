import { describe, expect, it } from 'vitest'
import { INTL_FIELD, TEAMS } from '../src/data'
import { LCK_IDS, activeEvent, allSeries, dealGroups, isLck, isStove, newYear, playDay, playableToday, roundRobin, strength } from '../src/engine/calendar'
import type { Series } from '../src/engine/league'
import { Rng } from '../src/engine/rng'
import type { GameSummary } from '../src/engine/series'

/** Fast stand-in for the match simulator: the stronger club wins more often. */
const fakeSim = (s: Series, seed: number): GameSummary[] => {
  const rng = new Rng(seed), need = Math.ceil(s.bestOf / 2), w: Record<string, number> = { [s.a!]: 0, [s.b!]: 0 }
  const games: GameSummary[] = []
  const p = 1 / (1 + Math.exp(-(strength(s.a!) - strength(s.b!)) / 8))
  while (w[s.a!] < need && w[s.b!] < need) { const win = rng.chance(p) ? s.a! : s.b!; w[win]++; games.push({ winner: win } as GameSummary) }
  return games
}
const playYear = (seed: number, prev: string | null = 'GEN') => {
  let y = newYear(seed, 2027, prev)
  const order: string[] = []
  for (let guard = 0; !isStove(y) && guard < 600; guard++) {
    const id = activeEvent(y).id
    if (order[order.length - 1] !== id) order.push(id)
    y = playDay(y, fakeSim, null)
  }
  return { y, order }
}

describe('building blocks', () => {
  it('round robin gives every pair one (or two) meetings and handles odd sizes', () => {
    const t = ['A', 'B', 'C', 'D', 'E']
    expect(roundRobin(t, 3, false).length).toBe(10)
    expect(roundRobin(t, 3, true).length).toBe(20)
    for (const team of t) expect(roundRobin(t, 3, false).filter((s) => s.a === team || s.b === team).length).toBe(4)
    const rounds = roundRobin(t, 3, false)
    for (let r = 1; r <= 5; r++) { const who = rounds.filter((s) => s.round === r).flatMap((s) => [s.a, s.b]); expect(new Set(who).size).toBe(who.length) }
  })
  it('groups are balanced snake deals', () => {
    const g = dealGroups([...LCK_IDS], 2)
    expect(g.map((x) => x.length)).toEqual([5, 5])
    expect(new Set(g.flat()).size).toBe(10)
    const avg = (x: string[]) => x.reduce((a, t) => a + strength(t), 0) / x.length
    expect(Math.abs(avg(g[0]) - avg(g[1]))).toBeLessThan(3)
  })
})

describe('the year', () => {
  const { y, order } = playYear(11)
  it('runs every competition in the calendar order and ends at the stove league', () => {
    expect(order).toEqual(['cup', 'firststand', 'regular1', 'roadmsi', 'roadewc', 'msi', 'ewc', 'kespa', 'regular2', 'playoffs', 'worlds'])
    expect(isStove(y)).toBe(true)
    expect(y.events.filter((e) => e.status === 'done').length).toBe(11)
    for (const s of allSeries(y)) { expect(s.winner).toBeTruthy(); expect(s.a).not.toBe(s.b) }
    expect(new Set(allSeries(y).map((s) => s.id)).size).toBe(allSeries(y).length)
  })
  it('follows the qualification rules', () => {
    const e = (id: string) => y.events.find((x) => x.id === id)!
    const cup = e('cup').result!
    expect(e('firststand').teams.slice(0, 2)).toEqual([cup.champion, cup.runnerUp])
    expect(e('firststand').teams.length).toBe(2 + INTL_FIELD.firststand.length)
    const rm = e('roadmsi').result!
    expect(e('msi').teams.slice(0, 2)).toEqual([rm.champion, rm.runnerUp])
    const lckAt = (id: string) => e(id).teams.filter(isLck)
    expect(lckAt('ewc')).toContain('GEN')
    expect(lckAt('ewc')).toContain(rm.champion)
    expect(lckAt('ewc').length).toBeGreaterThanOrEqual(4)
    expect(new Set(lckAt('ewc')).size).toBe(lckAt('ewc').length)
    const po = e('playoffs').result!
    const worlds = lckAt('worlds')
    expect(worlds.slice(0, 3)).toEqual(po.placements.slice(0, 3))
    expect(worlds.length).toBe(isLck(e('msi').result!.champion) ? 4 : 3)
    expect(e('roadmsi').teams.length).toBe(6)
    expect(e('playoffs').series.length).toBe(10)
  })
  it('is deterministic for a seed and different across seeds', () => {
    const again = playYear(11).y
    expect(again.events.map((x) => x.result?.champion)).toEqual(y.events.map((x) => x.result?.champion))
    const other = playYear(12).y
    expect(other.events.map((x) => x.result?.champion)).not.toEqual(y.events.map((x) => x.result?.champion))
  })
  it('only the stove league is left and nothing is playable', () => {
    expect(playableToday(y).length).toBe(0)
    expect(TEAMS.length).toBe(10)
  })
})

describe('across seeds', () => {
  it('the extra Worlds seed appears exactly when an LCK club wins MSI', () => {
    let extra = 0, none = 0
    for (let s = 1; s <= 12; s++) {
      const { y } = playYear(s, s % 2 ? 'GEN' : null)
      const e = (id: string) => y.events.find((x) => x.id === id)!
      const lck = e('worlds').teams.filter(isLck).length
      if (isLck(e('msi').result!.champion)) { expect(lck).toBe(4); extra++ } else { expect(lck).toBe(3); none++ }
      if (s % 2 === 0) expect(e('ewc').teams.filter(isLck).length).toBeGreaterThanOrEqual(4)
    }
    expect(extra + none).toBe(12)
  })
})
