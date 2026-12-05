// Training and growth of first-team and academy players (user's team only; other clubs stay as they are).
import { PROFILES, SEASON } from '../data'
import type { Coach, Player, PlayerAttrs } from '../types'
import { condOf, type CondMap } from './condition'
import type { Rng } from './rng'

export type TrainFocus = 'auto' | 'laning' | 'teamfight' | 'macro' | 'mechanics' | 'mental' | 'rest'
export const FOCUS: { id: TrainFocus; label: string; desc: string }[] = [
  { id: 'auto', label: '자동', desc: '가장 부족한 능력치를 코치진이 골라 훈련' },
  { id: 'laning', label: '라인전', desc: '라인전 능력치' },
  { id: 'teamfight', label: '한타', desc: '한타 능력치' },
  { id: 'macro', label: '운영', desc: '운영 능력치' },
  { id: 'mechanics', label: '챔프폭·피지컬', desc: '피지컬(메카닉) 능력치' },
  { id: 'mental', label: '멘탈', desc: '멘탈 능력치' },
  { id: 'rest', label: '휴식', desc: '성장은 멈추고 컨디션을 추가 회복' },
]
export const FOCUS_LABEL: Record<TrainFocus, string> = Object.fromEntries(FOCUS.map((f) => [f.id, f.label])) as Record<TrainFocus, string>
export type Growth = Record<string, Partial<PlayerAttrs>>
const TRAINABLE: (keyof PlayerAttrs)[] = ['laning', 'teamfight', 'macro', 'mechanics', 'mental']
const ATTRS: (keyof PlayerAttrs)[] = ['laning', 'teamfight', 'macro', 'mechanics', 'mental', 'consistency', 'aggression']
export const ATTR_KO: Record<keyof PlayerAttrs, string> = { laning: '라인전', teamfight: '한타', macro: '운영', mechanics: '피지컬', mental: '멘탈', consistency: '일관성', aggression: '공격성' }
const MAX_GAIN = 15

export const ageOf = (p: Player, year = 0) => (p.age ?? (PROFILES[p.ign]?.birthYear ? SEASON - (PROFILES[p.ign].birthYear as number) : 24)) + year
export const growthOf = (g: Growth, id: string) => g[id] ?? {}
const meanGrowth = (g: Partial<PlayerAttrs>) => ATTRS.reduce((a, k) => a + (g[k] ?? 0), 0) / ATTRS.length
export const effectiveOverall = (p: Player, g: Growth) => Math.round(p.overall + meanGrowth(growthOf(g, p.id)))
export const effectiveAttrs = (p: Player, g: Growth): PlayerAttrs => {
  const d = growthOf(g, p.id)
  return Object.fromEntries(ATTRS.map((k) => [k, Math.max(1, Math.min(99, p.attrs[k] + (d[k] ?? 0)))])) as unknown as PlayerAttrs
}
/** Hidden ceiling: stored for prospects, estimated from age for veterans. */
export const potentialOf = (p: Player, year = 0) => p.potential ?? p.overall + Math.max(0, Math.round((26 - ageOf(p, year)) * 0.6))
/** Star rating 1-5 (half stars) from the ceiling. */
export const stars = (potential: number) => Math.max(1, Math.min(5, Math.round(((potential - 55) / 8) * 2) / 2))

const ageRate = (age: number) => (age <= 19 ? 0.5 : age <= 21 ? 0.4 : age <= 23 ? 0.28 : age <= 25 ? 0.16 : age <= 28 ? 0.07 : 0.02)

export interface DevResult { growth: Growth; cond: CondMap; lines: string[] }

/** One game round of training for the given players. */
export function developRound(players: Player[], growth: Growth, training: Record<string, TrainFocus>, cond: CondMap, coach: Coach | undefined, year: number, rng: Rng): DevResult {
  const nextG: Growth = { ...growth }, nextC: CondMap = { ...cond }
  const lines: string[] = []
  const dev = (coach?.attrs.development ?? 55) / 100
  for (const p of players) {
    if (p.placeholder) continue
    const focus = training[p.id] ?? 'auto'
    const c = condOf(cond, p.id)
    if (focus === 'rest') { nextC[p.id] = { ...c, value: Math.min(100, c.value + 6) }; continue }
    nextC[p.id] = { ...c, value: Math.max(0, c.value - 3) }
    const g = { ...growthOf(growth, p.id) }
    const age = ageOf(p, year)
    const room = potentialOf(p, year) - (p.overall + meanGrowth(g))
    let key: keyof PlayerAttrs
    if (focus === 'auto') key = [...TRAINABLE].sort((a, b) => p.attrs[a] + (g[a] ?? 0) - (p.attrs[b] + (g[b] ?? 0)))[0]
    else key = focus === 'mechanics' ? 'mechanics' : focus
    const tired = c.value < 35 ? 0.6 : 1
    if (room > 0 && (g[key] ?? 0) < MAX_GAIN && rng.chance(ageRate(age) * (0.65 + dev * 0.7) * tired)) {
      g[key] = (g[key] ?? 0) + 1
      lines.push(`${p.ign} ${ATTR_KO[key]} +1`)
    }
    if (age >= 28 && rng.chance(0.04)) { g.mechanics = (g.mechanics ?? 0) - 1; lines.push(`${p.ign} 피지컬 -1 (노쇠)`) }
    nextG[p.id] = g
  }
  return { growth: nextG, cond: nextC, lines }
}
