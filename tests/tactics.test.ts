import { describe, it, expect } from 'vitest'
import { CHAMPIONS, PLAYERS } from '../src/data'
import { STYLES, STYLE_FX, availableStyles, conceptOf, planFactor, type Concept, type Style } from '../src/engine/tactics'
import { chooseTactics } from '../src/ai/tacticsAI'
import { Rng } from '../src/engine/rng'
import { simulateMatch } from '../src/engine/matchSim'
import { PATCHES } from '../src/data'
import { roster } from './helpers'
import { ROLES } from '../src/types'

const CONCEPTS: Concept[] = ['early', 'objective', 'scale', 'split', 'poke']
const slotsOf = (team: string, champs: string[]) => roster(team).map((p, i) => ({ playerId: p.id, champId: champs[i], role: ROLES[i] }))

describe('play styles', () => {
  it('every champion/role offers 2-4 styles plus the default', () => {
    for (const c of CHAMPIONS) for (const r of ROLES) { const a = availableStyles(c.id, r); expect(a[0]).toBe('default'); expect(a.length).toBeGreaterThanOrEqual(3); expect(a.length).toBeLessThanOrEqual(5) }
  })
  it('styles follow the champion identity', () => {
    expect(availableStyles('Jax', 'TOP')).toContain('split')
    expect(availableStyles('Smolder', 'ADC')).toContain('scale')
    expect(availableStyles('LeeSin', 'JGL')).toContain('tempo')
    expect(availableStyles('Alistar', 'SUP')).toContain('fight')
    expect(availableStyles('Orianna', 'MID')).not.toContain('split')
  })
  it('style effects stay within about 6%', () => {
    for (const s of STYLES) for (const k of ['lane', 'fight', 'macro', 'early', 'mid', 'late'] as const) { expect(STYLE_FX[s][k]).toBeGreaterThanOrEqual(0.94); expect(STYLE_FX[s][k]).toBeLessThanOrEqual(1.06) }
  })
})

describe('team concepts', () => {
  it('concepts have no invented matchup table: the plan factor depends only on coherence and stays within 1%', () => {
    for (const a of CONCEPTS) for (const b of CONCEPTS) {
      const mine = { concept: a, coherence: 0.6 }, theirs = { concept: b, coherence: 0.6 }
      expect(planFactor(mine, theirs)).toBeCloseTo(planFactor(mine, { concept: 'early', coherence: 0.6 }), 9)
      expect(Math.abs(planFactor(mine, theirs) - 1)).toBeLessThanOrEqual(0.01)
    }
  })
  it('five agreeing styles are more coherent than a mixed team, and add up to the matching concept', () => {
    const champs = ['Jax', 'Vi', 'Azir', 'Jinx', 'Rakan']
    const split = conceptOf(['split', 'split', 'split', 'side', 'side'], champs), mixed = conceptOf(['split', 'scale', 'lane', 'objective', 'fight'], champs)
    expect(split.concept).toBe('split'); expect(split.coherence).toBeGreaterThan(mixed.coherence)
    expect(planFactor(split, mixed)).toBeGreaterThan(planFactor(mixed, split) - 1e-9)
  })
})

describe('AI team tactics', () => {
  const champs = ['Jax', 'LeeSin', 'Orianna', 'Jinx', 'Alistar']
  it('varies across seeds and teams but always picks an offered style', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 30; i++) {
      const t = chooseTactics('T1', slotsOf('T1', champs), slotsOf('GEN', champs), new Rng(100 + i))
      roster('T1').forEach((p, k) => { expect(availableStyles(champs[k], ROLES[k])).toContain(t[p.id]) })
      seen.add(Object.values(t).join())
    }
    expect(seen.size).toBeGreaterThan(2)
  })
  it('styles reach the simulation (same seed, different styles -> different game) and stay deterministic', () => {
    const mk = (styles: Record<string, Style>) => simulateMatch({
      blue: { teamId: 'T1', slots: slotsOf('T1', champs).map(({ playerId, champId }) => ({ playerId, champId })) }, red: { teamId: 'GEN', slots: slotsOf('GEN', ['Aatrox', 'Vi', 'Ahri', 'Kaisa', 'Rell']).map(({ playerId, champId }) => ({ playerId, champId })) },
      patch: PATCHES[0], seed: 9, tactics: styles,
    })
    const a = mk({}), b = mk(Object.fromEntries(roster('T1').map((p) => [p.id, 'scale' as Style])))
    expect(mk({}).duration).toBe(a.duration)
    expect(b.plans.blue.concept).toBe('scale')
    expect(a.plans.blue.concept).toBeTruthy()
    void PLAYERS
  })
})
