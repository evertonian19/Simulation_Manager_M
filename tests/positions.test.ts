import { describe, it, expect } from 'vitest'
import { CHAMPIONS, CHAMP_BY_ID } from '../src/data'
import stats from '../src/data/draftStats.json'
import { derive } from '../scripts/data/positions'

const st = stats.champs as Record<string, { games: number; rgames?: number; roles: Record<string, number> }>
/** Role shares come from the current seasons (2025-26), so "enough games" counts those. */
const recentGames = (s: { games: number; rgames?: number }) => s.rgames ?? s.games

describe('champion positions follow the current pro season', () => {
  it('every champion has 1-3 positions', () => {
    for (const c of CHAMPIONS) { expect(c.positions.length, c.id).toBeGreaterThanOrEqual(1); expect(c.positions.length, c.id).toBeLessThanOrEqual(3) }
  })
  it('the main pro role is first for champions with enough games', () => {
    for (const [id, s] of Object.entries(st)) {
      if (recentGames(s) < 20 || !CHAMP_BY_ID[id]) continue
      const top = Object.entries(s.roles).sort((a, b) => b[1] - a[1])[0][0]
      expect(CHAMP_BY_ID[id].positions[0], id).toBe(top)
    }
  })
  it('no listed role is one pros (almost) never play', () => {
    for (const c of CHAMPIONS) {
      const s = st[c.id]; if (!s || recentGames(s) < 20) continue
      for (const p of c.positions.slice(0, 3)) if (!['Akali', 'Jax'].includes(c.id)) expect(s.roles[p] ?? 0, `${c.id} ${p}`).toBeGreaterThanOrEqual(0.03)
    }
  })
  it('known meta cases', () => {
    const p = (id: string) => CHAMP_BY_ID[id].positions
    expect(p('Naafiri')[0]).toBe('JGL'); expect(p('Qiyana')[0]).toBe('JGL'); expect(p('Pantheon')[0]).toBe('JGL')
    expect(p('Neeko')[0]).toBe('SUP'); expect(p('Corki')[0]).toBe('ADC'); expect(p('Elise')).toContain('SUP')
  })
  it('derive is deterministic and falls back to lol.ps lane for unseen champions', () => {
    expect(derive(undefined, ['MID'], 'JGL')).toEqual(['JGL', 'MID'])
    expect(derive({ games: 100, roles: { TOP: 0.6, SUP: 0.38, MID: 0.02 } }, ['MID'], 'MID')).toEqual(['TOP', 'SUP'])
  })
})
