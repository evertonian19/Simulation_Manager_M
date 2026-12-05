import { INTL_PLAYERS, PLAYERS } from '../data'
import type { Side } from '../types'
import type { PartResult } from './matchSim'

/** value: physical/mental freshness 0-100. morale: -3 (down) .. +3 (fired up). */
export interface Cond { value: number; morale: number; /** Rounds a grudge lingers after a harsh talk backfired (0/undefined = none). */ upset?: number }
export type CondMap = Record<string, Cond>

export const START_COND: Cond = { value: 80, morale: 0 }
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

export const condOf = (map: CondMap, id: string): Cond => map[id] ?? START_COND
/** What the match simulator reads (0-100, 60 is neutral). */
export const readiness = (c: Cond) => clamp(c.value + c.morale * 4, 0, 100)

/** Readiness per player id for the given teams. */
export function readinessMap(map: CondMap, teamIds: string[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const p of [...PLAYERS, ...INTL_PLAYERS]) if (teamIds.includes(p.team)) out[p.id] = readiness(condOf(map, p.id))
  return out
}

/** One finished game: everyone is tired (more after a long game), results move morale. */
export function applyGame(map: CondMap, parts: PartResult[], winner: Side, minutes: number): CondMap {
  const next = { ...map }
  for (const p of parts) {
    const c = condOf(map, p.playerId)
    const won = p.side === winner
    const fatigue = 4 + (minutes > 35 ? 2 : 0) + (minutes < 24 ? -1 : 0)
    // score ~ 6 (bad) .. 16 (carry); the MVP-level game lifts morale, a feed game hurts it
    const dm = (won ? 0.7 : -0.7) + (p.score >= 15 ? 0.6 : p.score <= 6 ? -0.6 : 0)
    next[p.playerId] = { ...c, value: clamp(c.value - fatigue, 0, 100), morale: clamp(c.morale + dm, -3, 3) }
  }
  return next
}

/** A game day passed without playing: players recover, morale drifts back to neutral. */
export function restRound(map: CondMap): CondMap {
  const next: CondMap = {}
  for (const [id, c] of Object.entries(map)) next[id] = { value: clamp(c.value + 12, 0, 100), morale: c.morale * 0.6, upset: Math.max(0, (c.upset ?? 0) - 1) }
  return next
}

export const condLabel = (c: Cond) => {
  const r = readiness(c)
  return r >= 85 ? '최상' : r >= 70 ? '좋음' : r >= 55 ? '보통' : r >= 40 ? '피로' : '탈진'
}
export const condColor = (c: Cond) => {
  const r = readiness(c)
  return r >= 85 ? '#0ac8b9' : r >= 70 ? '#7bd88f' : r >= 55 ? '#c8aa6e' : r >= 40 ? '#f59e0b' : '#be1e37'
}
/** Football-Manager style arrow for the readiness. */
export const condArrow = (c: Cond) => {
  const r = readiness(c)
  return r >= 85 ? '▲' : r >= 70 ? '↗' : r >= 55 ? '▶' : r >= 40 ? '↘' : '▼'
}
export const moraleLabel = (c: Cond) => (c.morale >= 1.5 ? '사기 충천' : c.morale >= 0.5 ? '사기 좋음' : c.morale > -0.5 ? '평온' : c.morale > -1.5 ? '사기 저하' : '의기소침')
