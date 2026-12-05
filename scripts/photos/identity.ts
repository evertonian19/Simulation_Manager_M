import type { PlayerRef } from './types'

const norm = (s: string) => s.toLowerCase().replace(/\s*\(.*?\)\s*/g, '').replace(/[^a-z0-9가-힣]/g, '')

/**
 * Wikipedia search can return the wrong page (e.g. "Chovy" -> "Anchovy"), so a page only counts if
 * its title matches the in-game name (or the verified Korean real name) AND its intro mentions League of Legends.
 */
export function isSamePerson(title: string, extract: string, p: PlayerRef): boolean {
  const t = norm(title)
  const nameOk = t === norm(p.ign) || (!!p.realName && t === norm(p.realName))
  const lolOk = /league of legends|리그 오브 레전드/i.test(extract)
  return nameOk && lolOk
}
