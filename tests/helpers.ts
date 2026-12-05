import { PATCHES } from '../src/data'
import { rosterOf, setupFromDraft, type SetupExtras } from '../src/engine/series'
import { aiChoose } from '../src/ai/draftAI'
import { DRAFT_ORDER, applyAction, assignRoles, isDone, newDraft } from '../src/engine/draft'
import { simulateMatch, type MatchResult, type MatchSetup } from '../src/engine/matchSim'
import { Rng } from '../src/engine/rng'
import type { Side } from '../src/types'

export const roster = (t: string) => rosterOf(t)

/** AI-drafted game between two teams; `extra` adds condition / focus to the match setup. */
export function playGame(blueId: string, redId: string, seed: number, extra: SetupExtras = {}): MatchResult {
  const rng = new Rng(seed)
  let d = newDraft()
  while (!isDone(d)) {
    const side: Side = DRAFT_ORDER[d.step].side
    d = applyAction(d, aiChoose({ d, side, patch: PATCHES[0], rng, mine: roster(side === 'blue' ? blueId : redId), theirs: roster(side === 'blue' ? redId : blueId) }))
  }
  return simulateMatch(setupFromDraft(blueId, redId, d, PATCHES[0], seed, extra))
}
