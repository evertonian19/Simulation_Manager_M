// Style and concept choice for AI-managed teams (the opponent in the user's match and every auto-simulated match).
// Each player gets the style that fits his champion's identity and his own attributes; a good coach also lines the styles up behind one concept. Noise keeps teams from always choosing the same thing.
import { COACH_BY_TEAM, PLAYER_BY_ID } from '../data'
import { availableStyles, conceptOf, identityOf, type Concept, type Style } from '../engine/tactics'
import type { Rng } from '../engine/rng'
import type { Pos } from '../types'

export interface TacticsSlot { playerId: string; champId: string; role: Pos }
/** Style that pulls a player towards a concept (used when the coach builds a coherent plan). */
const FOR_CONCEPT: Record<Concept, Style[]> = { early: ['lane', 'tempo', 'pick'], objective: ['objective', 'fight'], scale: ['scale'], split: ['split', 'side'], poke: ['fight'] }

export function styleScore(style: Style, champId: string, a: { laning: number; teamfight: number; macro: number; mechanics: number }): number {
  const id = identityOf(champId)
  switch (style) {
    case 'lane': return id.lane + (a.laning - 60) / 20
    case 'tempo': return (id.pick + id.lane) / 2 + (a.mechanics - 60) / 20
    case 'scale': return id.scaling
    case 'side': return id.side + (a.macro - 60) / 25
    case 'split': return id.side - 0.8 + (a.macro - 60) / 15
    case 'fight': return id.fight + (a.teamfight - 60) / 15
    case 'objective': return id.obj + (a.macro - 60) / 12
    case 'pick': return id.pick + (a.mechanics - 60) / 15
    default: return 4.6
  }
}

/** Styles for one team: `mine` in role order, `theirs` = the opposing slots (their champions are known after the draft). */
export function chooseTactics(teamId: string, mine: TacticsSlot[], theirs: TacticsSlot[], rng: Rng): Record<string, Style> {
  void theirs // the opponent's picks no longer steer the plan: no concept beats another in real games
  const coach = COACH_BY_TEAM[teamId]?.attrs.tactics ?? 60
  const noise = 1.3 - coach / 100 // a better coach is less random
  const out: Record<string, Style> = {}
  for (const s of mine) {
    const a = PLAYER_BY_ID[s.playerId].attrs
    const scored = availableStyles(s.champId, s.role).map((st) => ({ st, v: styleScore(st, s.champId, a) + rng.range(0, noise) }))
    out[s.playerId] = scored.sort((x, y) => y.v - x.v)[0].st
  }
  // a good coach makes the plan coherent: the players whose style does not fit the team's leading concept switch to one that does (a coherent plan is worth a little, see planFactor)
  if (rng.chance(clampP((coach - 40) / 90))) {
    const lead = conceptOf(mine.map((s) => out[s.playerId]), mine.map((s) => s.champId)).concept
    const cands = mine.flatMap((s) => availableStyles(s.champId, s.role).filter((st) => FOR_CONCEPT[lead].includes(st) && out[s.playerId] !== st)
      .map((st) => ({ s, st, v: styleScore(st, s.champId, PLAYER_BY_ID[s.playerId].attrs) }))).sort((x, y) => y.v - x.v)
    const used = new Set<string>()
    for (const c of cands) { if (used.size >= 2) break; if (used.has(c.s.playerId)) continue; used.add(c.s.playerId); out[c.s.playerId] = c.st }
  }
  return out
}
const clampP = (n: number) => Math.max(0, Math.min(0.85, n))
