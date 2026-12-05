// Derives pro-draft statistics (priority, flex, lane counters, synergies) from Leaguepedia pick/ban records.
// Output: src/data/draftStats.json (derived numbers only). Run: npm run sync-draft
import { writeFileSync } from 'node:fs'
import { loadCorpus } from './draft-corpus'

const ROLES = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
const K = 20 // shrinkage: prior of K games at 50%

interface Acc { g: number; w: number; raw: number }
const bump = (m: Map<string, Acc>, key: string, wt: number, win: boolean) => {
  const a = m.get(key) ?? { g: 0, w: 0, raw: 0 }
  a.g += wt; a.w += win ? wt : 0; a.raw++
  m.set(key, a)
}
const edge = (a: Acc) => (a.w + K / 2) / (a.g + K) - 0.5

async function main() {
  // multi-year corpus (scripts/data/draft-corpus.ts): each game already carries its recency x region weight, so current patches and the LCK count most
  const corpus = await loadCorpus()
  const unknown = new Map<string, number>()

  const champ = new Map<string, { g: number; w: number; picks: number; bans: number; ban1: number; slot: number; roles: Record<string, number> }>()
  const get = (c: string) => { let v = champ.get(c); if (!v) { v = { g: 0, w: 0, picks: 0, bans: 0, ban1: 0, slot: 0, roles: {} }; champ.set(c, v) } return v }
  const lane = new Map<string, Acc>(), syn = new Map<string, Acc>()
  // roles follow the current pro seasons only (2025-26): champions change role over the years, and positions must match what pros play now
  const recent = new Map<string, Record<string, number>>()
  let games = 0, wsum = 0

  for (const g of corpus) {
    const wt = g.w, win = g.firstWon ? 1 : 2
    if (!wt) continue
    const teams = g.teams.map((t) => t.picks.map((p) => ({ c: p.c, role: p.role, slot: p.slot })))
    // champion priority (presence, bans, win rate, pick slot) is the current meta only; lane matchups and synergies use every season, weighted
    const wc = g.year >= 2025 ? wt : 0
    games++; wsum += wc
    for (const t of [1, 2]) {
      const won = win === t
      for (const b of g.teams[t - 1].bans) {
        const v = get(b.c); v.bans += wc; if (b.slot <= 5) v.ban1 += wc
      }
      for (const p of teams[t - 1]) {
        if (g.year >= 2025) { const r = recent.get(p.c) ?? {}; r[p.role] = (r[p.role] ?? 0) + wt; recent.set(p.c, r) }
        const v = get(p.c); v.g += wc; v.w += won ? wc : 0; v.picks += wc; v.slot += p.slot * wc; v.roles[p.role] = (v.roles[p.role] ?? 0) + wc
      }
      const ps = teams[t - 1]
      for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) bump(syn, [ps[i].c, ps[j].c].sort().join('|'), wt, won)
    }
    for (const role of ROLES) {
      const a = teams[0].find((p) => p.role === role)!, b = teams[1].find((p) => p.role === role)!
      bump(lane, `${role}|${a.c}|${b.c}`, wt, win === 1)
      bump(lane, `${role}|${b.c}|${a.c}`, wt, win === 2)
    }
  }

  const rolesOf = (c: string, all: Record<string, number>) => { const r = recent.get(c); return r && Object.values(r).reduce((a, b) => a + b, 0) >= 3 ? r : all }
  const champs: Record<string, unknown> = {}
  for (const [c, v] of [...champ].sort()) {
    const tot = v.picks || 1
    champs[c] = {
      pres: +((v.picks + v.bans) / wsum).toFixed(3), ban: +(v.bans / wsum).toFixed(3), ban1: +(v.ban1 / Math.max(0.01, v.bans)).toFixed(2),
      wr: +((v.w + K / 2) / (v.g + K)).toFixed(3), slot: +(v.slot / tot).toFixed(1), games: Math.round(v.picks), rgames: Math.round(Object.values(rolesOf(c, v.roles)).reduce((x, y) => x + y, 0)),
      roles: Object.fromEntries(Object.entries(rolesOf(c, v.roles)).map(([r, n]) => [r, +(n / Object.values(rolesOf(c, v.roles)).reduce((a, b) => a + b, 0)).toFixed(2)])),
    }
  }
  const laneOut: Record<string, Record<string, [number, number]>> = {}
  for (const [k, a] of lane) {
    if (a.raw < 3) continue
    const [role, x, y] = k.split('|')
    ;(laneOut[role] ??= {})[`${x}|${y}`] = [a.raw, +edge(a).toFixed(3)]
  }
  const synOut: Record<string, [number, number]> = {}
  for (const [k, a] of syn) if (a.raw >= 4) synOut[k] = [a.raw, +edge(a).toFixed(3)]

  writeFileSync('src/data/draftStats.json', JSON.stringify({ games, champs, lane: laneOut, syn: synOut }))
  const c = Object.entries(champs) as [string, { pres: number; games: number }][]
  console.log(`games ${games} (weight ${wsum.toFixed(0)}), champions ${c.length}, lane pairs ${Object.values(laneOut).reduce((a, m) => a + Object.keys(m).length, 0)}, synergy pairs ${Object.keys(synOut).length}`)
  console.log('unmapped names', JSON.stringify([...unknown]))
  console.log('top presence', c.sort((a, b) => b[1].pres - a[1].pres).slice(0, 12).map(([n, v]) => `${n} ${(v.pres * 100).toFixed(0)}%`).join(', '))
  const lanes = Object.entries(laneOut).flatMap(([r, m]) => Object.entries(m).map(([k, v]) => [r, k, v] as const)).filter((x) => x[2][0] >= 8).sort((a, b) => b[2][1] - a[2][1])
  console.log('top lane edges', lanes.slice(0, 8).map(([r, k, v]) => `${r} ${k.replace('|', ' > ')} n${v[0]} ${(v[1] * 100).toFixed(1)}`).join(' / '))
  const sy = Object.entries(synOut).filter((x) => x[1][0] >= 12).sort((a, b) => b[1][1] - a[1][1])
  console.log('top synergies', sy.slice(0, 8).map(([k, v]) => `${k.replace('|', '+')} n${v[0]} ${(v[1] * 100).toFixed(1)}`).join(' / '))
}
main().catch((e) => { console.error(e); process.exit(1) })
