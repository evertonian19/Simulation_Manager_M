import { CHAMP_BY_ID } from '../data'
import type { Player, Pos, Side } from '../types'
import { ROLES } from '../types'

export type StepKind = 'ban' | 'pick'
export interface DraftStep { side: Side; kind: StepKind }

// Pro draft: ban 3+3, pick B1 R1 R2 B2 B3 R3, ban R4 B4 R5 B5, pick R4 B4 B5 R5.
export const DRAFT_ORDER: DraftStep[] = [
  ...(['blue', 'red', 'blue', 'red', 'blue', 'red'] as Side[]).map((side) => ({ side, kind: 'ban' as const })),
  ...(['blue', 'red', 'red', 'blue', 'blue', 'red'] as Side[]).map((side) => ({ side, kind: 'pick' as const })),
  ...(['red', 'blue', 'red', 'blue'] as Side[]).map((side) => ({ side, kind: 'ban' as const })),
  ...(['red', 'blue', 'blue', 'red'] as Side[]).map((side) => ({ side, kind: 'pick' as const })),
]

/** Pick order for a game: `first` is the MAP side of the team that picks first (2026 LCK: the first-pick team often plays red). Sides in a state are always map sides. */
export const orderFor = (first: Side): DraftStep[] => (first === 'blue' ? DRAFT_ORDER : DRAFT_ORDER.map((st) => ({ ...st, side: st.side === 'blue' ? 'red' as Side : 'blue' as Side })))
const RED_FIRST = orderFor('red')
export const orderOf = (d: { first?: Side }): DraftStep[] => (d.first === 'red' ? RED_FIRST : DRAFT_ORDER)
export const firstOf = (d: { first?: Side }): Side => d.first ?? 'blue'

export interface DraftState {
  /** Map side of the team that picks first (absent = blue). */
  first?: Side
  step: number
  bans: Record<Side, string[]>
  picks: Record<Side, string[]>
  /** Champions picked in earlier games of the series: unavailable to both teams (fearless). */
  locked: string[]
  /** Picks skipped on a timeout (the slot is filled automatically once the draft ends). */
  skips: Record<Side, number>
  /** Champions assigned automatically to fill skipped picks. */
  autoFilled: Record<Side, string[]>
  /** Player id for each pick index, set by the user's champion swaps (absent = automatic assignment). */
  assign?: Partial<Record<Side, string[]>>
  /** The 15 s swap window after the last pick is over (assign is final). */
  final?: boolean
  /** What each team (by team id) banned in the previous game of the series and whether it lost: real teams repeat about 40-45% of their bans. */
  prev?: Record<string, { bans: string[]; lost: boolean }>
}

export const newDraft = (locked: string[] = [], first: Side = 'blue', prev?: DraftState['prev']): DraftState => ({
  first, step: 0, bans: { blue: [], red: [] }, picks: { blue: [], red: [] }, locked: [...locked],
  skips: { blue: 0, red: 0 }, autoFilled: { blue: [], red: [] }, ...(prev ? { prev } : {}),
})

/** The carry-over a finished game leaves for the next draft of the series. */
export const carryOver = (g: { blueTeam: string; redTeam: string; bans: { blue: string[]; red: string[] }; winner: string }): NonNullable<DraftState['prev']> => ({
  [g.blueTeam]: { bans: [...g.bans.blue], lost: g.winner !== g.blueTeam },
  [g.redTeam]: { bans: [...g.bans.red], lost: g.winner !== g.redTeam },
})

export const isDone = (d: DraftState) => d.step >= DRAFT_ORDER.length
export const currentStep = (d: DraftState): DraftStep | null => (isDone(d) ? null : orderOf(d)[d.step])

export function unavailable(d: DraftState): Set<string> {
  return new Set([...d.locked, ...d.bans.blue, ...d.bans.red, ...d.picks.blue, ...d.picks.red].filter(Boolean))
}

export function canSelect(d: DraftState, champId: string): boolean {
  return !!CHAMP_BY_ID[champId] && !unavailable(d).has(champId) && !isDone(d)
}

/** Returns a new state; throws on an illegal action. */
export function applyAction(d: DraftState, champId: string): DraftState {
  const step = currentStep(d)
  if (!step) throw new Error('draft finished')
  if (!canSelect(d, champId)) throw new Error(`illegal champion: ${champId}`)
  const next: DraftState = {
    first: d.first, step: d.step + 1, locked: d.locked, skips: { ...d.skips }, autoFilled: d.autoFilled, assign: d.assign, prev: d.prev,
    bans: { blue: [...d.bans.blue], red: [...d.bans.red] },
    picks: { blue: [...d.picks.blue], red: [...d.picks.red] },
  }
  ;(step.kind === 'ban' ? next.bans : next.picks)[step.side].push(champId)
  return next
}

/** Timeout: the step passes without a selection. A skipped ban stays empty ('') like in the real client. */
export function skipAction(d: DraftState): DraftState {
  const step = currentStep(d)
  if (!step) throw new Error('draft finished')
  const next: DraftState = {
    first: d.first, step: d.step + 1, locked: d.locked, skips: { ...d.skips }, autoFilled: d.autoFilled, assign: d.assign, prev: d.prev,
    bans: { blue: [...d.bans.blue], red: [...d.bans.red] },
    picks: { blue: [...d.picks.blue], red: [...d.picks.red] },
  }
  if (step.kind === 'ban') next.bans[step.side].push('')
  else next.skips[step.side]++
  return next
}

/** Fearless carry-over: picks of finished games lock for the rest of the series. */
export const lockAfterGame = (locked: string[], blue: string[], red: string[]) => [...new Set([...locked, ...blue, ...red])]

export interface RoleFit { pos: Pos; champId: string; playerId: string }

/** Best champion→player assignment (120 permutations) maximizing mastery and position fit. */
export function assignRoles(
  champIds: string[],
  players: { id: string; role: Pos; pool: Record<string, number>; overall: number }[],
): RoleFit[] {
  const perms = (arr: number[]): number[][] =>
    arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p]))
  const score = (champ: string, p: (typeof players)[number]) => {
    const c = CHAMP_BY_ID[champ]
    const posFit = c.positions[0] === p.role ? 1 : c.positions.includes(p.role) ? 0.8 : 0.35
    const mastery = p.pool[champ] ?? Math.max(25, p.overall - 45)
    return mastery * posFit - (c.positions.includes(p.role) ? 0 : 150) // an off-role placement only happens when no legal arrangement exists
  }
  let best: number[] = [], bestScore = -1
  for (const perm of perms(champIds.map((_, i) => i))) {
    const s = perm.reduce((acc, ci, pi) => acc + score(champIds[ci], players[pi]), 0)
    if (s > bestScore) { bestScore = s; best = perm }
  }
  return players.map((p, pi) => ({ pos: p.role, playerId: p.id, champId: champIds[best[pi]] }))
}

const fitScore = (champId: string, p: Pick<Player, 'role' | 'pool' | 'overall'>) => {
  const c = CHAMP_BY_ID[champId]
  const posFit = c.positions[0] === p.role ? 1 : c.positions.includes(p.role) ? 0.85 : 0.3
  return (p.pool[champId] ?? Math.max(20, p.overall - 50)) * posFit
}

/**
 * Which player plays each pick (same order as `picks`). Manual swaps win; the rest is assigned greedily while the
 * draft is running and optimally (assignRoles, what the match uses) once all five picks are in.
 */
export function slotPlayers(picks: string[], roster: Player[], manual?: string[]): Player[] {
  const fixed = (manual ?? []).slice(0, picks.length).map((id) => roster.find((p) => p.id === id)).filter((p): p is Player => !!p)
  const left = roster.filter((p) => !fixed.includes(p))
  const rest = picks.slice(fixed.length)
  if (picks.length === 5 && rest.length === left.length && rest.length > 1) {
    const fits = assignRoles(rest, left)
    return [...fixed, ...rest.map((c) => left.find((p) => p.id === fits.find((f) => f.champId === c)!.playerId)!)]
  }
  const out = [...fixed]
  for (const id of rest) {
    let bi = 0, bs = -1
    left.forEach((p, i) => { const s = fitScore(id, p); if (s > bs) { bs = s; bi = i } })
    out.push(left.splice(bi, 1)[0])
  }
  return out
}

/**
 * Pick-order binding: pick i belongs to the roster's i-th player (TOP, JGL, MID, ADC, SUP) until teams swap. Later picks never move earlier owners;
 * `slotPlayers` (the AI's role inference above) is only used by the AI and for the automatic optimum of teams that never swapped.
 */
export function ownerPlayers(picks: string[], roster: Player[], manual?: string[]): Player[] {
  return picks.map((_, i) => roster.find((p) => p.id === manual?.[i]) ?? roster[i])
}

/** Swaps the players of two picks (champions trade owners). Returns a new state. */
export function swapAction(d: DraftState, side: Side, i: number, j: number, roster: Player[]): DraftState {
  const cur = ownerPlayers(d.picks[side], roster, d.assign?.[side]).map((p) => p.id)
  if (i === j || i < 0 || j < 0 || i >= cur.length || j >= cur.length) return d
  ;[cur[i], cur[j]] = [cur[j], cur[i]]
  return { ...d, assign: { ...d.assign, [side]: cur } }
}

/** The AI's arrangement after the draft: the champion→player assignment with the best mastery and position fit (same as the match optimum). */
export function arrangeBest(d: DraftState, side: Side, roster: Player[]): DraftState {
  const picks = d.picks[side]
  if (picks.length !== 5) return d
  const fits = assignRoles(picks, roster)
  return { ...d, assign: { ...d.assign, [side]: picks.map((c) => fits.find((f) => f.champId === c)!.playerId) } }
}

/** Players per pick for the match: the finalized (swapped/arranged) assignment if there is one, otherwise the optimum. */
export const finalPlayers = (d: DraftState, side: Side, roster: Player[]): Player[] =>
  d.assign?.[side]?.length === 5 ? ownerPlayers(d.picks[side], roster, d.assign[side]) : slotPlayers(d.picks[side], roster)
export { ROLES }
