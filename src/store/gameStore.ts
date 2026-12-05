import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { ACADEMY, PATCHES, PLAYERS, TEAMS } from '../data'
import { loserOf, seriesScore, type Series } from '../engine/league'
import { allSeries, isStove, lckChampion, newYear, playableToday, recordSeries, settle, worldsChampion, type EventId, type YearState } from '../engine/calendar'
import { carryOver, lockAfterGame, newDraft, type DraftState } from '../engine/draft'
import { generatePatch } from '../engine/meta'
import type { MatchResult } from '../engine/matchSim'
import { Rng, newSeed } from '../engine/rng'
import { simulateAutoSeries, summarize, type GameSummary } from '../engine/series'
import { aiSideChoice, firstGameSides, sidesAfterLoss, type SideChoice } from '../engine/sides'
import { applyGame, restRound, type CondMap } from '../engine/condition'
import { applyTalk, type TalkOutcome } from '../engine/teamTalk'
import { coachOf } from '../engine/coach'
import { developRound, type Growth, type TrainFocus } from '../engine/development'
import { hashStr, makeRookie, rookieRealName } from '../engine/rookies'
import { ROLES, type Patch, type Player, type Side } from '../types'
import type { Concept, Style } from '../engine/tactics'

export type Screen = 'title' | 'dashboard' | 'draft' | 'sides' | 'match' | 'post' | 'locker' | 'inbox' | 'squad' | 'opposition' | 'fixtures' | 'competition' | 'meta' | 'scouting'
  | 'academy' | 'calendar'
  | 'standings' | 'roster' | 'schedule' // legacy ids (old saves / links) map to the new ones in go()
/** Screens inside the management shell (the only ones the back/forward history tracks). */
export const SHELL_SCREENS: Screen[] = ['dashboard', 'inbox', 'squad', 'academy', 'opposition', 'fixtures', 'calendar', 'competition', 'meta', 'scouting']
const ALIAS: Partial<Record<Screen, Screen>> = { standings: 'competition', roster: 'squad', schedule: 'fixtures' }
export const PATCH_EVERY = 3 // matchdays

export interface Season {
  seed: number; cal: YearState; patches: Patch[]
  /** Matchdays played so far this year (drives patches and training). */
  day: number
  /** Worlds champion once the year's last competition is over. */
  champion: string | null
}
export const FIRST_CHAMPION = 'GEN' // last year's LCK champion in the opening year
const freshSeason = (seed: number, year: number, prevChampion: string | null): Season => ({ seed, cal: newYear(seed, year, prevChampion), patches: [PATCHES[0]], day: 0, champion: null })
export interface Live {
  seriesId: string; blue: string; red: string; locked: string[]; games: GameSummary[]
  draft: DraftState; gameSeed: number; patchId: string
  /** The user's team lost the last game and must choose pick order and side for the next one (the sides screen). */
  sideChoiceBy?: string
  /** Locker-room instructions for the coming game (player id -> focus). */
  focus?: Record<string, 'lane' | 'objective'>
  /** Play styles / team concept set on the line-up screen for the coming game (cleared after each game). */
  tactics?: Record<string, Style>
  concept?: Partial<Record<Side, Concept>>
}

/** The game that just ended a series: the locker room still opens for it (after-match talk), then the dashboard follows. */
export interface Wrap { game: GameSummary; mine: number; theirs: number; bestOf: number; seed: number }

interface State {
  screen: Screen
  userTeam: string | null
  season: Season | null
  condition: CondMap // per player id; missing = START_COND
  growth: Growth // training gains per player id (user's club)
  training: Record<string, TrainFocus>
  rookies: Player[] // prospects generated at each new season
  year: number // seasons completed in this save (ages everyone)
  devLog: { id: string; round: number; year: number; lines: string[] }[]
  live: Live | null
  wrap: Wrap | null // not persisted
  result: MatchResult | null // not persisted
  history: Screen[]; fwd: Screen[] // not persisted
  inboxRead: string[]
  /** Competition shown on the competition screen (null = the running one); not persisted. */
  viewEvent: EventId | null
  setViewEvent: (e: EventId | null) => void
  go: (s: Screen) => void
  back: () => void
  forward: () => void
  markRead: (id: string) => void
  newGame: (teamId: string) => void
  resetAll: () => void
  nextSeason: () => void
  setTraining: (playerId: string, f: TrainFocus) => void
  startNext: () => void
  setDraft: (d: DraftState) => void
  finishDraft: (r: MatchResult) => void
  finishGame: () => void       // post-game: either the locker room before the next game or close the series
  holdTalk: (o: TalkOutcome) => void // locker room: apply the manager's talk to morale/condition and the next game's focus
  preTalk: (o: TalkOutcome) => void // lineup screen: a short word before the game (condition only)
  setTactics: (styles: Record<string, Style>, concept?: Partial<Record<Side, Concept>>) => void // lineup screen: the manager's play styles
  chooseSides: (c: SideChoice) => void // sides screen -> draft
  leaveLocker: () => void      // locker room -> draft of the next game
  simulateRest: () => void     // when the user has no series: sim current round/playoff day
}

export const currentPatch = (s: Season) => s.patches[s.patches.length - 1]

const winnerOfSeries = (a: string, b: string, games: GameSummary[], bestOf: number) => {
  const need = Math.ceil(bestOf / 2)
  const wa = games.filter((g) => g.winner === a).length, wb = games.filter((g) => g.winner === b).length
  return wa >= need ? a : wb >= need ? b : undefined
}

/** Simulates a series the user does not play; the players' condition carries in and the games wear it down. */
function simulateSeries(s: Series, patch: Patch, seedBase: number, cond: CondMap): { series: Series; cond: CondMap } {
  const games = simulateAutoSeries(s.a!, s.b!, s.bestOf, patch, seedBase + s.id.length * 7 + s.round * 131, cond)
  let next = cond
  for (const g of games) next = applyGame(next, g.parts, g.winnerSide, g.duration / 60)
  return { series: { ...s, games, winner: winnerOfSeries(s.a!, s.b!, games, s.bestOf) }, cond: next }
}

/** Squad of the user's club that trains: first team + academy + prospects. */
export const clubPlayers = (team: string, rookies: Player[]): Player[] => [...PLAYERS, ...ACADEMY, ...rookies].filter((p) => p.team === team)

/** A finished matchday: players rest, every few days the user's club trains (growth, tiredness) and the day is logged for the inbox. */
const TRAIN_EVERY = 4
function afterDay(st: State, prev: Season, c: CondMap): Pick<State, 'condition' | 'growth' | 'devLog'> {
  const rested = restRound(c)
  if (!st.userTeam || (prev.day + 1) % TRAIN_EVERY !== 0) return { condition: rested, growth: st.growth, devLog: st.devLog }
  const rng = new Rng(hashStr(`dev:${prev.seed}:${prev.day}:${st.year}`))
  const r = developRound(clubPlayers(st.userTeam, st.rookies), st.growth, st.training, rested, coachOf(st.userTeam), st.year, rng)
  const id = `dev:${st.year}:${prev.day}`
  const devLog = r.lines.length && !st.devLog.some((d) => d.id === id) ? [...st.devLog, { id, round: prev.day + 1, year: st.year, lines: r.lines }].slice(-24) : st.devLog
  return { condition: r.cond, growth: r.growth, devLog }
}

/** Close the matchday: settle brackets/events, count the day, release a patch every few days. */
function endDay(season: Season, cal: YearState): Season {
  const settled = settle(cal), day = season.day + 1
  const patches = day % PATCH_EVERY === 0 && !isStove(cal) ? [...season.patches, generatePatch(currentPatch(season), new Rng(season.seed + day), season.patches.length)] : season.patches
  return { ...season, cal: settled, day, patches, champion: worldsChampion(settled) }
}

/** Saves from before the calendar have no events: keep the club, growth, condition and prospects, restart the year. */
export function migrateSave(old: unknown, version: number): State {
  const st = old as Partial<State> & { season?: { seed: number; cal?: unknown } | null }
  if (version < 3 && st.season && !st.season.cal) return { ...st, season: freshSeason(st.season.seed, st.year ?? 0, FIRST_CHAMPION), inboxRead: [] } as unknown as State
  return st as State
}

export const useGame = create<State>()(
  persist(
    (set, get) => ({
      screen: 'title', userTeam: null, season: null, condition: {}, growth: {}, training: {}, rookies: [], year: 0, devLog: [], live: null, wrap: null, result: null, history: [], fwd: [], inboxRead: [], viewEvent: null,
      setViewEvent: (e) => set({ viewEvent: e }),
      go: (to) => set((st) => {
        const screen = ALIAS[to] ?? to
        if (screen === st.screen) return st
        const track = SHELL_SCREENS.includes(st.screen) && SHELL_SCREENS.includes(screen)
        return { screen, history: track ? [...st.history, st.screen].slice(-30) : [], fwd: [] }
      }),
      back: () => set((st) => {
        const prev = st.history[st.history.length - 1]
        return prev ? { screen: prev, history: st.history.slice(0, -1), fwd: [...st.fwd, st.screen] } : st
      }),
      forward: () => set((st) => {
        const next = st.fwd[st.fwd.length - 1]
        return next ? { screen: next, fwd: st.fwd.slice(0, -1), history: [...st.history, st.screen] } : st
      }),
      markRead: (id) => set((st) => (st.inboxRead.includes(id) ? st : { inboxRead: [...st.inboxRead, id] })),
      resetAll: () => set({ screen: 'title', userTeam: null, season: null, condition: {}, growth: {}, training: {}, rookies: [], year: 0, devLog: [], live: null, wrap: null, result: null, history: [], fwd: [], inboxRead: [] }),
      newGame: (teamId) => {
        const seed = newSeed()
        set({
          userTeam: teamId, viewEvent: null, condition: {}, growth: {}, training: {}, rookies: [], year: 0, devLog: [], live: null, wrap: null, result: null, screen: 'dashboard', history: [], fwd: [], inboxRead: [],
          season: freshSeason(seed, 0, FIRST_CHAMPION),
        })
      },

      nextSeason: () => {
        const st = get()
        if (!st.userTeam) return
        const year = st.year + 1, seed = newSeed()
        const prev = st.season && lckChampion(st.season.cal)
        // every club signs a new prospect for the coming season
        const fresh = TEAMS.map((t) => {
          const role = ROLES[hashStr(`${t.id}:${year}`) % 5]
          const r = makeRookie({ seed: hashStr(`rk:${t.id}:${year}`), team: t.id, role, mains: PLAYERS.filter((p) => p.team === t.id), year, index: 10 + year })
          return { ...r, realName: `${rookieRealName(hashStr(`rn:${t.id}:${year}`))}` }
        })
        set({
          year, viewEvent: null, rookies: [...st.rookies, ...fresh], condition: {}, live: null, wrap: null, result: null, screen: 'dashboard', history: [], fwd: [], inboxRead: [],
          season: freshSeason(seed, year, prev ?? FIRST_CHAMPION),
        })
      },
      setTraining: (id, f) => set((st) => ({ training: { ...st.training, [id]: f } })),

      startNext: () => {
        const { season, userTeam } = get()
        if (!season || !userTeam) return
        const patch = currentPatch(season)
        let cal = season.cal, cond = get().condition
        const today = playableToday(cal)
        const mine = today.find((s) => s.a === userTeam || s.b === userTeam)
        for (const s of today) if (s !== mine) { const r = simulateSeries(s, patch, season.seed, cond); cond = r.cond; cal = recordSeries(cal, s.id, r.series.games) }
        if (!mine) {
          const after = endDay(season, cal)
          set({ season: after, ...afterDay(get(), season, cond), screen: 'dashboard' })
          return
        }
        const rng = new Rng(season.seed + mine.id.length + mine.round * 17 + season.day)
        const sides = firstGameSides(mine.a!, mine.b!, rng) // 2026: the first-pick team often plays red
        set({
          season: { ...season, cal }, condition: cond, result: null, screen: 'draft',
          live: { seriesId: mine.id, blue: sides.blue, red: sides.red, locked: [], games: [], draft: newDraft([], sides.first), gameSeed: newSeed(), patchId: patch.id },
        })
      },

      setDraft: (d) => set((st) => (st.live ? { live: { ...st.live, draft: d } } : st)),
      finishDraft: (r) => set((st) => (st.live ? { result: r, screen: 'match' } : st)),

      finishGame: () => {
        const { live, result, season, userTeam } = get()
        if (!live || !result || !season) return
        const g = summarize(result, live.draft)
        const games = [...live.games, g]
        const series = allSeries(season.cal).find((s) => s.id === live.seriesId)!
        const winner = winnerOfSeries(series.a!, series.b!, games, series.bestOf)
        // everyone who played is tired and the result moves morale
        const played = applyGame(get().condition, g.parts, g.winnerSide, g.duration / 60)
        if (!winner) {
          // next game: the loser chooses pick order and side (the user on the sides screen after the locker room, an AI team like real losing teams did)
          const loser = g.winner === live.blue ? live.red : live.blue, other = g.winner
          const locked = lockAfterGame(live.locked, g.picks.blue, g.picks.red)
          const mineLost = loser === userTeam
          const sides = sidesAfterLoss(loser, other, aiSideChoice(new Rng(live.gameSeed * 53 + games.length)))
          set({
            result: null, screen: 'locker', condition: played,
            live: { ...live, games, locked, blue: sides.blue, red: sides.red, draft: newDraft(locked, sides.first, carryOver(g)), gameSeed: newSeed(), focus: undefined, tactics: undefined, concept: undefined, sideChoiceBy: mineLost ? loser : undefined },
          })
          return
        }
        const next = endDay(season, recordSeries(season.cal, series.id, games))
        const mineW = games.filter((x) => x.winner === userTeam).length
        set({ season: next, ...afterDay(get(), season, played), live: null, result: null, screen: 'locker', wrap: { game: g, mine: mineW, theirs: games.length - mineW, bestOf: series.bestOf, seed: live.gameSeed } })
      },

      holdTalk: (o) => set((st) => ({ condition: applyTalk(st.condition, o), live: st.live ? { ...st.live, focus: o.focus } : st.live })),
      preTalk: (o) => set((st) => ({ condition: applyTalk(st.condition, o) })),
      setTactics: (styles, concept) => set((st) => ({ live: st.live ? { ...st.live, tactics: styles, concept } : st.live })),
      leaveLocker: () => set((st) => (st.live ? { screen: st.live.sideChoiceBy ? 'sides' : 'draft' } : { screen: 'dashboard', wrap: null })),
      chooseSides: (c) => set((st) => {
        const live = st.live
        if (!live?.sideChoiceBy) return st
        const loser = live.sideChoiceBy, other = loser === live.blue ? live.red : live.blue
        const sides = sidesAfterLoss(loser, other, c)
        return { screen: 'draft', live: { ...live, blue: sides.blue, red: sides.red, draft: newDraft(live.locked, sides.first, live.draft.prev), sideChoiceBy: undefined } }
      }),

      simulateRest: () => {
        const { season } = get()
        if (!season) return
        const patch = currentPatch(season)
        let cal = season.cal, cond = get().condition
        for (const s of playableToday(cal)) { const r = simulateSeries(s, patch, season.seed, cond); cond = r.cond; cal = recordSeries(cal, s.id, r.series.games) }
        set({ season: endDay(season, cal), ...afterDay(get(), season, cond) })
      },
    }),
    {
      name: 'lck-manager-save-v2',
      version: 3,
      migrate: migrateSave,
      partialize: (s) => ({ userTeam: s.userTeam, season: s.season, condition: s.condition, growth: s.growth, training: s.training, rookies: s.rookies, year: s.year, devLog: s.devLog, inboxRead: s.inboxRead, screen: s.screen === 'title' ? 'title' : 'dashboard' }),
    },
  ),
)

export { loserOf, seriesScore }
