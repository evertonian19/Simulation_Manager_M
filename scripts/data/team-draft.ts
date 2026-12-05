// Per-team draft habits from real LCK games (Leaguepedia PicksAndBansS7, 2025-26): which champions a team picks, opens with and bans.
// Output: src/data/teamDraft.json { teamId: { games, pick, first, ban } } (champion -> share of that team's games). Run: npm run sync-team-draft
import { writeFileSync } from 'node:fs'
import { cargo } from './util'
import { champNameToId } from './sources'
import championsJson from '../../src/data/champions.json'

/** Leaguepedia team names (any recent spelling) -> our team ids. */
export const TEAM_ALIASES: [RegExp, string][] = [
  [/^T1$/i, 'T1'], [/gen\.?g/i, 'GEN'], [/hanwha/i, 'HLE'], [/^kt\b|kt rolster/i, 'KT'], [/dplus|damwon|dk$/i, 'DK'], [/nongshim/i, 'NS'],
  [/bnk|fearx|liiv/i, 'BNK'], [/dn |soopers|freecs/i, 'DNS'], [/drx/i, "DRX"], [/brion|brion|oksavings|hanjin/i, 'BRO'],
]
export const teamId = (name: string): string | null => TEAM_ALIASES.find(([re]) => re.test(name))?.[1] ?? null

async function main() {
  const ids = await champNameToId(championsJson.version)
  const side = (t: string) => [1, 2, 3, 4, 5].flatMap((k) => [`${t}Pick${k}=${t}P${k}`, `${t}Ban${k}=${t}B${k}`])
  const rows = await cargo('PicksAndBansS7', ['Team1=t1', 'Team2=t2', ...side('Team1'), ...side('Team2'), 'OverviewPage=op'].join(','),
    '(OverviewPage LIKE "LCK/2025%" OR OverviewPage LIKE "LCK/2026%")')
  const acc: Record<string, { games: number; pick: Record<string, number>; first: Record<string, number>; ban: Record<string, number> }> = {}
  const unknown = new Set<string>()
  for (const r of rows) {
    for (const t of [1, 2] as const) {
      const id = teamId(r[`t${t}`] ?? '')
      if (!id) { if (r[`t${t}`]) unknown.add(r[`t${t}`]); continue }
      const a = (acc[id] ??= { games: 0, pick: {}, first: {}, ban: {} })
      a.games++
      for (let k = 1; k <= 5; k++) {
        const p = ids[r[`Team${t}P${k}`]], b = ids[r[`Team${t}B${k}`]]
        if (p) a.pick[p] = (a.pick[p] ?? 0) + 1
        if (b && k <= 3) a.ban[b] = (a.ban[b] ?? 0) + 1 // first-rotation bans
      }
      const f = ids[r[`Team${t}P1`]] // the champion the team opens its picks with (B1 or R1)
      if (f) a.first[f] = (a.first[f] ?? 0) + 1
    }
  }
  const share = (m: Record<string, number>, n: number) => Object.fromEntries(Object.entries(m).filter(([, v]) => v >= 2).map(([k, v]) => [k, +(v / n).toFixed(3)]))
  const out = Object.fromEntries(Object.entries(acc).map(([id, a]) => [id, { games: a.games, pick: share(a.pick, a.games), first: share(a.first, a.games), ban: share(a.ban, a.games) }]))
  writeFileSync('src/data/teamDraft.json', JSON.stringify(out))
  for (const [id, a] of Object.entries(out)) console.log(id.padEnd(4), a.games, 'top picks', Object.entries(a.pick).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(', '))
  console.log('unmapped team names', [...unknown])
}
if (process.argv[1]?.endsWith('team-draft.ts')) main().catch((e) => { console.error(e); process.exit(1) })
