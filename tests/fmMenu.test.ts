import { describe, expect, it } from 'vitest'
import { PATCHES } from '../src/data'
import { buildInbox, unreadCount } from '../src/engine/inbox'
import { isStove, newYear, playableToday, recordSeries, settle } from '../src/engine/calendar'
import { nextAction } from '../src/engine/nextAction'
import { simulateAutoSeries } from '../src/engine/series'
import { useGame, type Season } from '../src/store/gameStore'

const fresh = (): Season => ({ seed: 7, cal: newYear(7, 0, 'GEN'), patches: [PATCHES[0]], day: 0, champion: null })
/** A club that plays on the first matchday, and the opponent. */
import { TEAMS } from '../src/data'
const first = (s: Season) => playableToday(s.cal)[0]
const TEAMS_NOT_PLAYING = (s: Season) => TEAMS.map((t) => t.id).find((t) => !playableToday(s.cal).some((x) => x.a === t || x.b === t))!
const ME = first(fresh()).a!

/** Play today's matchday (everybody) with the real simulator. */
function playDay(s: Season): Season {
  let cal = s.cal
  for (const x of playableToday(cal)) cal = recordSeries(cal, x.id, simulateAutoSeries(x.a!, x.b!, x.bestOf, PATCHES[0], 5 + x.round))
  return { ...s, cal: settle(cal), day: s.day + 1 }
}

describe('nextAction', () => {
  it('match when the user has a series, sim when resting, new season when done', () => {
    const s = fresh()
    const a = nextAction(s, ME)
    expect(a.kind).toBe('match')
    expect(a.opponent).toBeTruthy()
    expect(a.label).toContain('경기 시작')
    // a club that is not in today's matches (bye / other group) -> sim
    const idle = TEAMS_NOT_PLAYING(s)
    expect(nextAction(s, idle).kind).toBe('sim')
    // the stove league is the end of the year
    let y = s.cal
    for (let i = 0; i < 700 && !isStove(y); i++) { for (const x of playableToday(y)) y = recordSeries(y, x.id, [{ winner: x.a! }, { winner: x.a! }, { winner: x.a! }] as never); y = settle(y) }
    expect(nextAction({ ...s, cal: y }, ME).kind).toBe('newSeason')
  })
})

describe('inbox', () => {
  it('fresh season: welcome + next opponent', () => {
    const m = buildInbox(fresh(), ME)
    expect(m.map((x) => x.cat).sort()).toEqual(['league', 'league', 'next'])
    expect(m[0].id.startsWith('next:')).toBe(true) // newest first
  })
  it('a played round adds a result message; ids are stable', () => {
    const s = playDay(fresh())
    const a = buildInbox(s, ME), b = buildInbox(s, ME)
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id))
    expect(new Set(a.map((x) => x.id)).size).toBe(a.length)
    const res = a.filter((x) => x.cat === 'result')
    expect(res).toHaveLength(1) // ME played the first day, so exactly one result
    expect(res[0].title).toMatch(/승리|패배/)
    expect(res[0].body.length).toBeGreaterThan(2)
  })
  it('patch message per extra patch; unread math', () => {
    const p2 = { ...PATCHES[0], id: '16.24', note: 'test', changes: [{ champId: 'Ahri', from: 'S' as const, to: 'A' as const }] }
    const m = buildInbox({ ...fresh(), patches: [PATCHES[0], p2] }, ME)
    expect(m.find((x) => x.id === 'patch:16.24')?.body.join(' ')).toContain('하향')
    expect(unreadCount(m, [])).toBe(m.length)
    expect(unreadCount(m, [m[0].id, 'welcome'])).toBe(m.length - 2)
  })
})

describe('history', () => {
  it('go / back / forward walk shell screens and ignore flow screens', () => {
    const g = () => useGame.getState()
    useGame.setState({ screen: 'dashboard', history: [], fwd: [] })
    g().go('squad'); g().go('roster') // alias of squad: no-op
    expect(g().screen).toBe('squad')
    g().go('inbox'); g().go('standings')
    expect(g().screen).toBe('competition')
    g().back(); expect(g().screen).toBe('inbox')
    g().back(); expect(g().screen).toBe('squad')
    g().forward(); expect(g().screen).toBe('inbox')
    g().go('meta'); expect(g().fwd).toHaveLength(0)
    g().go('draft'); expect(g().history).toHaveLength(0) // leaving the shell resets history
  })
})
