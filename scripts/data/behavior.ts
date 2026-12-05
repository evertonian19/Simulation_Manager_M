// Per-game choices of every LCK/international player 2025-2026 (Leaguepedia ScoreboardPlayers): champion, summoner spells, keystone rune, final items.
// Used for the eccentricity (기행) rating and for pro-sourced standard spells/runes. One cached query (npm run fetch-behavior).
import { cached, cargo } from './util'
import { getJson } from '../photos/types'
import itemsJson from '../../src/data/items.json'

export interface BRow { gameId: string; link: string; role: string; champ: string; spells: string; keystone: string; items: string; date: string }
const PAGES = ['LCK/2025%', 'LCK/2026%', '%World Championship 2025%', '%Mid-Season Invitational 2025%', '%Mid-Season Invitational 2026%', '%First Stand%', '%Asia Masters%']
const where = `(${PAGES.map((p) => `SP.OverviewPage LIKE "${p}"`).join(' OR ')}) AND SP.DateTime_UTC >= "2025-01-01"`

/** Names (English) of finished, non-boot items: Data Dragon items that build into nothing and cost 2200+. Components and boots are not choices worth comparing. */
async function finishedItems(): Promise<Set<string>> {
  const names = await cached(`ddragon-en-items|${itemsJson.version}`, async () => {
    const j = await getJson(`https://ddragon.leagueoflegends.com/cdn/${itemsJson.version}/data/en_US/item.json`, {}, 3)
    return Object.values(j.data as Record<string, { name: string; into?: string[]; gold: { total: number; purchasable: boolean }; tags?: string[] }>)
      .filter((i) => !i.into?.length && i.gold.total >= 2200 && i.gold.purchasable && !i.tags?.includes('Boots')).map((i) => i.name)
  })
  return new Set(names)
}

export async function behaviorRows(): Promise<BRow[]> {
  const fin = await finishedItems()
  const rows = await cargo('ScoreboardPlayers=SP', 'SP.GameId=gameId,SP.Link=link,SP.Role=role,SP.Champion=champ,SP.SummonerSpells=spells,SP.KeystoneRune=keystone,SP.Items=items,SP.DateTime_UTC=date',
    where, { orderBy: 'SP.DateTime_UTC,SP.GameId,SP.Role,SP.Team' })
  return (rows as unknown as BRow[]).map((r) => ({ ...r, items: r.items.split(';').map((x) => x.trim()).filter((x) => fin.has(x)).join(',') }))
}

if (process.argv[1]?.endsWith('behavior.ts')) {
  behaviorRows().then((r) => { console.log('behavior rows', r.length, 'players', new Set(r.map((x) => x.link)).size); console.log(r[0]) })
}
