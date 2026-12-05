import type { GameEvent, MatchResult } from './matchSim'
import type { Side } from '../types'

export interface KillPoint {
  t: number; x: number; y: number
  /** Side that got the kill. */
  side: Side
  killer: { idx: number; ign: string; champId: string }
  victim: { idx: number; ign: string; champId: string }
  assists: { idx: number; ign: string; champId: string }[]
  lane?: GameEvent['lane']
  text: string
}
export type Phase = 'all' | 'early' | 'mid' | 'late'
export const PHASES: { id: Phase; label: string; from: number; to: number }[] = [
  { id: 'all', label: '전체', from: 0, to: Infinity },
  { id: 'early', label: '초반 0–14분', from: 0, to: 14 * 60 },
  { id: 'mid', label: '중반 14–25분', from: 14 * 60, to: 25 * 60 },
  { id: 'late', label: '후반 25분+', from: 25 * 60, to: Infinity },
]

/** Every champion kill of a finished game with who, where and when (coordinates 0..1 on the minimap). */
export function killPoints(r: MatchResult): KillPoint[] {
  const who = (i: number) => ({ idx: i, ign: r.parts[i].ign, champId: r.parts[i].champId })
  return r.events
    .filter((e) => e.type === 'kill' && e.killer != null && e.victim != null)
    .map((e) => ({ t: e.t, x: e.x, y: e.y, side: e.side, killer: who(e.killer!), victim: who(e.victim!), assists: (e.assists ?? []).map(who), lane: e.lane, text: e.text }))
}

export function filterKills(points: KillPoint[], side: Side | 'all', phase: Phase): KillPoint[] {
  const ph = PHASES.find((p) => p.id === phase)!
  return points.filter((k) => (side === 'all' || k.side === side) && k.t >= ph.from && k.t < ph.to)
}
