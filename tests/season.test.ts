import { describe, expect, it } from 'vitest'
import { allSeries, isStove } from '../src/engine/calendar'
import { migrateSave, useGame } from '../src/store/gameStore'

describe('full year', () => {
  it('runs every competition to the stove league with a Worlds champion and a new year restarts', () => {
    const g = useGame.getState()
    g.newGame('T1')
    let guard = 0
    while (!isStove(useGame.getState().season!.cal) && guard++ < 400) useGame.getState().simulateRest()
    const s = useGame.getState().season!
    expect(isStove(s.cal)).toBe(true)
    expect(s.champion).toBeTruthy()
    expect(allSeries(s.cal).every((x) => x.winner)).toBe(true)
    expect(s.cal.events.filter((e) => e.status === 'done').length).toBe(11)
    expect(s.patches.length).toBeGreaterThan(8) // a patch every 3 matchdays
    useGame.getState().nextSeason()
    const n = useGame.getState().season!
    expect(n.cal.year).toBe(1)
    expect(n.cal.prevChampion).toBe(s.cal.events.find((e) => e.id === 'playoffs')!.result!.champion)
    expect(isStove(n.cal)).toBe(false)
  }, 900000)
})

describe('old saves', () => {
  it('a save from before the calendar keeps the club and restarts the year', () => {
    const old = { userTeam: 'T1', year: 2, growth: { x: 1 }, season: { seed: 5, regular: [], playoffs: [], round: 9, stage: 'regular', patches: [], champion: null }, inboxRead: ['a'] }
    const m = migrateSave(old, 2) as { userTeam: string; year: number; growth: object; season: { cal: { year: number; cursor: number }; day: number }; inboxRead: string[] }
    expect(m.userTeam).toBe('T1'); expect(m.year).toBe(2); expect(m.growth).toEqual({ x: 1 })
    expect(m.season.cal.cursor).toBe(0); expect(m.season.day).toBe(0); expect(m.inboxRead).toEqual([])
  })
})
