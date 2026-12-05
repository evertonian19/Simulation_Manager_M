// Multi-year draft corpus (Leaguepedia PicksAndBansS7 joined to ScoreboardGames and ScoreboardPlayers by GameId), shared by the draft scripts.
// Major leagues and internationals 2022-26. Every Cargo query runs one at a time and is cached on disk (scripts/data/util.ts), so reruns are free.
// Old seasons are used for *behaviour* (how teams respond to each other); recency weights keep champion strength tied to the current patches.
import { cargo } from './util'
import { champNameToId } from './sources'
import { teamId } from './team-draft'
import championsJson from '../../src/data/champions.json'

export const ROLE: Record<string, string> = { Top: 'TOP', Jungle: 'JGL', Mid: 'MID', Bot: 'ADC', Support: 'SUP' }
export const ROLES = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
/** Draft slot of a team's k-th pick (k = 0..4): Team1 = first-pick team. Order B1 R1 R2 B2 B3 R3 R4 B4 B5 R5. */
export const PICK_SLOT = { 1: [0, 3, 4, 7, 8], 2: [1, 2, 5, 6, 9] } as const
/** Ban slot order: B1 R1 B2 R2 B3 R3 (first rotation), then R4 B4 R5 B5. */
export const BAN_SLOT = { 1: [0, 2, 4, 7, 9], 2: [1, 3, 5, 6, 8] } as const
export const YEARS = [2022, 2023, 2024, 2025, 2026]

const MAJOR = ['LCK', 'LPL', 'LEC', 'LCS', 'LTA%', 'LCP', 'PCS', 'VCS', 'CBLOL', 'LJL', 'LLA']
const INTL = ['%World Championship%', '%Mid-Season Invitational%', '%First Stand%', '%Asia Masters%', '%Esports World Cup%']
export const whereYear = (y: number, col = 'OverviewPage') =>
  `(${[...MAJOR.map((l) => `${col} LIKE "${l}/${y}%"`), ...MAJOR.slice(0, 0), ...INTL.map((p) => `(${col} LIKE "${p}" AND ${col} LIKE "%${y}%")`)].join(' OR ')})`

/** How much a game counts for champion strength: recent seasons and the LCK weigh most. */
export function weight(page: string): number {
  const y = +(page.match(/20\d\d/)?.[0] ?? 0)
  const rec = ({ 2026: 1, 2025: 0.8, 2024: 0.5, 2023: 0.3, 2022: 0.2 } as Record<number, number>)[y] ?? 0
  const region = /World Championship|Mid-Season|First Stand|Asia Masters|Esports World Cup/.test(page) || page.startsWith('LCK/') ? 1 : page.startsWith('LPL/') ? 0.8 : 0.6
  return rec * region
}

export interface CTeam { id: string | null; name: string; won: boolean; picks: { c: string; role: string; slot: number }[]; bans: { c: string; slot: number }[]; players: Record<string, string> }
export interface CGame {
  gid: string; page: string; year: number; date: string; sw: boolean; firstWon: boolean; w: number
  teams: [CTeam, CTeam]
  min: number; k: [number, number]; towers: [number, number]; dragons: [number, number]; barons: [number, number]; heralds: [number, number]; gold: [number, number]
}

export async function loadCorpus(): Promise<CGame[]> {
  const ids = await champNameToId(championsJson.version)
  const f = ['GameId=gid', 'Team1=t1', 'Team2=t2', 'Winner=win', 'SwitchedSides=sw', 'OverviewPage=op',
    ...['Team1', 'Team2'].flatMap((t) => [1, 2, 3, 4, 5].flatMap((k) => [`${t}Pick${k}=${t}P${k}`, `${t}Role${k}=${t}R${k}`, `${t}Ban${k}=${t}B${k}`]))]
  const sgF = ['GameId=gid', 'Gamelength_Number=min', 'Team1Kills=k1', 'Team2Kills=k2', 'Team1Towers=t1', 'Team2Towers=t2', 'Team1Dragons=d1', 'Team2Dragons=d2',
    'Team1Barons=b1', 'Team2Barons=b2', 'Team1RiftHeralds=h1', 'Team2RiftHeralds=h2', 'Team1Gold=g1', 'Team2Gold=g2', 'DateTime_UTC=dt']
  const out: CGame[] = []
  for (const y of YEARS) {
    const drafts = await cargo('PicksAndBansS7', f.join(','), whereYear(y))
    const sg = new Map((await cargo('ScoreboardGames=SG', sgF.map((x) => `SG.${x}`).join(','), whereYear(y, 'SG.OverviewPage'))).map((g) => [g.gid, g]))
    const sp = await cargo('ScoreboardPlayers=SP', 'SP.GameId=gid,SP.Name=name,SP.Role=role,SP.Team=team', whereYear(y, 'SP.OverviewPage'))
    const players = new Map<string, Record<string, Record<string, string>>>() // gid -> team -> role -> player
    for (const r of sp) {
      const g = players.get(r.gid) ?? {}; (g[r.team] ??= {})[ROLE[r.role] ?? r.role] = r.name; players.set(r.gid, g)
    }
    let kept = 0
    for (const r of drafts) {
      const win = r.win === '1' ? 1 : r.win === '2' ? 2 : 0
      const s = sg.get(r.gid)
      if (!win || !s) continue
      const teams = [1, 2].map((t) => ({
        id: teamId(r[`t${t}`] ?? ''), name: r[`t${t}`] ?? '', won: win === t,
        picks: [1, 2, 3, 4, 5].map((k) => ({ c: ids[r[`Team${t}P${k}`]] ?? '', role: ROLE[r[`Team${t}R${k}`]] ?? '', slot: PICK_SLOT[t as 1 | 2][k - 1] })),
        bans: [1, 2, 3, 4, 5].map((k) => ({ c: ids[r[`Team${t}B${k}`]] ?? '', slot: BAN_SLOT[t as 1 | 2][k - 1] })).filter((b) => b.c),
        players: players.get(r.gid)?.[r[`t${t}`] ?? ''] ?? {},
      })) as [CTeam, CTeam]
      if (teams.some((t) => t.picks.some((p) => !p.c || !p.role)) || teams.some((t) => new Set(t.picks.map((p) => p.role)).size !== 5)) continue
      const n = (v: string) => +v || 0
      out.push({
        gid: r.gid, page: r.op ?? '', year: y, date: s.dt ?? '', sw: r.sw === '1', firstWon: win === 1, w: weight(r.op ?? ''), teams,
        min: n(s.min), k: [n(s.k1), n(s.k2)], towers: [n(s.t1), n(s.t2)], dragons: [n(s.d1), n(s.d2)], barons: [n(s.b1), n(s.b2)], heralds: [n(s.h1), n(s.h2)], gold: [n(s.g1), n(s.g2)],
      })
      kept++
    }
    console.log(`${y}: ${drafts.length} drafts, ${sg.size} scoreboard games, ${sp.length} player rows → ${kept} clean`)
  }
  return out
}

if (process.argv[1]?.endsWith('draft-corpus.ts')) {
  loadCorpus().then((c) => {
    const by: Record<string, number> = {}
    for (const g of c) by[g.page.split('/')[0]] = (by[g.page.split('/')[0]] ?? 0) + 1
    console.log('corpus', c.length, 'games', JSON.stringify(by))
  })
}
