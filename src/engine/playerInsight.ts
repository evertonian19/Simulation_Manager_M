import { PLAYERS } from '../data'
import type { Player, PlayerAttrs } from '../types'

export const ATTR_LABEL: Record<keyof PlayerAttrs, string> = {
  laning: '라인전', teamfight: '한타', macro: '운영', mechanics: '피지컬', mental: '멘탈', consistency: '일관성', aggression: '공격성',
}
const STRONG: Record<keyof PlayerAttrs, string> = {
  laning: '라인전존나쎔', teamfight: '한타도사', macro: '뇌지컬갑', mechanics: '피지컬좃댐', mental: '멘탈갑', consistency: '안전빵', aggression: '들박장인',
}
const WEAK: Record<keyof PlayerAttrs, string> = {
  laning: '라인전좆밥', teamfight: '한타좆병신', macro: '운영뇌절', mechanics: '손가락굳음', mental: '멘헤라', consistency: '꽤나파멸적저점', aggression: '새가슴',
}
const KEYS = Object.keys(ATTR_LABEL) as (keyof PlayerAttrs)[]

export interface Tag { text: string; kind: 'strength' | 'weakness' | 'info' }

/** Strengths/weaknesses come from how each attribute compares with the player's own average and with players in the same role. */
export function playerTags(p: Player): Tag[] {
  // role-median estimates say nothing about a specific player
  if (p.placeholder || p.noRecord) return [{ text: '정보 없음', kind: 'info' }]
  const mean = KEYS.reduce((a, k) => a + p.attrs[k], 0) / KEYS.length
  const sameRole = PLAYERS.filter((x) => x.role === p.role)
  const roleAvg = (k: keyof PlayerAttrs) => sameRole.reduce((a, x) => a + x.attrs[k], 0) / sameRole.length
  const score = (k: keyof PlayerAttrs) => (p.attrs[k] - mean) * 0.6 + (p.attrs[k] - roleAvg(k)) * 0.4
  const ranked = [...KEYS].sort((a, b) => score(b) - score(a))
  const tags: Tag[] = []
  for (const k of ranked.slice(0, 3)) if (score(k) >= 2.5) tags.push({ text: STRONG[k], kind: 'strength' })
  for (const k of [...ranked].reverse().slice(0, 2)) if (score(k) <= -3) tags.push({ text: WEAK[k], kind: 'weakness' })
  const b = poolBreadth(p)
  const [lo, hi] = breadthCuts()
  if (!p.placeholder && !p.noRecord) {
    if (b >= hi) tags.push({ text: '챔프폭바다', kind: 'strength' })
    else if (b <= lo) tags.push({ text: '원챔충', kind: 'weakness' })
  }
  if (!tags.length) tags.push({ text: '육각형', kind: 'info' })
  return tags
}

/** Champions played at least 3 times (one-off picks don't count as pool breadth). */
export function poolBreadth(p: Player): number {
  const e = Object.values(p.poolStats ?? {})
  return e.length ? e.filter((x) => x.games >= 3).length : Object.keys(p.pool).length
}
/** Breadth cut-offs: bottom and top 20% among players with a real record. */
function breadthCuts(): [number, number] {
  const v = PLAYERS.filter((x) => !x.placeholder && !x.noRecord).map(poolBreadth).sort((a, b) => a - b)
  return v.length ? [v[Math.floor(v.length * 0.2)], v[Math.ceil(v.length * 0.8) - 1]] : [0, Infinity]
}

export interface Signature { champId: string; mastery: number; games: number; winRate: number }
/** Highest-mastery champions (mastery already blends games played with results), with their real games and win rate. */
export function signature(p: Player, n = 3): Signature[] {
  return Object.entries(p.pool).sort((a, b) => b[1] - a[1]).slice(0, n).map(([champId, mastery]) => {
    const e = p.poolStats?.[champId]
    return { champId, mastery, games: e?.games ?? 0, winRate: e && e.games ? Math.round((e.wins / e.games) * 100) : 0 }
  })
}

export interface StatLine { label: string; value: string; hint?: string }
const f1 = (n: number) => n.toFixed(1)
const sign = (n: number) => (n > 0 ? '+' : '') + Math.round(n)
/** The season numbers shown in the profile (all real record, nothing estimated). */
export function statLines(p: Player): StatLine[] {
  const s = p.stats
  if (!s) return []
  return [
    { label: '경기', value: `${s.games}` }, { label: '승률', value: `${f1(s.winRate)}%` }, { label: 'KDA', value: s.kda.toFixed(2), hint: `${f1(s.kills)} / ${f1(s.deaths)} / ${f1(s.assists)}` },
    { label: '킬관여', value: `${f1(s.kp)}%` }, { label: '딜 비중', value: `${f1(s.dmgPct)}%` }, { label: '분당 딜', value: `${Math.round(s.dpm)}` },
    { label: '분당 CS', value: f1(s.csm) }, { label: '분당 골드', value: `${Math.round(s.gpm)}` }, { label: '시야점수/분', value: s.vspm.toFixed(2) },
    { label: '15분 골드차', value: sign(s.gd15) }, { label: '15분 CS차', value: sign(s.csd15) }, { label: '15분 경험치차', value: sign(s.xpd15) },
    { label: '퍼블 참여', value: `${f1(s.fb)}%` }, { label: '솔로킬/경기', value: s.solo.toFixed(2) },
  ]
}
