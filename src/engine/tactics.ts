// Play styles and team concepts. Before the game the manager gives every player a style that fits his champion's identity (see
// scripts/data/identity.ts); the five styles add up to a team concept. Both change the simulation a little (every effect is bounded, at most
// about 6% on one number), and the concepts of the two teams interact (a rock-paper-scissors cycle plus phase profiles).
import identityJson from '../data/identity.json'
import type { Pos } from '../types'

export interface Identity { lane: number; scaling: number; side: number; fight: number; pick: number; siege: number; obj: number; n: number }
export const IDENTITY = identityJson.champs as unknown as Record<string, Identity>
const NEUTRAL: Identity = { lane: 5, scaling: 5, side: 3, fight: 5, pick: 4, siege: 3, obj: 5, n: 0 }
export const identityOf = (champId: string): Identity => IDENTITY[champId] ?? NEUTRAL

export type Style = 'default' | 'lane' | 'tempo' | 'scale' | 'side' | 'split' | 'fight' | 'objective' | 'pick'
export type Concept = 'early' | 'objective' | 'scale' | 'split' | 'poke'

export const STYLES: Style[] = ['default', 'lane', 'tempo', 'scale', 'side', 'split', 'fight', 'objective', 'pick']
export const STYLE_NAME: Record<Style, string> = {
  default: '기본', lane: '라인전 압박', tempo: '빠른 템포', scale: '후반 지향', side: '사이드 운영', split: '스플릿 푸시', fight: '한타 합류', objective: '오브젝트 우선', pick: '픽오프',
}
export const STYLE_DESC: Record<Style, string> = {
  default: '챔피언의 기본 운영',
  lane: '라인전과 초반 교전에서 강해지지만 후반 존재감이 약간 줄어듭니다',
  tempo: '초중반 로밍·갱 호응이 빨라지고 후반 힘이 조금 빠집니다',
  scale: '초반은 안전하게, 후반 전투력이 올라갑니다 (라인전은 약해짐)',
  side: '사이드 라인에서 압박하며 합류는 조금 느려집니다',
  split: '강하게 밀어 스플릿 압박을 만들지만 한타 전투력이 줄어듭니다',
  fight: '한타 합류에 집중해 중후반 전투력이 오르고 사이드 압박은 줄어듭니다',
  objective: '오브젝트 준비와 시야에 집중, 라인전·전투 수치는 소폭 하락',
  pick: '시야 장악과 기습으로 중반 소규모 교전에서 강해집니다',
}
export const CONCEPT_NAME: Record<Concept, string> = { early: '초반 교전', objective: '오브젝트 운영', scale: '스케일', split: '스플릿 압박', poke: '포킹 시즈' }

/** Styles a champion can be asked to play, strongest fit first (always 2-4 entries, `default` first). */
export function availableStyles(champId: string, role: Pos): Style[] {
  const id = identityOf(champId)
  const score: [Style, number][] = [
    ['lane', id.lane - 5.5 + (role === 'JGL' || role === 'SUP' ? -2 : 0)],
    ['tempo', (id.pick + id.lane) / 2 - 5 + (role === 'JGL' || role === 'MID' || role === 'SUP' ? 1 : -0.5)],
    ['scale', id.scaling - 6],
    ['side', id.side - 4.5 + (role === 'SUP' ? -4 : 0)],
    ['split', id.side - 6.5 + (role === 'TOP' ? 0.5 : role === 'MID' || role === 'ADC' ? -0.5 : -3)],
    ['fight', id.fight - 5],
    ['objective', id.obj - 5 + (role === 'JGL' || role === 'SUP' ? 1.5 : 0)],
    ['pick', id.pick - 5.5],
  ]
  const chosen = score.filter(([, s]) => s >= 0).sort((a, b) => b[1] - a[1]).map(([s]) => s)
  const fill = score.filter(([s]) => !chosen.includes(s)).sort((a, b) => b[1] - a[1]).map(([s]) => s)
  while (chosen.length < 2) chosen.push(fill.shift()!)
  return ['default', ...chosen.slice(0, 4)]
}

/** What a style does to one player: multipliers on his skills and phase strengths (all within about +-6%). */
export interface StyleFx { lane: number; fight: number; macro: number; early: number; mid: number; late: number; split: number; aggr: number }
const FX = (o: Partial<StyleFx>): StyleFx => ({ lane: 1, fight: 1, macro: 1, early: 1, mid: 1, late: 1, split: 0, aggr: 0, ...o })
export const STYLE_FX: Record<Style, StyleFx> = {
  default: FX({}),
  lane: FX({ lane: 1.05, early: 1.04, mid: 0.995, late: 0.98, macro: 0.98, aggr: 6 }),
  tempo: FX({ early: 1.03, mid: 1.03, late: 0.96, macro: 1.02, aggr: 10 }),
  scale: FX({ lane: 0.97, early: 0.95, mid: 1.0, late: 1.06, aggr: -8 }),
  side: FX({ lane: 1.02, fight: 0.97, macro: 1.02, split: 2, mid: 1.01 }),
  split: FX({ lane: 1.02, fight: 0.95, macro: 1.01, split: 4, late: 1.02 }),
  fight: FX({ lane: 0.98, fight: 1.04, mid: 1.015, late: 1.02, split: -2 }),
  objective: FX({ lane: 0.98, fight: 0.98, macro: 1.06 }),
  pick: FX({ fight: 1.01, mid: 1.03, macro: 1.02, aggr: 4, late: 0.99 }),
}

/** Style -> the concept it pulls the team towards. */
const STYLE_CONCEPT: Record<Style, Concept | null> = {
  default: null, lane: 'early', tempo: 'early', scale: 'scale', side: 'split', split: 'split', fight: 'poke', objective: 'objective', pick: 'early',
}
/** `fight` pulls towards poke/siege only when the team really has the poke for it; otherwise it counts for objective grouping. */
export interface TeamPlan { concept: Concept; coherence: number }

/** Team concept implied by five styles (and the champions' siege strength for 'fight'); coherence = share of players that agree, 0..1. */
export function conceptOf(styles: Style[], champs: string[]): TeamPlan {
  const tally: Record<Concept, number> = { early: 0, objective: 0, scale: 0, split: 0, poke: 0 }
  styles.forEach((s, i) => {
    let c = STYLE_CONCEPT[s]
    if (s === 'fight') c = champs.reduce((a, id) => a + identityOf(id).siege, 0) / Math.max(1, champs.length) >= 4.5 ? 'poke' : 'objective'
    if (c) tally[c] += 1
    else { // default: follow the champion's own identity
      const id = identityOf(champs[i])
      const best: [Concept, number][] = [['early', id.lane], ['scale', id.scaling], ['split', id.side], ['objective', id.obj], ['poke', id.siege]]
      tally[best.sort((a, b) => b[1] - a[1])[0][0]] += 0.5
    }
  })
  const [concept, n] = (Object.entries(tally) as [Concept, number][]).sort((a, b) => b[1] - a[1])[0]
  return { concept, coherence: Math.min(1, n / Math.max(1, styles.length)) }
}

/** What a team concept does to the whole team (early/late power, event weights). */
export interface ConceptFx { early: number; late: number; gank: number; split: number; objective: number; siege: number; fight: number }
const CF = (o: Partial<ConceptFx>): ConceptFx => ({ early: 1, late: 1, gank: 1, split: 1, objective: 1, siege: 1, fight: 1, ...o })
export const CONCEPT_FX: Record<Concept, ConceptFx> = {
  early: CF({ early: 1.02, late: 0.985, gank: 1.25, fight: 1.1 }),
  objective: CF({ objective: 1.25, gank: 1.05 }),
  scale: CF({ early: 0.985, late: 1.025, gank: 0.85 }),
  split: CF({ split: 1.6, fight: 0.95, objective: 0.9 }),
  poke: CF({ siege: 1.35, fight: 0.97 }),
}

/**
 * Concepts have no rock-paper-scissors table: in real LCK games no comp type beats another by a measurable margin (see typeMatchup), so a concept's matchup is only
 * its timing (early/late power in CONCEPT_FX: the early team leads first, the scaling team is stronger late) and its event weights.
 * Team strength multiplier from how coherent the five styles are (+-0.75%).
 */
export function planFactor(mine: TeamPlan, _theirs: TeamPlan): number {
  return 1 + 0.015 * (mine.coherence - 0.5) * 2 * 0.5
}

export interface Tactics { styles: Record<string, Style> }
