import type { Champion, Patch, Tier, Traits } from '../types'
import type { Rng } from './rng'

export const TIER_POWER: Record<Tier, number> = { S: 1.08, A: 1.04, B: 1.0, C: 0.96, D: 0.91 }
export const TIER_SCORE: Record<Tier, number> = { S: 4, A: 3, B: 2, C: 1, D: 0 }

export const tierOf = (patch: Patch, champId: string): Tier => patch.tiers[champId] ?? 'C'
export const tierPower = (patch: Patch, champId: string) => TIER_POWER[tierOf(patch, champId)]

/** How much the current patch favors a champion's traits (-1..1 scale, small). */
export function metaFit(patch: Patch, c: Champion): number {
  let s = 0
  for (const [k, w] of Object.entries(patch.metaBias)) s += ((c.traits[k as keyof Traits] - 5) / 5) * (w ?? 0)
  return s
}

const ORDER: Tier[] = ['D', 'C', 'B', 'A', 'S']
const shift = (t: Tier, d: number): Tier => ORDER[Math.max(0, Math.min(4, ORDER.indexOf(t) + d))]

/** A virtual patch: nerfs hit the top tiers, buffs lift the rest, and the meta bias drifts. */
export function generatePatch(prev: Patch, rng: Rng, index: number): Patch {
  const tiers = { ...prev.tiers }
  const changes: NonNullable<Patch['changes']> = []
  const ids = Object.keys(tiers).filter((id) => tiers[id] !== 'D' || rng.chance(0.25))
  for (let i = 0; i < 14; i++) {
    const id = rng.pick(ids), from = tiers[id]
    const up = from === 'S' ? rng.chance(0.2) : from === 'A' ? rng.chance(0.45) : rng.chance(0.65)
    const to = shift(from, up ? 1 : -1)
    if (to !== from && !changes.some((c) => c.champId === id)) { tiers[id] = to; changes.push({ champId: id, from, to }) }
  }
  const metaBias: Patch['metaBias'] = {}
  for (const k of ['early', 'scaling', 'engage', 'poke', 'pick', 'splitPush'] as const) {
    metaBias[k] = Math.max(-1.5, Math.min(1.5, (prev.metaBias[k] ?? 0) * 0.6 + rng.range(-0.8, 0.8)))
  }
  return { id: `16.${23 + index}`, note: '가상 패치: 일부 챔피언 티어와 메타 성향이 변경되었습니다.', tiers, metaBias, changes }
}
