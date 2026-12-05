import { describe, expect, it } from 'vitest'
import { PATCHES, TEAMS } from '../src/data'
import { buildPlayoffs, buildRegularSchedule, champion, playableNow, resolvePlayoffs, standings, type Series } from '../src/engine/league'
import { simulateAutoSeries } from '../src/engine/series'

const ids = TEAMS.map((t) => t.id)

describe('league', () => {
  it('schedule is a balanced double round robin', () => {
    const s = buildRegularSchedule(ids, 3)
    expect(s).toHaveLength(90)
    for (const t of ids) {
      expect(s.filter((x) => x.a === t || x.b === t)).toHaveLength(18)
      for (let r = 1; r <= 18; r++) expect(s.filter((x) => x.round === r && (x.a === t || x.b === t))).toHaveLength(1)
    }
    for (const a of ids) for (const b of ids) if (a < b) expect(s.filter((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))).toHaveLength(2)
  })
  it('series ends at 2 wins (Bo3) and uses fearless (no repeated champions)', () => {
    const g = simulateAutoSeries('T1', 'GEN', 3, PATCHES[0], 99)
    expect(g.length).toBeGreaterThanOrEqual(2)
    expect(g.length).toBeLessThanOrEqual(3)
    const picked = g.flatMap((x) => [...x.picks.blue, ...x.picks.red])
    expect(new Set(picked).size).toBe(picked.length)
  })
  it('standings sort by series wins', () => {
    const s = buildRegularSchedule(ids, 1).slice(0, 5)
    for (const x of s) { x.games = simulateAutoSeries(x.a!, x.b!, 3, PATCHES[0], 7); x.winner = x.games.filter((g) => g.winner === x.a).length === 2 ? x.a! : x.b! }
    const rows = standings(s, ids)
    expect(rows.reduce((a, r) => a + r.w, 0)).toBe(5)
    expect(rows[0].w).toBeGreaterThanOrEqual(rows[9].w)
  })
  it('playoff bracket resolves to a champion', () => {
    const seeds = ids.slice(0, 6)
    let list: Series[] = buildPlayoffs(seeds)
    let guard = 0
    while (!champion(list) && guard++ < 30) {
      const now = playableNow(list)
      expect(now.length).toBeGreaterThan(0)
      for (const m of now) {
        const idx = list.findIndex((x) => x.id === m.id)
        const games = simulateAutoSeries(m.a!, m.b!, 5, PATCHES[0], guard * 13 + idx)
        const wa = games.filter((g) => g.winner === m.a).length
        list[idx] = { ...m, games, winner: wa >= 3 ? m.a! : m.b! }
      }
      list = resolvePlayoffs(list, seeds)
    }
    expect(champion(list)).toBeTruthy()
  }, 120000)
})
