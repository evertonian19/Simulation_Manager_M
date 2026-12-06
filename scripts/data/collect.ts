import { readFileSync } from 'node:fs'
import { buildRoster, pickSeason, SEASONS, SEASON_YEAR, type Raw } from './derive'
import { leagueGames } from './games'
import { behaviorRows } from './behavior'
import { champNameToId, golChamps, golRows, lpAnnounced, lpChanges, lpGames, lpPlayers, LP_ROLE, LP_TEAM } from './sources'

export async function collect(): Promise<Raw> {
  const version = JSON.parse(readFileSync('src/data/champions.json', 'utf8')).version as string
  const [champId, listed, changes, s16, announced] = await Promise.all([champNameToId(version), lpPlayers(), lpChanges(), golRows('S16'), lpAnnounced()])
  // announced players replace the wiki's stale entries (same page, or the old holder of that team and role)
  const taken = new Set(announced.map((a) => `${a.team}|${a.role}`))
  const players = [...listed.filter((p) => !announced.some((a) => a.page === p.page) && !(taken.has(`${p.team}|${p.role}`))), ...announced]
  // games for every plausible starter (all non-retired players listed on a roster team), used for roster tie-breaks and cross-checks
  const teams = new Set(Object.values(LP_TEAM))
  const cands = players.filter((p) => teams.has(p.team) && p.retired !== '1' && p.role in LP_ROLE)
  const games: Raw['games'] = {}
  for (const p of cands) { games[p.page] = await lpGames(p.page); console.log(`  ${p.id.padEnd(10)} ${String(games[p.page].length).padStart(4)} LP games`) }
  const raw: Raw = { champId, lpPlayers: players, changes, games, gol: { S16: s16 }, champs: {} }

  // starters without a usable 2026 record fall back to their latest earlier season
  const slots = buildRoster(raw).filter((s) => s.lp)
  const lacking = slots.filter((s) => !pickSeason(s, raw))
  for (const season of SEASONS.slice(1)) {
    if (!slots.some((s) => !pickSeason(s, raw))) break
    raw.gol[season] = await golRows(season)
    for (const s of slots) if (pickSeason(s, raw)?.season === season) {
      const since = `${SEASON_YEAR[season]}-01-01`
      raw.games[s.lp!.page] = await lpGames(s.lp!.page, since, `${SEASON_YEAR[season] + 1}-01-01`)
      console.log(`  fallback ${s.lp!.id}: ${season}`)
    }
  }
  void lacking
  for (const s of slots) {
    const pick = pickSeason(s, raw)
    if (pick) raw.champs[`${pick.season}:${pick.row.id}`] = await golChamps(pick.row.id, pick.season)
  }
  raw.pg = await leagueGames()
  raw.behavior = await behaviorRows()
  return raw
}

