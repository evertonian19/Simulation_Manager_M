// Match ratings and player psychology (Football-Manager style): a hidden personality, a visible mood, a 1-10 rating per game.
import type { Player } from '../types'
import type { PartResult } from './matchSim'
import { hashStr } from './rookies'
import type { Cond } from './condition'

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

/** FM-style rating 3.0-10.0: relative to the other nine players of the game (the win bonus is already part of `score`), the MVP never below 8. */
export function matchRating(p: PartResult, parts: PartResult[], mvpIdx?: number): number {
  const sc = parts.map((x) => x.score)
  const avg = sc.reduce((a, b) => a + b, 0) / sc.length
  const sd = Math.sqrt(sc.reduce((a, b) => a + (b - avg) ** 2, 0) / sc.length) || 1
  let r = 6.5 + 1.6 * ((p.score - avg) / sd)
  if (mvpIdx === p.idx) r = Math.max(r, 8)
  return Math.round(clamp(r, 3, 10) * 10) / 10
}

export interface Personality { temper: number; resilience: number; ambition: number; ego: number; label: string }

/** Hidden traits: derived from the player's mental/consistency/aggression plus an offset (measured from his stats when known, else a stable per-name one). */
export function personalityOf(p: Pick<Player, 'ign' | 'attrs'> & { traitBias?: Player['traitBias'] }): Personality {
  // players with real stats get a measured offset; others (rookies, imported players) keep the stable per-name one
  const off = (salt: 'temper' | 'resilience' | 'ambition' | 'ego') => (p.traitBias ? p.traitBias[salt] : ((hashStr(`${p.ign}:${salt[0]}`) % 1000) / 1000 - 0.5) * 36)
  const a = p.attrs
  const temper = clamp(Math.round(50 + (a.aggression - 65) * 0.7 - (a.mental - 70) * 0.3 + off('temper')), 5, 95)
  const resilience = clamp(Math.round(30 + (a.mental - 50) * 0.9 + (a.consistency - 60) * 0.2 + off('resilience')), 5, 95)
  const ambition = clamp(Math.round(55 + (a.aggression - 60) * 0.3 + off('ambition')), 5, 95)
  const ego = clamp(Math.round(50 + (a.mechanics - 70) * 0.5 + off('ego')), 5, 95)
  const label = resilience >= 72 ? '강철 멘탈' : temper >= 70 ? '다혈질' : ego >= 72 ? '자존심 강함' : ambition >= 72 ? '승부욕 강함' : resilience <= 38 ? '예민함' : temper <= 32 ? '느긋함' : '평범'
  return { temper, resilience, ambition, ego, label }
}

export type Mood = '자신감 충만' | '의욕적' | '안정' | '긴장' | '위축' | '좌절' | '불만'
export const MOOD_COLOR: Record<Mood, string> = { '자신감 충만': '#3ee0d1', 의욕적: '#7bd88f', 안정: '#cfc9b8', 긴장: '#e0bf7a', 위축: '#f59e0b', 좌절: '#ff8a91', 불만: '#ff5c6c' }

/** Visible mood from morale, a lingering grudge (`upset`) and the last game's rating. */
export function moodOf(c: Cond, lastRating?: number): Mood {
  if ((c.upset ?? 0) > 0) return '불만'
  const m = c.morale + (lastRating != null ? (lastRating - 6.5) * 0.25 : 0)
  return m >= 1.8 ? '자신감 충만' : m >= 0.7 ? '의욕적' : m > -0.5 ? (c.value < 45 ? '긴장' : '안정') : m > -1.2 ? '긴장' : m > -2 ? '위축' : '좌절'
}

/** A one-line reading of how the game went, from the stat line. */
export function commentOf(p: PartResult, rating: number): string {
  if (rating >= 9) return '경기를 지배했다'
  if (p.deaths === 0 && p.kills + p.assists >= 4 && rating >= 6.5) return '데스 없는 완벽한 활약'
  if (p.killParticipation >= 0.75 && rating >= 7.5) return '교전마다 중심에 있었다'
  if (p.dmgShare >= 0.3 && rating >= 7) return '팀 딜의 핵심'
  if (p.deaths >= 6) return '잦은 데스가 아쉬웠다'
  if (rating <= 5) return '존재감이 부족했다'
  if (p.role === 'SUP' && p.vision >= 90) return '시야 장악으로 팀을 도왔다'
  return rating >= 6.8 ? '제 몫을 해냈다' : '무난한 경기'
}
