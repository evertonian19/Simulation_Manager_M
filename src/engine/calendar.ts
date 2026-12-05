// The competition calendar of one year: LCK Cup -> First Stand -> regular season 1-2R -> Road to MSI / Road to EWC -> MSI -> EWC -> KeSPA Cup ->
// regular season 3-4R (Legend / Rise) -> playoffs -> Worlds -> stove league. Pure functions over plain data; the store owns the clock.
import { INTL_FIELD, INTL_TEAMS, PLAYER_BY_ID, TEAMS, TEAM_BY_ID } from '../data'
import { buildPlayoffs, buildRegularSchedule, loserOf, resolvePlayoffs, seriesScore, standings, type Ref, type Row, type Series } from './league'
import { hashStr } from './rookies'
import type { GameSummary } from './series'

export type EventId = 'cup' | 'firststand' | 'regular1' | 'roadmsi' | 'roadewc' | 'msi' | 'ewc' | 'kespa' | 'regular2' | 'playoffs' | 'worlds' | 'stove'
export interface EventResult { champion: string; runnerUp?: string; /** Teams that reached this event's next stage, best first (used for qualification). */ placements: string[] }
export interface CalEvent {
  id: EventId; name: string; months: string; kind: 'league' | 'groups' | 'bracket' | 'rest'
  status: 'pending' | 'active' | 'done'
  teams: string[]; series: Series[]
  /** Group stage: the groups, and how many of each advance. */
  groups?: string[][]; advance?: number
  /** Knockout seeds once known. */
  seeds?: string[]
  result?: EventResult
}
export interface YearState { seed: number; year: number; events: CalEvent[]; cursor: number; prevChampion: string | null }

const ORDER: { id: EventId; name: string; months: string; kind: CalEvent['kind'] }[] = [
  { id: 'cup', name: 'LCK컵', months: '1~3월', kind: 'groups' },
  { id: 'firststand', name: '퍼스트 스탠드', months: '3월', kind: 'groups' },
  { id: 'regular1', name: '정규 1~2R', months: '4~6월', kind: 'league' },
  { id: 'roadmsi', name: 'Road to MSI', months: '6월', kind: 'bracket' },
  { id: 'roadewc', name: 'Road to EWC', months: '5~6월', kind: 'bracket' },
  { id: 'msi', name: 'MSI', months: '6~7월', kind: 'groups' },
  { id: 'ewc', name: 'EWC', months: '7~8월', kind: 'groups' },
  { id: 'kespa', name: 'KeSPA컵', months: '7~8월', kind: 'bracket' },
  { id: 'regular2', name: '정규 3~4R (레전드·라이즈)', months: '7~8월', kind: 'league' },
  { id: 'playoffs', name: '플레이오프', months: '8~9월', kind: 'bracket' },
  { id: 'worlds', name: '월즈', months: '10~11월', kind: 'groups' },
  { id: 'stove', name: '스토브리그', months: '11월', kind: 'rest' },
]
export const EVENT_NAME: Record<EventId, string> = Object.fromEntries(ORDER.map((e) => [e.id, e.name])) as Record<EventId, string>
export const LCK_IDS = TEAMS.map((t) => t.id)
export const isLck = (id: string) => LCK_IDS.includes(id)

// ---- helpers ----
const S = (seed: number): Ref => ({ seed }), W = (winner: string): Ref => ({ winner })
const mk = (id: string, label: string, slots: [Ref, Ref], round: number, bestOf: 1 | 3 | 5): Series => ({ id, stage: 'playoff', round, label, a: null, b: null, bestOf, games: [], slots })
const avgOvr = (t: string) => { const r = TEAM_BY_ID[t].roster.map((id) => PLAYER_BY_ID[id].overall); return r.reduce((a, b) => a + b, 0) / r.length }
/** Average overall of a club's starters: used to deal groups and pick the strongest foreign clubs. */
export const strength = (teamId: string) => avgOvr(teamId)

const scope = (id: EventId, list: Series[]): Series[] => {
  const pre = (x: string) => `${id}:${x}`
  const ref = (r: Ref): Ref => ('winner' in r ? { winner: pre(r.winner) } : 'loser' in r ? { loser: pre(r.loser) } : r)
  return list.map((s) => ({ ...s, id: pre(s.id), event: id, slots: s.slots && [ref(s.slots[0]), ref(s.slots[1])] }))
}

/** Round robin with a bye for odd sizes (circle method); `double` mirrors the second half. */
export function roundRobin(teams: string[], bestOf: 1 | 3 | 5, double: boolean, group = 0): Series[] {
  const arr: (string | null)[] = teams.length % 2 ? [...teams, null] : [...teams]
  const n = arr.length, rounds: [string, string][][] = []
  for (let r = 0; r < n - 1; r++) {
    const pairs: [string, string][] = []
    for (let i = 0; i < n / 2; i++) {
      const x = arr[i], y = arr[n - 1 - i]
      if (x && y) pairs.push(r % 2 ? [y, x] : [x, y])
    }
    rounds.push(pairs)
    arr.splice(1, 0, arr.pop() as string | null)
  }
  const all = double ? [...rounds, ...rounds.map((rd) => rd.map(([x, y]) => [y, x] as [string, string]))] : rounds
  return all.flatMap((pairs, r) => pairs.map(([a, b], i) => ({ id: `G${group}-${r + 1}-${i + 1}`, stage: 'regular' as const, round: r + 1, label: `조별 ${r + 1}일차`, a, b, bestOf, games: [], group })))
}

/** Deal teams (strongest first) into groups in snake order so every group has a similar level. */
export function dealGroups(teams: string[], count: number): string[][] {
  const sorted = [...teams].sort((a, b) => strength(b) - strength(a))
  const groups: string[][] = Array.from({ length: count }, () => [])
  sorted.forEach((t, i) => { const row = Math.floor(i / count), col = i % count; groups[row % 2 ? count - 1 - col : col].push(t) })
  return groups
}

const KO4 = (bo: 1 | 3 | 5, fbo: 1 | 3 | 5): Series[] => [mk('SF1', '준결승', [S(1), S(4)], 1, bo), mk('SF2', '준결승', [S(2), S(3)], 1, bo), mk('F', '결승', [W('SF1'), W('SF2')], 2, fbo)]
const KO8 = (bo: 1 | 3 | 5, fbo: 1 | 3 | 5): Series[] => [
  mk('Q1', '8강', [S(1), S(8)], 1, bo), mk('Q2', '8강', [S(4), S(5)], 1, bo), mk('Q3', '8강', [S(2), S(7)], 1, bo), mk('Q4', '8강', [S(3), S(6)], 1, bo),
  mk('SF1', '준결승', [W('Q1'), W('Q2')], 2, bo), mk('SF2', '준결승', [W('Q3'), W('Q4')], 2, bo), mk('F', '결승', [W('SF1'), W('SF2')], 3, fbo),
]
const KO6 = (): Series[] => [
  mk('P1', '1라운드', [S(3), S(6)], 1, 5), mk('P2', '1라운드', [S(4), S(5)], 1, 5),
  mk('SF1', '준결승', [S(1), W('P2')], 2, 5), mk('SF2', '준결승', [S(2), W('P1')], 2, 5), mk('F', '결승', [W('SF1'), W('SF2')], 3, 5),
]
const KO10 = (): Series[] => [
  mk('P1', '플레이-인', [S(7), S(10)], 1, 3), mk('P2', '플레이-인', [S(8), S(9)], 1, 3),
  mk('Q1', '8강', [S(1), W('P2')], 2, 3), mk('Q2', '8강', [S(2), W('P1')], 2, 3), mk('Q3', '8강', [S(3), S(6)], 2, 3), mk('Q4', '8강', [S(4), S(5)], 2, 3),
  mk('SF1', '준결승', [W('Q1'), W('Q3')], 3, 3), mk('SF2', '준결승', [W('Q2'), W('Q4')], 3, 3), mk('F', '결승', [W('SF1'), W('SF2')], 4, 5),
]

const table = (series: Series[], teams: string[]): Row[] => standings(series.map((s) => ({ ...s, stage: 'regular' as const })), teams)
const lckRank = (y: YearState, ...ids: EventId[]) => standings(ids.flatMap((id) => y.events.find((e) => e.id === id)!.series), LCK_IDS).map((r) => r.teamId)
const ev = (y: YearState, id: EventId) => y.events.find((e) => e.id === id)!
const uniq = <T,>(xs: T[]) => [...new Set(xs)]

/** Group stage + knockout event description. */
function groupsEvent(id: EventId, teams: string[], groups: number, advance: number, groupBo: 1 | 3, ko: 'ko4' | 'ko8', bo: 1 | 3 | 5, fbo: 1 | 3 | 5): Partial<CalEvent> {
  const g = dealGroups(teams, groups)
  const gs = g.flatMap((t, i) => roundRobin(t, groupBo, false, i))
  const koList = ko === 'ko4' ? KO4(bo, fbo) : KO8(bo, fbo)
  const offset = Math.max(...gs.map((s) => s.round))
  return { teams, groups: g, advance, series: scope(id, [...gs, ...koList.map((s) => ({ ...s, round: s.round + offset }))]) }
}

/** The teams of a (not yet started) event, and its schedule. Qualification rules live here. */
function build(y: YearState, id: EventId): Partial<CalEvent> {
  switch (id) {
    case 'cup': {
      const g = dealGroups(LCK_IDS, 2)
      const gs = g.flatMap((t, i) => roundRobin(t, 3, false, i))
      const off = Math.max(...gs.map((s) => s.round))
      const po = buildPlayoffs([]).map((s) => ({ ...s, round: s.round + off }))
      return { teams: LCK_IDS, groups: g, advance: 3, series: scope('cup', [...gs, ...po]) }
    }
    case 'firststand': {
      const top = ev(y, 'cup').result!.placements.slice(0, 2)
      return groupsEvent('firststand', [...top, ...INTL_FIELD.firststand], 2, 2, 1, 'ko4', 5, 5)
    }
    case 'regular1': return { teams: LCK_IDS, series: scope('regular1', buildRegularSchedule(LCK_IDS, y.seed)) }
    case 'roadmsi': {
      const seeds = lckRank(y, 'regular1').slice(0, 6)
      return { teams: seeds, seeds, series: scope('roadmsi', KO6()) }
    }
    case 'roadewc': {
      const direct = ewcDirect(y)
      const seeds = lckRank(y, 'regular1').filter((t) => !direct.includes(t)).slice(0, 4)
      return { teams: seeds, seeds, series: scope('roadewc', KO4(3, 3).map((s) => (s.id === 'F' ? { ...s, round: 2 } : s))) }
    }
    case 'msi': {
      const r = ev(y, 'roadmsi').result!
      return groupsEvent('msi', [...r.placements.slice(0, 2), ...INTL_FIELD.msi], 2, 4, 1, 'ko8', 5, 5)
    }
    case 'ewc': {
      const lck = uniq([...ewcDirect(y), ...ev(y, 'roadewc').result!.placements.slice(0, 2)])
      for (const t of lckRank(y, 'regular1')) if (lck.length < 4 && !lck.includes(t)) lck.push(t)
      const foreign = [...INTL_TEAMS].sort((a, b) => strength(b.id) - strength(a.id)).slice(0, 12).map((t) => t.id)
      return groupsEvent('ewc', [...lck, ...foreign], 4, 2, 1, 'ko8', 3, 5)
    }
    case 'kespa': {
      const seeds = lckRank(y, 'regular1')
      return { teams: seeds, seeds, series: scope('kespa', KO10()) }
    }
    case 'regular2': {
      const r = lckRank(y, 'regular1')
      const g = [[0, 3, 4, 7, 8], [1, 2, 5, 6, 9]].map((ix) => ix.map((i) => r[i]))
      return { teams: LCK_IDS, groups: g, series: scope('regular2', g.flatMap((t, i) => roundRobin(t, 3, true, i).map((s) => ({ ...s, label: `${i ? '라이즈' : '레전드'} ${s.round}라운드` })))) }
    }
    case 'playoffs': {
      const seeds = lckRank(y, 'regular1', 'regular2').slice(0, 6)
      return { teams: seeds, seeds, series: scope('playoffs', buildPlayoffs([])) }
    }
    case 'worlds': {
      const po = ev(y, 'playoffs').result!
      const lck = po.placements.slice(0, 3)
      if (isLck(ev(y, 'msi').result?.champion ?? '') && po.placements[3]) lck.push(po.placements[3]) // an LCK MSI title earns a fourth seed
      return groupsEvent('worlds', [...lck, ...INTL_FIELD.worlds], 4, 2, 1, 'ko8', 5, 5)
    }
    default: return { teams: [], series: [] }
  }
}
/** EWC direct entries: last year's LCK champion and the Road to MSI first seed. */
function ewcDirect(y: YearState): string[] {
  return uniq([y.prevChampion, ev(y, 'roadmsi').result?.champion].filter((t): t is string => !!t && isLck(t)))
}

const groupSeeds = (e: CalEvent): string[] => {
  const gs = e.series.filter((s) => s.group !== undefined)
  if (!e.groups || gs.some((s) => !s.winner)) return []
  const tabs = e.groups.map((g, i) => table(gs.filter((s) => s.group === i), g).map((r) => r.teamId))
  return Array.from({ length: e.advance! }, (_, k) => tabs.map((t) => t[k])).flat()
}

const finalOf = (e: CalEvent, id: string) => e.series.find((s) => s.id === `${e.id}:${id}`)

/** Result of a finished event: champion, runner-up and the best-first placements used for qualification. */
function resultOf(e: CalEvent): EventResult | undefined {
  if (e.kind === 'rest') return undefined
  if (e.kind === 'league') {
    const rows = standings(e.series, LCK_IDS)
    return { champion: rows[0].teamId, runnerUp: rows[1].teamId, placements: rows.map((r) => r.teamId) }
  }
  if (e.id === 'cup' || e.id === 'playoffs') {
    const p = (n: number) => finalOf(e, `P${n}`)!
    const f = p(10), third = loserOf(p(9)), fourth = loserOf(p(7))
    return { champion: f.winner!, runnerUp: loserOf(f)!, placements: [f.winner!, loserOf(f)!, third!, fourth!] }
  }
  const f = finalOf(e, 'F')!
  const sf = e.series.filter((s) => s.id.includes(':SF')).map((s) => loserOf(s)!)
  return { champion: f.winner!, runnerUp: loserOf(f)!, placements: [f.winner!, loserOf(f)!, ...sf] }
}

// ---- progression ----
export function newYear(seed: number, year: number, prevChampion: string | null): YearState {
  const events: CalEvent[] = ORDER.map((o) => ({ ...o, status: 'pending', teams: [], series: [] }))
  return settle({ seed, year, events, cursor: 0, prevChampion })
}

export const activeEvent = (y: YearState): CalEvent => y.events[Math.min(y.cursor, y.events.length - 1)]
export const allSeries = (y: YearState): Series[] => y.events.flatMap((e) => e.series)
/** Series that count towards the LCK table (1~2R and 3~4R). */
export const leagueSeries = (y: YearState): Series[] => [...ev(y, 'regular1').series, ...ev(y, 'regular2').series]
export const isStove = (y: YearState) => activeEvent(y).id === 'stove'

/** Resolve knockout slots, close finished events and open the next ones until something is playable (or the stove league starts). */
export function settle(y: YearState): YearState {
  const events = y.events.map((e) => ({ ...e }))
  const cur: YearState = { ...y, events }
  for (;;) {
    const e = events[cur.cursor]
    if (!e) return cur
    if (e.status === 'pending') Object.assign(e, build(cur, e.id), { status: 'active' as const })
    if (e.kind === 'bracket' && e.seeds) e.series = resolvePlayoffs(e.series, e.seeds)
    else if (e.kind === 'groups') {
      const seeds = groupSeeds(e)
      e.seeds = seeds
      e.series = resolvePlayoffs(e.series, seeds)
    }
    if (e.kind === 'rest') return cur
    if (e.series.every((s) => s.winner)) {
      e.status = 'done'
      e.result = resultOf(e)
      cur.cursor++
      continue
    }
    return cur
  }
}

/** The matches of the current day: the playable series (both teams known) of the earliest round. */
export function playableToday(y: YearState): Series[] {
  const e = activeEvent(y)
  const open = e.series.filter((s) => s.a && s.b && !s.winner)
  if (!open.length) return []
  const r = Math.min(...open.map((s) => s.round))
  return open.filter((s) => s.round === r)
}

const needed = (bo: number) => Math.ceil(bo / 2)
export function recordSeries(y: YearState, seriesId: string, games: GameSummary[]): YearState {
  return {
    ...y,
    events: y.events.map((e) => (e.series.some((s) => s.id === seriesId)
      ? { ...e, series: e.series.map((s) => {
          if (s.id !== seriesId) return s
          const wa = games.filter((g) => g.winner === s.a).length, wb = games.filter((g) => g.winner === s.b).length
          return { ...s, games, winner: wa >= needed(s.bestOf) ? s.a! : wb >= needed(s.bestOf) ? s.b! : undefined }
        }) }
      : e)),
  }
}

/** Simulate every match of today that the user does not play, then settle. */
export function playDay(y: YearState, sim: (s: Series, seed: number) => GameSummary[], userTeam: string | null): YearState {
  let cur = y
  for (const s of playableToday(y)) {
    if (userTeam && (s.a === userTeam || s.b === userTeam)) continue
    cur = recordSeries(cur, s.id, sim(s, hashStr(`${y.seed}:${y.year}:${s.id}`)))
  }
  return settle(cur)
}

/** Does `team` take part in an event, and how did it end for them? (for the calendar screen) */
export function standingIn(e: CalEvent, team: string): 'in' | 'out' | 'pending' {
  if (e.status === 'pending' && !e.teams.length) return 'pending'
  return e.teams.includes(team) ? 'in' : 'out'
}

export { seriesScore, table as groupTable }

/** Position of every series' matchday in play order (event order, then round): used to time-order messages. */
export function dayOrder(y: YearState): Map<string, number> {
  const idx = new Map<string, number>(), days = new Map<string, number>()
  y.events.forEach((e, ei) => {
    const rounds = [...new Set(e.series.map((s) => s.round))].sort((a, b) => a - b)
    rounds.forEach((r) => days.set(`${ei}:${r}`, days.size))
    e.series.forEach((s) => idx.set(s.id, days.get(`${ei}:${s.round}`)!))
  })
  return idx
}
export const worldsChampion = (y: YearState): string | null => y.events.find((e) => e.id === 'worlds')?.result?.champion ?? null
export const lckChampion = (y: YearState): string | null => y.events.find((e) => e.id === 'playoffs')?.result?.champion ?? null

/** "LCK컵 조별 3/5" style progress of the running event: matchdays finished out of all. */
export function eventProgress(y: YearState): { name: string; done: number; total: number } {
  const e = activeEvent(y)
  const rounds = [...new Set(e.series.map((s) => s.round))]
  const done = rounds.filter((r) => e.series.filter((s) => s.round === r).every((s) => s.winner)).length
  return { name: e.name, done, total: rounds.length }
}
