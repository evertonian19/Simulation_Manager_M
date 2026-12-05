// Eccentricity (기행) from what players really did: how often a player deviates from what everyone else does on the same champion.
// Four measured habits, each a share of the player's games, compared with the league-wide behaviour on the same champion (or role):
//   spells   - summoner spell pair that is not the champion's usual pair
//   keystone - keystone rune that is not the champion's usual keystone
//   items    - share of final items that fewer than 8% of games on that champion finish with
//   pick     - champion that fewer than 2% of the role's picks use
// Each habit is z-scored across players with enough games, shrunk toward the mean for small samples (n/(n+k)), then averaged.
import { LP_ROLE } from './sources'
import type { PG } from './ratings'

export interface BRow { gameId: string; link: string; role: string; champ: string; spells: string; keystone: string; items: string; date: string }

export const MIN_GAMES = 15
const K = 30
const HABITS = ['spells', 'keystone', 'items', 'pick'] as const
export type Habit = (typeof HABITS)[number]
export interface Ecc { link: string; role: string; games: number; habit: Record<Habit, number>; z: Record<Habit, number>; score: number; eccentricity: number }

const norm = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const sdOf = (xs: number[], m = mean(xs)) => Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const spellKey = (s: string) => norm(s).sort().join('+')
const keyOfPlayer = (link: string, role: string) => `${link.replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase()}|${role}`

/** Map a standardised eccentricity score (z across players, mean 0) onto the game's 1-95 scale: the typical player is conventional (about 24), two sigma out is a wildcard (about 60). */
export const eccOfScore = (z: number) => clamp(Math.round(24 + 18 * z), 2, 95)

export function eccentricity(rows: BRow[]): Map<string, Ecc> {
  const valid = rows.filter((r) => r.champ && r.spells && r.items && LP_ROLE[r.role]).map((r) => ({ ...r, role: LP_ROLE[r.role] as string }))
  // league-wide behaviour per champion (and per role for picks)
  const byChamp = new Map<string, { n: number; spells: Map<string, number>; keys: Map<string, number>; items: Map<string, number> }>()
  const rolePicks = new Map<string, { n: number; champ: Map<string, number> }>()
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1)
  for (const r of valid) {
    const c = byChamp.get(r.champ) ?? { n: 0, spells: new Map(), keys: new Map(), items: new Map() }
    c.n++; bump(c.spells, spellKey(r.spells)); if (r.keystone) bump(c.keys, r.keystone)
    for (const it of new Set(norm(r.items))) bump(c.items, it)
    byChamp.set(r.champ, c)
    const rp = rolePicks.get(r.role) ?? { n: 0, champ: new Map() }
    rp.n++; bump(rp.champ, r.champ); rolePicks.set(r.role, rp)
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const per = new Map<string, { link: string; role: string; n: number; sum: Record<Habit, number> }>()
  for (const r of valid) {
    const c = byChamp.get(r.champ)!, rp = rolePicks.get(r.role)!
    const enough = c.n >= 10 // champions with little data cannot define "usual"
    const items = [...new Set(norm(r.items))]
    const h: Record<Habit, number> = {
      spells: enough && spellKey(r.spells) !== top(c.spells) ? 1 : 0,
      keystone: enough && r.keystone && r.keystone !== top(c.keys) ? 1 : 0,
      items: enough && items.length ? items.filter((it) => (c.items.get(it) ?? 0) / c.n < 0.08).length / items.length : 0,
      pick: (rp.champ.get(r.champ) ?? 0) / rp.n < 0.02 ? 1 : 0,
    }
    const key = keyOfPlayer(r.link, r.role)
    const e = per.get(key) ?? { link: r.link, role: r.role, n: 0, sum: { spells: 0, keystone: 0, items: 0, pick: 0 } }
    e.n++; for (const k of HABITS) e.sum[k] += h[k]
    per.set(key, e)
  }
  const players = [...per.entries()].filter(([, e]) => e.n >= MIN_GAMES)
  const mu = {} as Record<Habit, number>, sg = {} as Record<Habit, number>
  for (const k of HABITS) { const xs = players.map(([, e]) => e.sum[k] / e.n); mu[k] = mean(xs); sg[k] = sdOf(xs, mu[k]) }
  const out = new Map<string, Ecc>()
  for (const [key, e] of per) {
    const shrink = e.n / (e.n + K)
    const habit = Object.fromEntries(HABITS.map((k) => [k, e.sum[k] / e.n])) as Record<Habit, number>
    const z = Object.fromEntries(HABITS.map((k) => [k, ((habit[k] - mu[k]) / sg[k]) * shrink])) as Record<Habit, number>
    const score = mean(HABITS.map((k) => z[k]))
    out.set(key, { link: e.link, role: e.role, games: e.n, habit, z, score, eccentricity: 0 })
  }
  // the average of four habits is compressed, so the combined score is standardised across the players with enough games before it is put on the 1-95 scale
  const ref = [...out.values()].filter((e) => e.games >= MIN_GAMES).map((e) => e.score)
  const m = mean(ref), s = sdOf(ref, m)
  for (const e of out.values()) e.eccentricity = eccOfScore((e.score - m) / s)
  return out
}

/** Eccentricity of a player by Leaguepedia page (case/disambiguation tolerant); undefined when too few games were seen. */
export function findEcc(map: Map<string, Ecc>, link: string, role: string): Ecc | undefined {
  const e = map.get(keyOfPlayer(link, role))
  return e && e.games >= MIN_GAMES ? e : undefined
}
export type { PG }
