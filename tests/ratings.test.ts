import { describe, expect, it } from 'vitest'
import { GAME_RATING_PARAMS, attrsOf, ovrOf, rate, keyOf, type PG } from '../scripts/data/ratings'
import { auditFile } from '../scripts/data/audit'
import playersJson from '../src/data/players.json'

// Synthetic league: 12 players in the TOP role, player i has an edge of (i - 5.5) gold/min and wins accordingly. Fully deterministic.
const N = 12, GAMES = 60
function league(): PG[] {
  const rows: PG[] = []
  let id = 0
  for (let g = 0; g < GAMES; g++) {
    // round-robin (circle method): everyone meets varied opponents, so a player's edge is his skill minus theirs
    const arr = [0, ...Array.from({ length: N - 1 }, (_, k) => 1 + ((k + g) % (N - 1)))]
    for (let j = 0; j < N / 2; j++) {
      const a = arr[j], b = arr[N - 1 - j], edge = (a - b) * 6 // gold difference per player-game
      const mk = (p: number, sign: number): PG => ({
        gameId: `g${id}`, date: `2026-0${1 + (g % 6)}-10 12:00:00`, page: 'LCK/2026 Season/Rounds', link: `P${p}`, team: `T${sign > 0 ? a : b}`, role: 'TOP', win: sign * edge > 0,
        k: 3 + (sign * edge > 0 ? 2 : 0), d: 2, a: 5, gold: 12000 + sign * edge * 20, cs: 300 + sign * edge, dmg: 18000 + sign * edge * 80, vis: 25,
        min: 32, tk: 15, td: 15, tdmg: 70000, tgold: 60000, ogold: 12000 - sign * edge * 20, ocs: 300 - sign * edge,
      })
      rows.push(mk(a, 1), mk(b, -1))
      id++
    }
  }
  return rows
}

describe('game-based ratings', () => {
  const pg = league()
  const r = rate(pg, '2027-01-01', GAME_RATING_PARAMS)
  const z = (p: number) => r.get(keyOf(`P${p}`, 'TOP'))!.z
  it('is deterministic', () => {
    const again = rate(pg, '2027-01-01', GAME_RATING_PARAMS)
    expect([...again.entries()].map(([k, v]) => [k, v.z])).toEqual([...r.entries()].map(([k, v]) => [k, v.z]))
  })
  it('orders players by their measured edge', () => {
    for (let p = 1; p < N; p++) expect(z(p)).toBeGreaterThan(z(p - 1))
  })
  it('uses only games before the as-of date', () => {
    const early = rate(pg, '2026-02-01', GAME_RATING_PARAMS)
    const e = early.get(keyOf('P11', 'TOP'))
    const full = r.get(keyOf('P11', 'TOP'))!
    expect(e === undefined || e.games < full.games).toBe(true)
  })
  it('shrinks small samples toward the role mean', () => {
    const lone: PG[] = pg.filter((g) => g.link === 'P11').slice(0, 3).map((g) => ({ ...g, gameId: `x${g.gameId}`, link: 'Rookie' }))
    const withRookie = rate([...pg, ...lone], '2027-01-01', GAME_RATING_PARAMS)
    const rookie = withRookie.get(keyOf('Rookie', 'TOP'))!
    expect(Math.abs(rookie.z)).toBeLessThan(Math.abs(withRookie.get(keyOf('P11', 'TOP'))!.z))
  })
  it('keeps overall and attributes in range and coherent', () => {
    for (const v of r.values()) {
      expect(ovrOf(v.z)).toBeGreaterThanOrEqual(45)
      expect(ovrOf(v.z)).toBeLessThanOrEqual(97)
      for (const a of Object.values(attrsOf(v))) { expect(a).toBeGreaterThanOrEqual(35); expect(a).toBeLessThanOrEqual(99) }
      const spread = Math.max(...Object.values(attrsOf(v))) - Math.min(...Object.values(attrsOf(v)))
      expect(spread).toBeLessThanOrEqual(26)
    }
  })
})

describe('shipped players.json', () => {
  const players = (playersJson as unknown as { players: Parameters<typeof auditFile>[0] }).players
  it('passes the file audit (spread, distribution, unknown players differ per team)', () => {
    const { fails } = auditFile(players)
    expect(fails).toEqual([])
  })
  it('gives unknown players of different teams different ratings', () => {
    const unknown = players.filter((p) => p.placeholder || p.noRecord)
    for (const role of ['TOP', 'JGL', 'MID', 'ADC', 'SUP']) {
      const o = unknown.filter((p) => p.role === role).map((p) => `${p.overall}|${Object.values(p.attrs).join(',')}`)
      expect(new Set(o).size).toBe(o.length)
    }
  })
})
