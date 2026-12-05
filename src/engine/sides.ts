// Map side and pick order of a game (measured from LCK drafts, see scripts/data/draft-patterns.ts -> sideSelection).
// 2026 rules: side and pick order are chosen separately. The first-pick team often plays RED (74% of 2026 games). After a loss the losing team chooses:
// it took first pick in 67% of the games and blue side in only 22% (first pick + red 58%, first pick + blue 9%, second pick + blue 13%, second pick + red 20%).
import patterns from '../data/draftPatterns.json'
import type { Rng } from './rng'
import type { Side } from '../types'

export interface Sides { blue: string; red: string; /** map side of the team that picks first */ first: Side }
/** What the loser of the previous game takes: first or second pick, blue or red side. */
export interface SideChoice { first: boolean; blue: boolean }

const S = (patterns as unknown as { sideSelection: Record<string, { byGame: { firstPickRed: number }[]; afterLoss: { firstPickRed: number; firstPickBlue: number; secondPickBlue: number; secondPickRed: number } }> }).sideSelection['2026']
export const GAME1_FIRST_RED = S.byGame[0].firstPickRed
export const AFTER_LOSS = S.afterLoss

/** The four options with the share of real losing teams that took each. */
export const SIDE_OPTIONS: (SideChoice & { share: number })[] = [
  { first: true, blue: false, share: AFTER_LOSS.firstPickRed },
  { first: true, blue: true, share: AFTER_LOSS.firstPickBlue },
  { first: false, blue: true, share: AFTER_LOSS.secondPickBlue },
  { first: false, blue: false, share: AFTER_LOSS.secondPickRed },
]

/** A losing AI team's choice, drawn from what real losing teams did. */
export function aiSideChoice(rng: Rng): SideChoice {
  let r = rng.next() * SIDE_OPTIONS.reduce((a, o) => a + o.share, 0)
  for (const o of SIDE_OPTIONS) { r -= o.share; if (r <= 0) return { first: o.first, blue: o.blue } }
  return { first: true, blue: false }
}

/** Game 1: who picks first is a coin flip; the first-pick team plays red about as often as in real games. */
export function firstGameSides(a: string, b: string, rng: Rng): Sides {
  const firstTeam = rng.chance(0.5) ? a : b, other = firstTeam === a ? b : a
  return rng.chance(GAME1_FIRST_RED) ? { blue: other, red: firstTeam, first: 'red' } : { blue: firstTeam, red: other, first: 'blue' }
}

/** Later games: the loser's choice decides both who is blue and who picks first. */
export function sidesAfterLoss(loser: string, other: string, c: SideChoice): Sides {
  const blue = c.blue ? loser : other, red = c.blue ? other : loser
  const firstTeam = c.first ? loser : other
  return { blue, red, first: firstTeam === blue ? 'blue' : 'red' }
}
