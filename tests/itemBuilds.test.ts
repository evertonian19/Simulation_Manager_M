import { describe, expect, it } from 'vitest'
import { CHAMPIONS } from '../src/data'
import { ITEMS, STANDARD, altBuildFor, buildFor, hasStandard, isCore, purchases } from '../src/engine/items'

const ROLES = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'] as const
const listed = (id: string) => { const s = STANDARD[id]; return new Set([...s.core, s.boots, ...Object.values(s.slots).flat()]) }

describe('standard builds from lol.ps', () => {
  it('cover almost every champion', () => {
    expect(Object.keys(STANDARD).length / CHAMPIONS.length).toBeGreaterThan(0.95)
  })
  it('only use items that exist in Data Dragon, with at least one core item', () => {
    for (const [id, s] of Object.entries(STANDARD)) {
      expect(s.core.length, id).toBeGreaterThanOrEqual(1)
      for (const i of listed(id)) if (i) expect(ITEMS[i], `${id}:${i}`).toBeTruthy()
    }
  })
  it("a champion in its main lane builds lol.ps's first core item, then boots, and nothing that lol.ps does not list", () => {
    let checked = 0
    for (const c of CHAMPIONS) {
      const s = STANDARD[c.id]
      if (!s || !hasStandard(c, s.lane)) continue
      const b = buildFor(c, s.lane), ok = listed(c.id)
      expect(b[0], c.id).toBe(s.core[0])
      if (s.boots) expect(b[1], c.id).toBe(s.boots)
      for (const i of b) expect(ok.has(i), `${c.id}:${i}`).toBe(true)
      for (const k of [0, 1, 2, 3, 4, 5]) for (const i of altBuildFor(c, s.lane, k)) expect(ok.has(i), `alt ${c.id}:${i}`).toBe(true)
      expect(b.filter(isCore).length, c.id).toBeGreaterThanOrEqual(3)
      checked++
    }
    expect(checked).toBeGreaterThan(CHAMPIONS.length * 0.9)
  })
  it('every champion has a buildable path in every role (fallback templates included)', () => {
    for (const c of CHAMPIONS) for (const r of ROLES) {
      const b = buildFor(c, r)
      expect(b.length, `${c.id} ${r}`).toBeGreaterThanOrEqual(5)
      for (const i of b) expect(ITEMS[i], `${c.id} ${r} ${i}`).toBeTruthy()
    }
  })
  it('shows a component while saving up for the next item', () => {
    const c = CHAMPIONS.find((x) => x.id === 'Ezreal')!
    const b = buildFor(c, 'ADC')
    const p = purchases(b, ITEMS[b[0]].cost + 100)
    expect(p.owned).toEqual([b[0]])
    expect(p.partial === null || (ITEMS[b[1]].from ?? []).includes(p.partial!)).toBe(true)
  })
})
