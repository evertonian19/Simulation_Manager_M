import { describe, expect, it } from 'vitest'
import { CHAMP_BY_ID, INTL_FIELD, INTL_PLAYERS, INTL_TEAMS, PLAYERS, PLAYER_BY_ID, TEAMS, TEAM_BY_ID } from '../src/data'
import { rosterOf } from '../src/engine/series'
import { playGame } from './helpers'

describe('international teams', () => {
  it('are separate from the LCK lists but reachable by id', () => {
    expect(TEAMS.length).toBe(10)
    expect(PLAYERS.every((p) => TEAMS.some((t) => t.id === p.team))).toBe(true)
    expect(INTL_TEAMS.length).toBeGreaterThanOrEqual(15)
    for (const t of INTL_TEAMS) { expect(TEAM_BY_ID[t.id]).toBe(t); expect(['LPL', 'LEC', 'LCP', 'LTA']).toContain(t.region) }
    expect(new Set([...TEAMS, ...INTL_TEAMS].map((t) => t.id)).size).toBe(TEAMS.length + INTL_TEAMS.length)
  })
  it('every club has exactly one starter per role with sane ratings and champions the game knows', () => {
    for (const t of INTL_TEAMS) {
      const r = rosterOf(t.id)
      expect(r.map((p) => p.role).sort()).toEqual(['ADC', 'JGL', 'MID', 'SUP', 'TOP'])
      for (const p of r) {
        expect(PLAYER_BY_ID[p.id]).toBe(p)
        expect(p.overall).toBeGreaterThanOrEqual(40); expect(p.overall).toBeLessThanOrEqual(99)
        for (const v of Object.values(p.attrs)) { expect(v).toBeGreaterThanOrEqual(35); expect(v).toBeLessThanOrEqual(99) }
        expect(Object.keys(p.pool).length).toBeGreaterThan(3)
        for (const c of Object.keys(p.pool)) expect(CHAMP_BY_ID[c]).toBeTruthy()
      }
    }
    expect(INTL_PLAYERS.length).toBe(INTL_TEAMS.length * 5)
  })
  it('the event fields only name known international clubs', () => {
    for (const ids of Object.values(INTL_FIELD)) for (const id of ids) expect(INTL_TEAMS.some((t) => t.id === id)).toBe(true)
  })
  it('can play a full game against an LCK club', () => {
    const g = playGame('T1', 'BLG', 91)
    expect(['blue', 'red']).toContain(g.winner)
    expect(g.parts.length).toBe(10)
  })
})
