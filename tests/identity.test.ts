import { describe, it, expect } from 'vitest'
import { CHAMPIONS } from '../src/data'
import { IDENTITY } from '../src/engine/tactics'

const KEYS = ['lane', 'scaling', 'side', 'fight', 'pick', 'siege', 'obj'] as const
describe('champion identity scores', () => {
  it('every champion has all seven scores in 0-10', () => {
    for (const c of CHAMPIONS) for (const k of KEYS) { const v = IDENTITY[c.id]?.[k]; expect(v, `${c.id} ${k}`).toBeGreaterThanOrEqual(0); expect(v, `${c.id} ${k}`).toBeLessThanOrEqual(10) }
  })
  it('known identities', () => {
    const id = (c: string) => IDENTITY[c]
    expect(id('Jax').side).toBeGreaterThan(id('Orianna').side + 3)
    expect(id('Camille').side).toBeGreaterThan(7)
    expect(id('Smolder').scaling).toBeGreaterThan(id('Renekton').scaling + 2)
    expect(id('LeeSin').lane).toBeGreaterThan(id('Kayle').lane + 2)
    expect(id('Alistar').fight).toBeGreaterThan(id('Zed').fight + 2)
    expect(id('Zed').pick).toBeGreaterThan(id('Ornn').pick)
    expect(id('Varus').siege).toBeGreaterThan(id('Leona').siege + 3)
    expect(id('Sejuani').obj).toBeGreaterThan(id('Ahri').obj)
  })
})
