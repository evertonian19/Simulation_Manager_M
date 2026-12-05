// npm run sync-intl: real non-LCK teams and starters from the international events of 2026 (First Stand, MSI, Worlds), rated with the same
// per-game model as the LCK players. Runs from the cached game rows (no network needed once `sync-data` has fetched them).
import { readFileSync, writeFileSync } from 'node:fs'
import { leagueGames } from './games'
import { GAME_RATING_PARAMS, asOfDate, attrsOf, findRating, ovrOf, rate, type PG } from './ratings'
import type { Pos } from './derive'

/** Leaguepedia team name -> game id, display name, region, colour. Teams that appeared at the 2026 events but are not listed here make the script fail. */
export const FOREIGN: Record<string, { id: string; name: string; short: string; region: 'LPL' | 'LEC' | 'LCP' | 'LTA'; color: string }> = {
  'Bilibili Gaming': { id: 'BLG', name: 'Bilibili Gaming', short: 'BLG', region: 'LPL', color: '#5ad1f0' },
  'JD Gaming': { id: 'JDG', name: 'JD Gaming', short: 'JDG', region: 'LPL', color: '#c8102e' },
  'Top Esports': { id: 'TES', name: 'Top Esports', short: 'TES', region: 'LPL', color: '#e60012' },
  'Invictus Gaming': { id: 'IG', name: 'Invictus Gaming', short: 'IG', region: 'LPL', color: '#4a5d7a' },
  "Anyone's Legend": { id: 'AL', name: "Anyone's Legend", short: 'AL', region: 'LPL', color: '#f4b400' },
  'G2 Esports': { id: 'G2', name: 'G2 Esports', short: 'G2', region: 'LEC', color: '#f0423c' },
  'Karmine Corp': { id: 'KC', name: 'Karmine Corp', short: 'KC', region: 'LEC', color: '#00a2ff' },
  'Movistar KOI': { id: 'MKOI', name: 'Movistar KOI', short: 'MKOI', region: 'LEC', color: '#6e2c91' },
  'LØS': { id: 'LOS', name: 'LØS', short: 'LØS', region: 'LEC', color: '#ff6a13' },
  'Team Secret Whales': { id: 'TSW', name: 'Team Secret Whales', short: 'TSW', region: 'LCP', color: '#1e90ff' },
  'Deep Cross Gaming': { id: 'DCG', name: 'Deep Cross Gaming', short: 'DCG', region: 'LCP', color: '#00b894' },
  'CTBC Flying Oyster': { id: 'CFO', name: 'CTBC Flying Oyster', short: 'CFO', region: 'LCP', color: '#d4a017' },
  'MVK Esports': { id: 'MVK', name: 'MVK Esports', short: 'MVK', region: 'LCP', color: '#e8472b' },
  'Team Liquid': { id: 'TL', name: 'Team Liquid', short: 'TL', region: 'LTA', color: '#0a3d91' },
  Cloud9: { id: 'C9', name: 'Cloud9', short: 'C9', region: 'LTA', color: '#2fa8e0' },
  'LYON (2024 American Team)': { id: 'LYON', name: 'LYON', short: 'LYON', region: 'LTA', color: '#7a3cff' },
  LOUD: { id: 'LOUD', name: 'LOUD', short: 'LOUD', region: 'LTA', color: '#2ecc40' },
  FURIA: { id: 'FURIA', name: 'FURIA', short: 'FURIA', region: 'LTA', color: '#9aa0a6' },
}
const LCK_NAMES = new Set(['T1', 'Gen.G', 'Hanwha Life Esports', 'KT Rolster', 'Dplus Kia', 'DN SOOPers', 'Nongshim RedForce', 'BNK FEARX', 'DRX', 'HANJIN BRION', 'Kiwoom DRX', 'DN Freecs'])
const NOT_FIRST_TEAM = /Academy|Challengers|Junior|Youth|Young Team|Challenger|Xi Lai|SillySilly|Saigon|Arneb|FENNEL/
const EVENT_OF = (page: string) => (page.includes('First Stand') ? 'firststand' : page.includes('Mid-Season') ? 'msi' : page.includes('World Championship') ? 'worlds' : null)
const baseName = (s: string) => s.replace(/\s*\(.*\)\s*$/, '').trim()
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const ROLES: Pos[] = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']

export function buildIntl(pg: PG[]) {
  const asOf = asOfDate(pg)
  const ratings = rate(pg, asOf, GAME_RATING_PARAMS)
  const rows = pg.filter((g) => g.date.startsWith('2026') && EVENT_OF(g.page))
  const unknown = new Set(rows.map((g) => g.team).filter((t) => !FOREIGN[t] && !LCK_NAMES.has(t) && !NOT_FIRST_TEAM.test(t)))
  if (unknown.size) throw new Error(`unmapped teams at 2026 international events: ${[...unknown].join(', ')}`)

  // role -> champion pool: the most played champions of that role among the LCK starters (same generic pool the data script gives unknown players)
  const lck = JSON.parse(readFileSync('src/data/players.json', 'utf8')).players as { role: Pos; poolStats: Record<string, { games: number }> }[]
  const topPool = (role: Pos) => {
    const c: Record<string, number> = {}
    for (const p of lck.filter((x) => x.role === role)) for (const [k, e] of Object.entries(p.poolStats)) c[k] = (c[k] ?? 0) + e.games
    return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k)
  }

  const events: Record<'firststand' | 'msi' | 'worlds', string[]> = { firststand: [], msi: [], worlds: [] }
  const teams: unknown[] = [], players: unknown[] = []
  for (const [name, t] of Object.entries(FOREIGN)) {
    const mine = rows.filter((g) => g.team === name)
    if (!mine.length) continue
    for (const g of mine) { const e = EVENT_OF(g.page) as keyof typeof events; if (!events[e].includes(t.id)) events[e].push(t.id) }
    const ids: string[] = []
    for (const role of ROLES) {
      // the starter of a role: the player with the most recent-weighted games for the team at 2026 events
      const w = new Map<string, number>()
      for (const g of mine.filter((x) => x.role === role)) w.set(g.link, (w.get(g.link) ?? 0) + 1 + Date.parse(g.date.replace(' ', 'T') + 'Z') / 1e13)
      const link = [...w].sort((a, b) => b[1] - a[1])[0]?.[0]
      if (!link) throw new Error(`${name} has no ${role} at the 2026 events`)
      const all = pg.filter((g) => g.role === role && baseName(g.link).toLowerCase() === baseName(link).toLowerCase())
      const r = findRating(ratings, link, role)
      if (!r) throw new Error(`no rating for ${link} (${role})`)
      const games = all.length
      const pen = games < 80 ? Math.round(4 * (1 - games / 80)) : 0
      const a = attrsOf(r)
      const attrs = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Math.max(40, v - pen)]))
      const overall = Math.max(40, ovrOf(r.z) - pen)
      const id = `${t.id}-${role}`
      ids.push(id)
      players.push({
        id, ign: baseName(link), team: t.id, role, overall, attrs,
        pool: Object.fromEntries(topPool(role).map((c) => [c, clamp(overall - 8, 40, 90)])), poolStats: {}, stats: null, sampleSize: games,
        form: 50, confirmed: true, rosterSource: '2026 international events', placeholder: false, noRecord: false, statsSeason: 'S16', clShare: 0,
        lpPage: link, golId: null, region: t.region,
      })
    }
    teams.push({ id: t.id, name: t.name, short: t.short, color: t.color, region: t.region, roster: ids })
  }
  return { teams, players, events, asOf }
}

if (process.argv[1]?.endsWith('intl.ts')) {
  const out = buildIntl(await leagueGames())
  writeFileSync('src/data/intl.json', JSON.stringify({ teams: out.teams, players: out.players, events: out.events }, null, 1) + '\n')
  console.log(`wrote ${out.teams.length} teams, ${out.players.length} players (ratings as of ${out.asOf})`)
  console.log(out.events)
  for (const t of out.teams as { id: string; roster: string[] }[]) console.log(t.id.padEnd(6), (out.players as { team: string; ign: string; overall: number; sampleSize: number }[]).filter((p) => p.team === t.id).map((p) => `${p.ign}(${p.overall},${p.sampleSize})`).join(' '))
}
