import { cargo, cached, getText } from './util'
import { sleep } from '../photos/types'

export const SEASON_START = '2026-01-01'
export const ROSTER_FROM = '2026-11-10'

/** game id (data/players.json team id) -> Leaguepedia team name */
export const LP_TEAM: Record<string, string> = {
  T1: 'T1', GEN: 'Gen.G', HLE: 'Hanwha Life Esports', KT: 'KT Rolster', DK: 'Dplus Kia',
  NS: 'Nongshim RedForce', BNK: 'BNK FEARX', DNS: 'DN SOOPers', DRX: 'Kiwoom DRX', BRO: 'HANJIN BRION',
}
export const LP_ROLE: Record<string, 'TOP' | 'JGL' | 'MID' | 'ADC' | 'SUP'> = { Top: 'TOP', Jungle: 'JGL', Mid: 'MID', Bot: 'ADC', Support: 'SUP' }

/** Rosters announced officially before Leaguepedia reflects them (its Players.Team / RosterChanges lag): the player is looked up by in-game name and placed on the team. */
export const ANNOUNCED: Record<string, Partial<Record<'TOP' | 'JGL' | 'MID' | 'ADC' | 'SUP', { id: string; source: string; date: string }>>> = {
  DRX: {
    TOP: { id: 'Haetae', source: 'https://www.sheepesports.com/en/articles/kiwoom-drx-completed-roster-for-lck-2027/en', date: '2026-12-04' },
    JGL: { id: 'Lucid', source: 'https://www.sheepesports.com/en/articles/kiwoom-drx-completed-roster-for-lck-2027/en', date: '2026-12-04' },
    MID: { id: 'Scout', source: 'https://www.sheepesports.com/en/articles/kiwoom-drx-completed-roster-for-lck-2027/en', date: '2026-12-04' },
    ADC: { id: 'Viper', source: 'https://insider-gaming.com/drx-lck-roster-2027-scout-viper/', date: '2026-12-04' },
    SUP: { id: 'Duro', source: 'https://esportnow.gg/lol/news/kiwoom-drx-officially-reveals-its-2027-lck-roster', date: '2026-12-04' },
  },
  BNK: { SUP: { id: 'Quantum', source: 'https://x.com/Sheep_Esports/status/2128414538278044116', date: '2026-12-04' } },
}

export interface LpPlayer { page: string; id: string; team: string; role: string; nativeName: string; birthdate: string; country: string; retired: string; sub: string }
export interface LpChange { date: string; team: string; player: string; direction: string; roles: string; source: string }
export interface LpGame { gameId: string; link: string; champ: string; k: number; d: number; a: number; gold: number; cs: number; dmg: number; vis: number; win: boolean; date: string; page: string; team: string; role: string; tk: number }

const teamList = () => Object.values(LP_TEAM).map((t) => `"${t}"`).join(',')

export async function lpPlayers(): Promise<LpPlayer[]> {
  const rows = await cargo('Players', '_pageName=page,ID=id,Team=team,Role=role,NativeName=nativeName,Birthdate=birthdate,Country=country,IsRetired=retired,IsSubstitute=sub', `Team IN (${teamList()})`)
  return rows as unknown as LpPlayer[]
}

/** The announced players, looked up by in-game name (the wiki team is ignored) and put on their new team; a player without a wiki page becomes a bare entry with no record. */
export async function lpAnnounced(): Promise<LpPlayer[]> {
  const entries = Object.entries(ANNOUNCED).flatMap(([team, roles]) => Object.entries(roles).map(([role, a]) => ({ team, role: role as keyof typeof LP_ROLE_BACK, ...a! })))
  const ids = entries.map((e) => `"${e.id}"`).join(',')
  const rows = (await cargo('Players', '_pageName=page,ID=id,Team=team,Role=role,NativeName=nativeName,Birthdate=birthdate,Country=country,IsRetired=retired,IsSubstitute=sub', `ID IN (${ids})`)) as unknown as LpPlayer[]
  return entries.map((e) => {
    const lpRole = Object.keys(LP_ROLE).find((k) => LP_ROLE[k] === e.role)!
    const hits = rows.filter((r) => r.id.toLowerCase() === e.id.toLowerCase() && r.retired !== '1')
    const hit = hits.find((r) => r.role === lpRole && r.country === 'South Korea') ?? hits.find((r) => r.role === lpRole) ?? hits[0]
    return { ...(hit ?? { page: e.id, id: e.id, nativeName: '', birthdate: '', country: 'South Korea', retired: '0', sub: '0' }), id: hit?.id ?? e.id, team: LP_TEAM[e.team], role: lpRole, retired: '0', sub: '0' }
  })
}

export async function lpChanges(): Promise<LpChange[]> {
  const where = `Date_Sort >= "${ROSTER_FROM}" AND (${Object.values(LP_TEAM).map((t) => `Team="${t}"`).join(' OR ')})`
  const rows = await cargo('RosterChanges', 'Date_Sort=date,Team=team,Player=player,Direction=direction,Roles=roles,Source=source', where, { orderBy: 'Date_Sort' })
  return rows.map((r) => ({ ...r, source: (/https?:\/\/[^;\s]+/.exec(r.source ?? '')?.[0]) ?? '' })) as LpChange[]
}

/** Names that redirect to a player's page (games are sometimes stored under an older or ambiguous name). */
export async function lpAliases(page: string): Promise<string[]> {
  const rows = await cargo('PlayerRedirects', 'AllName=name', `OverviewPage="${page.replace(/"/g, '\\"')}"`)
  return [...new Set([page, ...rows.map((r) => r.name)])]
}

export async function lpGames(page: string, since = SEASON_START, until?: string): Promise<LpGame[]> {
  const names = await lpAliases(page)
  const link = names.map((n) => `"${n.replace(/"/g, '\\"')}"`).join(',')
  const f = 'SP.GameId=gameId,SP.Link=link,SP.Champion=champ,SP.Kills=k,SP.Deaths=d,SP.Assists=a,SP.Gold=gold,SP.CS=cs,SP.DamageToChampions=dmg,SP.VisionScore=vis,SP.PlayerWin=win,SP.DateTime_UTC=date,SP.OverviewPage=page,SP.Team=team,SP.Role=role,SP.TeamKills=tk'
  const rows = await cargo('ScoreboardPlayers=SP', f, `SP.Link IN (${link}) AND SP.DateTime_UTC >= "${since}"${until ? ` AND SP.DateTime_UTC < "${until}"` : ''}`, { orderBy: 'SP.DateTime_UTC' })
  return rows.map((r) => ({
    gameId: r.gameId, link: r.link, champ: r.champ, k: +r.k, d: +r.d, a: +r.a, gold: +r.gold, cs: +r.cs, dmg: +r.dmg, vis: +r.vis,
    win: r.win === 'Yes', date: r.date, page: r.page, team: r.team, role: r.role, tk: +r.tk,
  }))
}

/** English champion display name -> Data Dragon id (Leaguepedia uses display names such as "Kai'Sa"). */
export async function champNameToId(version: string): Promise<Record<string, string>> {
  const json = JSON.parse(await cached(`ddragon-en|${version}`, () => getText(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`)))
  const out: Record<string, string> = {}
  for (const c of Object.values<{ id: string; name: string }>(json.data)) out[c.name] = c.id
  return out
}

// ---------- gol.gg (season S16 = 2026, all tracked tournaments) ----------
export const GOL_COLS = ['name', 'country', 'pos', 'games', 'winRate', 'kda', 'kills', 'deaths', 'assists', 'csm', 'gpm', 'kp', 'dmgPct', 'goldPct', 'vsPct', 'dpm', 'vspm', 'wpm', 'wcpm', 'vwpm', 'gd15', 'csd15', 'xpd15', 'fb', 'fbVictim', 'penta', 'solo'] as const
export interface GolRow { id: string; role: string; name: string; [k: string]: string | number }
const GOL_ROLES = ['TOP', 'JUNGLE', 'MID', 'ADC', 'SUPPORT']
const golUrl = (season: string) => `https://gol.gg/players/list/season-${season}/split-ALL/tournament-ALL/`

export async function golRows(season = 'S16'): Promise<GolRow[]> {
  const GOL_URL = golUrl(season)
  return cached(`golgg|${season}|roles`, async () => {
    const out: GolRow[] = []
    for (const role of GOL_ROLES) {
      // The role filter is stored in the PHP session: POST it, then GET the list with the same cookie.
      const post = await fetch(GOL_URL, { method: 'POST', redirect: 'manual', headers: { 'User-Agent': 'LCKManagerLocal/1.0 (personal offline fan project)', 'Content-Type': 'application/x-www-form-urlencoded' }, body: `role=${role}` })
      const cookie = (post.headers.get('set-cookie') ?? '').split(';')[0]
      const html = await getText(GOL_URL, { headers: { Cookie: cookie } })
      for (const m of html.matchAll(/<tr><td><a href='\.\/player-stats\/(\d+)\/[^']*'[^>]*>([^<]*)<\/a><\/td>(.*?)<\/tr>/gs)) {
        const cells = [...m[3].matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((c) => c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').trim())
        const row: GolRow = { id: m[1], role, name: m[2].replace(/&amp;/g, '&').trim() }
        const vals = [row.name as string, ...cells]
        GOL_COLS.forEach((c, i) => { row[c] = vals[i] ?? '' })
        row.name = m[2].replace(/&amp;/g, '&').trim()
        out.push(row)
      }
      await sleep(1500)
    }
    return out
  })
}

export interface GolChamp { name: string; games: number; winRate: number; kda: number }
/** Champion pool table from a gol.gg player page (every champion played that season). */
export async function golChamps(id: string, season: string): Promise<GolChamp[]> {
  return cached(`golchamps|${season}|${id}`, async () => {
    const html = await getText(`https://gol.gg/players/player-stats/${id}/season-${season}/split-ALL/tournament-ALL/`)
    const i = html.indexOf('champion pool.</caption>')
    if (i < 0) return []
    const tbl = html.slice(i, html.indexOf('</tbody>', i)) // not </table>: the win-rate bars are nested tables
    const out: GolChamp[] = []
    for (const m of tbl.matchAll(/<tr><td class='align-middle'><a[^>]*><img[^>]*alt='([^']*)'[^>]*\/>[^<]*<\/a><\/td>\s*<td[^>]*>(\d+)<\/td>.*?position-absolute[^>]*>([\d.]+)%<\/div>.*?<td[^>]*>([\d.]+)<\/td><\/tr>/gs))
      out.push({ name: m[1].replace(/&amp;/g, '&'), games: +m[2], winRate: +m[3], kda: +m[4] })
    await sleep(1200)
    return out
  })
}
