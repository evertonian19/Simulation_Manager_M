import type { Champion, Pos } from '../types'
import buildsJson from '../data/builds.json'
import itemsJson from '../data/items.json'
import { ALT, classOf } from './itemTemplates'

// Item names / costs / components come from Data Dragon (ko_KR); standard builds come from lol.ps (`npm run sync-builds`).
export interface Item { name: string; cost: number; from?: number[]; boots?: boolean }
export const ITEMS = itemsJson.items as unknown as Record<number, Item>
interface Std { lane: Pos; core: number[]; boots: number; slots: Record<string, number[]>; count: number }
export const STANDARD = buildsJson.champions as unknown as Record<string, Std>

/** Finished item (not boots) that counts as a power spike. */
export const CORE_COST = 2150
export const isCore = (id: number) => !ITEMS[id]?.boots && (ITEMS[id]?.cost ?? 0) >= CORE_COST
export const itemName = (id: number) => ITEMS[id]?.name ?? String(id)
export const itemIcon = (id: number, version: string = itemsJson.version) => `https://ddragon.leagueoflegends.com/cdn/${version}/img/item/${id}.png`

const hash = (s: string) => [...s].reduce((a, c) => a + c.charCodeAt(0), 0)
const pickVariant = (list: number[][], id: string) => list[hash(id) % list.length]
const known = (ids: number[]) => ids.filter((i, k) => ITEMS[i] && ids.indexOf(i) === k)

/** The completed items of a standard build in finishing order (core, then the slot alternatives lol.ps lists for slots 4-5). */
function standardItems(s: Std): number[] {
  const full = known(s.core)
  for (let k = full.length + 1; k <= 5; k++) {
    const alt = (s.slots[k] ?? []).find((i) => ITEMS[i] && !full.includes(i))
    if (alt === undefined) break
    full.push(alt)
  }
  return full
}
/** Pros buy boots after the first completed item. */
const withBoots = (full: number[], boots: number) => known(boots && ITEMS[boots] ? [full[0], boots, ...full.slice(1)] : full)

/** lol.ps only publishes a champion's main lane; elsewhere (and for champions it lacks) the class templates are the fallback. */
export const hasStandard = (ch: Champion, role: Pos) => {
  const s = STANDARD[ch.id]
  return !!s && s.lane === role && standardItems(s).length >= 3
}

/** Build path (purchase order) for a champion played in a role. */
export function buildFor(ch: Champion, role: Pos): number[] {
  if (hasStandard(ch, role)) { const s = STANDARD[ch.id]; return withBoots(standardItems(s), s.boots) }
  return pickVariant(classOf(ch, role).main, ch.id)
}

/** An unusual but sensible build for the same champion (used by eccentric players): one slot swapped for another item lol.ps lists for that slot. */
export function altBuildFor(ch: Champion, role: Pos, pickIdx: number): number[] {
  if (hasStandard(ch, role)) {
    const s = STANDARD[ch.id], full = standardItems(s), variants: number[][] = []
    full.forEach((cur, i) => {
      for (const alt of s.slots[i + 1] ?? []) if (alt !== cur && ITEMS[alt] && !full.includes(alt)) variants.push(full.map((x, j) => (j === i ? alt : x)))
    })
    if (variants.length) return withBoots(variants[pickIdx % variants.length], s.boots)
  }
  const list = ALT[classOf(ch, role).key]
  return list[pickIdx % list.length]
}

export interface Purchase { owned: number[]; partial: number | null; spent: number }

/** What a player holds when he can spend `avail` gold on `build`: finished items in order, plus a component icon if saving up. */
export function purchases(build: number[], avail: number): Purchase {
  const owned: number[] = []
  let spent = 0
  for (const id of build) {
    const c = ITEMS[id].cost
    if (spent + c > avail) break
    owned.push(id); spent += c
  }
  const next = build[owned.length]
  let partial: number | null = null
  if (next !== undefined) {
    const left = avail - spent
    // the most expensive component of the next item that fits the leftover gold (the icon a player would hold while saving up)
    const comps = (ITEMS[next].from ?? []).filter((c) => ITEMS[c] && ITEMS[c].cost <= left).sort((a, b) => ITEMS[b].cost - ITEMS[a].cost)
    if (comps.length) partial = comps[0]
  }
  return { owned, partial, spent }
}

/**
 * What a player buys with the 500 starting gold: a Doran's item (shield for tanks, ring for AP, blade otherwise), the jungle pet that fits the champion,
 * World Atlas for supports, and a health potion. Always within 500 gold.
 */
export function starterFor(ch: Champion, role: Pos): number[] {
  const tank = ch.tags[0] === 'Tank' || (ch.tags.includes('Tank') && ch.tags[0] !== 'Marksman'), ap = ch.dmg === 'AP'
  const main = role === 'SUP' ? 3865 : role === 'JGL' ? (tank ? 1103 : ap ? 1102 : 1101) : tank ? 1054 : ap ? 1056 : 1055
  return [main, 2003]
}
