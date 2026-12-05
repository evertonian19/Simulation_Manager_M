// Real team-level game shape from gol.gg team statistics (first blood %, first tower %, dragons, grubs, herald %, plates, GD@15, tower diff @15 ...), per season.
// Output: src/data/gameTimeline.json. Run: npm run sync-timeline
//   lck / world   games-weighted league averages (LCK teams only / every team with at least 15 games in the season's tracked tournaments)
//   teams         per LCK team: the same measures, used for each team's early-game tendencies and for calibrating the sim's objective counts
// Pages are fetched one at a time with the project's own User-Agent (scripts/data/util.ts getText) and cached on disk.
import { writeFileSync } from 'node:fs'
import { getText, cached } from './util'
import { teamId } from './team-draft'

const SEASONS: Record<string, string> = { S14: '2024', S15: '2025', S16: '2026' }
const url = (season: string) => `https://gol.gg/teams/list/season-${season}/split-ALL/tournament-ALL/`
const strip = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
const num = (s: string | undefined) => { const v = parseFloat(String(s ?? '').replace('%', '')); return Number.isFinite(v) ? v : NaN }
const mins = (s: string) => { const [m, sec] = s.split(':').map(Number); return m + (sec || 0) / 60 }
const r2 = (n: number) => Math.round(n * 100) / 100

/** Rows of the team table as {column: value}. Data rows carry one cell fewer than the header (the last column, WC%, is not shown), so columns are matched by position. */
export async function teamRows(season: string): Promise<Record<string, string>[]> {
  const html = await cached(`gol-teams|${season}|ALL`, () => getText(url(season)))
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => strip(c[1])))
  const hi = rows.findIndex((r) => r[0] === 'Name' && r.includes('FB%'))
  if (hi < 0) throw new Error('team table not found')
  const head = rows[hi]
  return rows.slice(hi + 1).filter((r) => r.length >= head.length - 1 && r.length <= head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])))
}

interface Stat { games: number; dur: number; kills: number; towers: number; fb: number; ft: number; dragons: number; dragonShare: number; grubs: number; herald: number; dra15: number; td15: number; gd15: number; plates: number; barons: number; baronShare: number; csm: number }
const parse = (r: Record<string, string>): Stat => ({
  games: num(r.Games), dur: mins(r['Game duration'] ?? '0:00'), kills: num(r['Kills / game']), towers: num(r['Towers killed']), fb: num(r['FB%']), ft: num(r['FT%']),
  dragons: num(r.DRAPG), dragonShare: num(r['DRA%']), grubs: num(r.VGPG), herald: num(r['HER%']), dra15: num(r['DRA@15']), td15: num(r['TD@15']), gd15: num(r['GD@15']),
  plates: num(r.PPG), barons: num(r.NASHPG), baronShare: num(r['NASH%']), csm: num(r.CSM),
})
/** Games-weighted mean of every measure over the rows (missing values - e.g. no first tower - are skipped per measure). */
function pool(rows: Stat[]): Record<keyof Stat, number> {
  const keys = Object.keys(rows[0]) as (keyof Stat)[]
  const out = {} as Record<keyof Stat, number>
  for (const k of keys) {
    let w = 0, s = 0
    for (const r of rows) if (Number.isFinite(r[k])) { w += r.games; s += r[k] * r.games }
    out[k] = k === 'games' ? rows.reduce((a, r) => a + r.games, 0) / 2 : r2(w ? s / w : 0) // every game appears once per team
  }
  return out
}

async function main() {
  const out: Record<string, unknown> = { source: 'gol.gg team statistics, all tracked tournaments per season' }
  for (const [code, year] of Object.entries(SEASONS)) {
    const rows = (await teamRows(code)).filter((r) => num(r.Games) >= 15)
    const lckRows = rows.filter((r) => r.Region === 'KR' && teamId(r.Name) && !/Challengers|Academy|Youth|Global/i.test(r.Name)) // main rosters only (the aliases also match the academy teams)
    const teams: Record<string, Stat> = {}
    for (const r of lckRows) teams[teamId(r.Name)!] = Object.fromEntries(Object.entries(parse(r)).map(([k, v]) => [k, Number.isFinite(v) ? r2(v) : 0])) as unknown as Stat
    out[year] = { lck: pool(lckRows.map(parse)), world: pool(rows.map(parse)), teams }
    console.log(year, 'teams', rows.length, 'LCK', lckRows.length, JSON.stringify((out[year] as { lck: unknown }).lck))
  }
  writeFileSync('src/data/gameTimeline.json', JSON.stringify(out))
}
if (process.argv[1]?.endsWith('gol-teams.ts')) main().catch((e) => { console.error(e); process.exit(1) })
