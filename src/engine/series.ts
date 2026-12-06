import { CHAMPIONS, INTL_PLAYERS, PLAYERS, TEAM_BY_ID } from '../data'
import { aiChoose, openPlayers } from '../ai/draftAI'
import { chooseTactics } from '../ai/tacticsAI'
import type { Style } from './tactics'
import { applyAction, carryOver, currentStep, skipAction, unavailable, firstOf, isDone, lockAfterGame, finalPlayers, newDraft, type DraftState } from './draft'
import { aiSideChoice, firstGameSides, sidesAfterLoss } from './sides'
import { applyGame, readinessMap, type CondMap } from './condition'
import { coachEdge } from './coach'
import { simulateMatch, type MatchResult, type MatchSetup, type PartResult } from './matchSim'
import { Rng } from './rng'
import { ROLES, type Patch, type Player, type Side } from '../types'

export const rosterOf = (teamId: string): Player[] => (TEAM_BY_ID[teamId]?.region && TEAM_BY_ID[teamId].region !== 'LCK' ? INTL_PLAYERS : PLAYERS).filter((p) => p.team === teamId)

export interface GameSummary {
  blueTeam: string; redTeam: string; /** map side of the team that picked first (absent in old saves = blue) */ firstSide?: Side; winner: string; winnerSide: Side; duration: number
  kills: [number, number]; gold: [number, number]; towers: [number, number]; dragons: [number, number]; barons: [number, number]
  picks: { blue: string[]; red: string[] }; bans: { blue: string[]; red: string[] }
  parts: PartResult[]; mvp: number; patchId: string; seed: number
}

export function summarize(r: MatchResult, d: DraftState): GameSummary {
  const f = r.frames[r.frames.length - 1]
  return {
    blueTeam: r.blueTeamId, redTeam: r.redTeamId, firstSide: firstOf(d), winner: r.winner === 'blue' ? r.blueTeamId : r.redTeamId, winnerSide: r.winner,
    duration: r.duration, kills: f.teamKills, gold: f.teamGold, towers: f.towers, dragons: f.dragons, barons: f.barons,
    picks: d.picks, bans: d.bans, parts: r.parts, mvp: r.mvp, patchId: r.patchId, seed: r.seed,
  }
}

export function aiDraftStep(d: DraftState, blueId: string, redId: string, patch: Patch, rng: Rng): DraftState {
  const side: Side = currentStep(d)!.side
  const mine = rosterOf(side === 'blue' ? blueId : redId), theirs = rosterOf(side === 'blue' ? redId : blueId)
  return applyAction(d, aiChoose({ d, side, patch, rng, mine, theirs }))
}

/**
 * The AI's turn that can never stall: if the normal choice throws or does not advance the draft, a legal champion is taken instead
 * (best mastery for the next open player on a pick, the first free champion on a ban); with nothing legal the step is skipped.
 * Always returns a state with `step + 1`.
 */
export function aiTurnSafe(d: DraftState, blueId: string, redId: string, patch: Patch, rng: Rng): DraftState {
  try {
    const n = aiDraftStep(d, blueId, redId, patch, rng)
    if (n.step === d.step + 1) return n
  } catch (e) { console.warn('draft AI fallback', e) }
  const step = currentStep(d)
  if (!step) return d
  try {
    const taken = unavailable(d)
    const free = CHAMPIONS.filter((c) => !taken.has(c.id))
    if (!free.length) return skipAction(d)
    let pick = free[0].id
    if (step.kind === 'pick') {
      const mine = rosterOf(step.side === 'blue' ? blueId : redId)
      const open = openPlayers(d.picks[step.side], mine)
      const score = (id: string) => Math.max(0, ...open.map((p) => p.pool?.[id] ?? 0))
      pick = free.reduce((a, c) => (score(c.id) > score(a.id) ? c : a), free[0]).id
    }
    return applyAction(d, pick)
  } catch (e) { console.warn('draft AI fallback 2', e); return skipAction(d) }
}

export interface SetupExtras { tactics?: Record<string, Style>; concept?: MatchSetup['concept']; confidence?: Record<string, number>; condition?: Record<string, number>; focus?: MatchSetup['focus']; growth?: MatchSetup['growth']; coachEdge?: MatchSetup['coachEdge'] }

export function setupFromDraft(blueId: string, redId: string, d: DraftState, patch: Patch, seed: number, extras: SetupExtras = {}): MatchSetup {
  // slots in role order (TOP..SUP); who plays which champion comes from slotPlayers (optimal unless the user swapped)
  const slots = (t: string, side: Side, picks: string[]) => {
    const roster = rosterOf(t), who = finalPlayers(d, side, roster)
    return roster.map((p) => ({ playerId: p.id, champId: picks[who.indexOf(p)] }))
  }
  const blue = { teamId: blueId, slots: slots(blueId, 'blue', d.picks.blue) }, red = { teamId: redId, slots: slots(redId, 'red', d.picks.red) }
  // styles the manager set are kept; every player without one gets the AI's choice (the opponent, and both teams in auto-simulated games)
  const tactics: Record<string, Style> = { ...extras.tactics }
  for (const [id, f] of Object.entries(extras.focus ?? {})) tactics[id] ??= f // the locker-room instruction counts as the player's style
  const view = (t: typeof blue) => t.slots.map((x, i) => ({ playerId: x.playerId, champId: x.champId, role: ROLES[i] }))
  ;([['blue', blue, red], ['red', red, blue]] as const).forEach(([sd, me, foe], k) => {
    if (me.slots.every((x) => tactics[x.playerId])) return
    const ai = chooseTactics(me.teamId, view(me), view(foe), new Rng(seed * 131 + k * 17 + 5))
    for (const x of me.slots) tactics[x.playerId] ??= ai[x.playerId]
    void sd
  })
  return { blue, red, patch, seed, coachEdge: { blue: coachEdge(blueId), red: coachEdge(redId) }, ...extras, tactics }
}

/** Fully automatic game (both drafts by AI). Used for matches the user does not play. */
export function simulateAutoGame(blueId: string, redId: string, locked: string[], patch: Patch, seed: number, condition?: Record<string, number>, first: Side = 'blue', prev?: DraftState['prev']) {
  const rng = new Rng(seed)
  let d = newDraft(locked, first, prev)
  while (!isDone(d)) d = aiDraftStep(d, blueId, redId, patch, rng)
  const result = simulateMatch(setupFromDraft(blueId, redId, d, patch, seed, { condition }))
  return { result, draft: d, summary: summarize(result, d) }
}

/**
 * Plays a whole series automatically with fearless draft. 2026 rules (measured, see sides.ts): the first-pick team often plays red, and the loser of the
 * previous game chooses first/second pick and side the way real losing teams did.
 * With `cond` the players' condition/morale is used and wears down game by game inside the series (the caller persists it with applyGame).
 */
export function simulateAutoSeries(a: string, b: string, bestOf: 1 | 3 | 5, patch: Patch, seed: number, cond?: CondMap): GameSummary[] {
  const need = Math.ceil(bestOf / 2), wins: Record<string, number> = { [a]: 0, [b]: 0 }
  const games: GameSummary[] = []
  let locked: string[] = []
  let prev: DraftState['prev']
  let sides = firstGameSides(a, b, new Rng(seed))
  let map = cond
  for (let g = 0; wins[a] < need && wins[b] < need; g++) {
    const { blue, red } = sides
    const { summary } = simulateAutoGame(blue, red, locked, patch, seed * 31 + g + 1, map && readinessMap(map, [blue, red]), sides.first, prev)
    if (map) map = applyGame(map, summary.parts, summary.winnerSide, summary.duration / 60)
    games.push(summary)
    wins[summary.winner]++
    locked = lockAfterGame(locked, summary.picks.blue, summary.picks.red)
    prev = carryOver(summary)
    const loser = summary.winner === a ? b : a
    sides = sidesAfterLoss(loser, summary.winner, aiSideChoice(new Rng(seed * 97 + g + 3)))
  }
  return games
}
