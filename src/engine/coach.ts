import { COACH_BY_TEAM } from '../data'
import type { Coach } from '../types'

export const coachOf = (teamId: string | null | undefined): Coach | undefined => (teamId ? COACH_BY_TEAM[teamId] : undefined)
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

/** Tactics bonus on macro play for a team's games (about -2%..+2%). */
export const coachEdge = (teamId: string): number => {
  const c = coachOf(teamId)
  return c ? clamp(((c.attrs.tactics - 60) / 60) * 0.02, -0.02, 0.02) : 0
}
/** 0..1 how much a coach's words land (motivation/leadership). */
export const influence = (c: Coach | undefined) => (c ? (c.attrs.leadership + c.attrs.motivation) / 200 : 0.6)
export const coachName = (c: Coach | undefined) => (c && !c.placeholder ? c.ign : '감독 미정')
