// League-wide per-game player rows (Leaguepedia ScoreboardPlayers + ScoreboardGames): LCK main division 2024-2026 and the international events.
// Challengers (LCK CL) is deliberately not included: ratings describe first-division level.
import { cargo } from './util'
import { LP_ROLE } from './sources'
import type { PG } from './ratings'

export const GAME_FROM = '2024-01-01'
const PAGES = ['LCK/2024%', 'LCK/2025%', 'LCK/2026%', '%World Championship%', '%Mid-Season Invitational%', '%First Stand%', '%Asia Masters%']
const where = (col: string) => `(${PAGES.map((p) => `${col} LIKE "${p}"`).join(' OR ')}) AND ${col.replace('OverviewPage', 'DateTime_UTC')} >= "${GAME_FROM}"`

export async function leagueGames(): Promise<PG[]> {
  const sp = await cargo('ScoreboardPlayers=SP',
    'SP.GameId=gameId,SP.Link=link,SP.Team=team,SP.Role=role,SP.PlayerWin=win,SP.Kills=k,SP.Deaths=d,SP.Assists=a,SP.Gold=gold,SP.CS=cs,SP.DamageToChampions=dmg,SP.VisionScore=vis,SP.DateTime_UTC=date,SP.OverviewPage=page',
    where('SP.OverviewPage'), { orderBy: 'SP.DateTime_UTC,SP.GameId,SP.Role,SP.Team' })
  const sg = await cargo('ScoreboardGames=SG', 'SG.GameId=gameId,SG.Gamelength_Number=min', where('SG.OverviewPage'), { orderBy: 'SG.DateTime_UTC,SG.GameId' })
  const minutes = new Map(sg.map((r) => [r.gameId, +r.min]))
  const byGame = new Map<string, typeof sp>()
  for (const r of sp) { const a = byGame.get(r.gameId) ?? []; a.push(r); byGame.set(r.gameId, a) }
  const out: PG[] = []
  for (const [gameId, rows] of byGame) {
    const min = minutes.get(gameId)
    const teams = [...new Set(rows.map((r) => r.team))]
    const ok = rows.length === 10 && teams.length === 2 && min && min > 10 && rows.every((r) => LP_ROLE[r.role]) &&
      teams.every((t) => new Set(rows.filter((r) => r.team === t).map((r) => r.role)).size === 5)
    if (!ok) continue
    const tot = (t: string, f: string) => rows.filter((r) => r.team === t).reduce((a, r) => a + +r[f], 0)
    for (const r of rows) {
      const opp = teams.find((t) => t !== r.team)!
      const o = rows.find((x) => x.team === opp && x.role === r.role)!
      out.push({
        gameId, date: r.date, page: r.page, link: r.link, team: r.team, role: LP_ROLE[r.role], win: r.win === 'Yes',
        k: +r.k, d: +r.d, a: +r.a, gold: +r.gold, cs: +r.cs, dmg: +r.dmg, vis: +r.vis, min: min!,
        tk: tot(r.team, 'k'), td: tot(opp, 'k'), tdmg: tot(r.team, 'dmg'), tgold: tot(r.team, 'gold'), ogold: +o.gold, ocs: +o.cs,
      })
    }
  }
  return out
}
