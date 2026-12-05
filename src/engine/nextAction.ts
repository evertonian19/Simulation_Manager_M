import { TEAM_BY_ID } from '../data'
import type { Season } from '../store/gameStore'
import { activeEvent, eventProgress, isStove, playableToday } from './calendar'

export interface NextAction {
  kind: 'newSeason' | 'match' | 'sim'
  label: string
  sub: string
  /** Opponent team id for a match. */
  opponent?: string
}

/** What the big "continue" button does right now (shared by the top bar and the home screen). */
export function nextAction(season: Season, userTeam: string): NextAction {
  const cal = season.cal
  if (isStove(cal)) return { kind: 'newSeason', label: '새 시즌', sub: '스토브리그 · 한 해가 끝났습니다' }
  const mine = playableToday(cal).find((s) => s.a === userTeam || s.b === userTeam)
  if (mine) {
    const opp = mine.a === userTeam ? mine.b! : mine.a!
    return { kind: 'match', label: `경기 시작 vs ${TEAM_BY_ID[opp].short}`, sub: `${activeEvent(cal).name} · ${mine.label} · Bo${mine.bestOf}${mine.bestOf > 1 ? ' 피어리스' : ''}`, opponent: opp }
  }
  const p = eventProgress(cal)
  const inEvent = activeEvent(cal).teams.includes(userTeam)
  return { kind: 'sim', label: '일정 진행', sub: inEvent ? `${p.name} · 이번 경기일은 휴식입니다` : `${p.name} · 우리 팀은 참가하지 않습니다` }
}
