import { CHAMP_BY_ID } from '../data'
import type { Traits } from '../types'
import patterns from '../data/draftPatterns.json'

export type CompType = 'teamfight' | 'pick' | 'split' | 'poke' | 'snowball' | 'scaling'
export const COMP_LABEL: Record<CompType, string> = {
  teamfight: '한타', pick: '픽/암살', split: '스플릿', poke: '포킹', snowball: '초반 스노우볼', scaling: '후반 스케일링',
}
export interface CompProfile {
  traits: Traits               // per-champion average
  ap: number                   // share of AP damage 0..1
  type: CompType
  phase: { early: number; mid: number; late: number }
  dmgBalance: number           // 0 (one-dimensional) .. 1 (balanced)
}

/** Raw style scores of a comp (before normalisation). */
export function compScores(traits: Traits): Record<CompType, number> {
  return {
    teamfight: traits.engage * 1.2 + traits.peel * 0.5 + traits.scaling * 0.3,
    pick: traits.pick * 1.4 + traits.burst * 0.6,
    split: traits.splitPush * 1.8 + traits.scaling * 0.3,
    poke: traits.poke * 1.5 + traits.objective * 0.3,
    snowball: traits.early * 1.5 + traits.burst * 0.4,
    scaling: traits.scaling * 1.4 + traits.peel * 0.4,
  }
}
/** Mean and spread of every style score over real LCK 2025-26 comps (scripts/data/draft-patterns.ts); a comp's type is the style it exceeds the real average in the most. */
export const compNorm = ((patterns as unknown as { compNorm?: Record<CompType, { mean: number; sd: number }> }).compNorm) ??
  ({ teamfight: { mean: 9, sd: 1 }, pick: { mean: 10.5, sd: 1 }, split: { mean: 9, sd: 1 }, poke: { mean: 10, sd: 1 }, snowball: { mean: 11, sd: 1 }, scaling: { mean: 12, sd: 1 } } as Record<CompType, { mean: number; sd: number }>)

/**
 * Strength of a comp style in a fight, fitted so that every style wins about as often as it does in 17k real major-league games (51-52% for split / snowball,
 * 49% for poke / pick / scaling, scripts/calibrate-sim.ts prints the comparison). The styles differ in WHERE they win (catches, side lanes, sieges, late fights), not in how often.
 */
export const STYLE_EDGE: Record<CompType, number> = { teamfight: 0.96, pick: 0.95, split: 1.07, poke: 1, snowball: 1, scaling: 1.02 }

export function analyzeComp(champIds: string[]): CompProfile {
  const keys: (keyof Traits)[] = ['engage', 'peel', 'poke', 'pick', 'splitPush', 'scaling', 'early', 'burst', 'sustain', 'objective']
  const traits = Object.fromEntries(keys.map((k) => [k, 0])) as unknown as Traits
  let ap = 0
  const n = Math.max(1, champIds.length)
  for (const id of champIds) {
    const c = CHAMP_BY_ID[id]
    if (!c) continue
    for (const k of keys) traits[k] += c.traits[k] / n
    ap += c.dmg === 'AP' ? 1 : c.dmg === 'MIXED' ? 0.5 : 0
  }
  const apShare = ap / n
  const dmgBalance = 1 - Math.abs(apShare - 0.4) / 0.6 // ideal ~40% AP

  const scores = compScores(traits)
  const type = (Object.keys(scores) as CompType[]).sort((x, y) => (scores[y] - compNorm[y].mean) / compNorm[y].sd - (scores[x] - compNorm[x].mean) / compNorm[x].sd)[0]
  const phase = {
    early: traits.early * 0.7 + traits.burst * 0.2 + traits.pick * 0.1,
    mid: traits.engage * 0.3 + traits.objective * 0.3 + traits.pick * 0.2 + traits.poke * 0.2,
    late: traits.scaling * 0.6 + traits.peel * 0.2 + traits.sustain * 0.2,
  }
  return { traits, ap: apShare, type, phase, dmgBalance: Math.max(0, Math.min(1, dmgBalance)) }
}

/**
 * Positive when comp type A has beaten comp type B more often than not in real LCK 2025-26 games (win rate shrunk towards 50% by 200 games, in win-rate units,
 * capped at +-0.03). Antisymmetric by construction.
 */
const TW = ((patterns as unknown as { typeWin?: Record<string, Record<string, [number, number]>> }).typeWin) ?? {}
export function typeMatchup(a: CompType, b: CompType): number {
  const [games, wins] = TW[a]?.[b] ?? [0, 0] // the other direction is the mirror image, so one row is enough
  return Math.max(-0.03, Math.min(0.03, (wins + 100) / (games + 200) - 0.5))
}
