import { describe, expect, it } from 'vitest'
import { playGame } from './helpers'
import { BASE, CAMPS, LANES, NAV_LINKS, NAV_NODES, OBJ_POS, lanePaths, route, routeLength, towerPos, type XY } from '../src/engine/mapGeo'
import { MAX_SPEED } from '../src/engine/movement'

const d = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])
const TEAMS = ['T1', 'GEN', 'HLE', 'KT', 'DK', 'NS']
const games = Array.from({ length: 8 }, (_, g) => playGame(TEAMS[g % 6], TEAMS[(g + 2) % 6], 3000 + g))

describe('navigation graph', () => {
  it('routes end at the target and are not much longer than the straight line', () => {
    for (const c of CAMPS) {
      const r = route(BASE.blue, c.pos)
      expect(r[r.length - 1]).toEqual(c.pos)
      expect(routeLength(BASE.blue, c.pos)).toBeLessThan(d(BASE.blue, c.pos) * 2.2 + 0.1)
    }
  })
})

describe('hand-authored navigation graph', () => {
  it('has no link that cuts across the map and every node can be reached from the base', () => {
    for (const [a, b] of NAV_LINKS) expect(d(NAV_NODES[a], NAV_NODES[b])).toBeLessThan(0.26)
    const seen = new Set<number>([0]), todo = [0]
    while (todo.length) { const x = todo.pop()!; for (const [a, b] of NAV_LINKS) for (const [u, v] of [[a, b], [b, a]]) if (u === x && !seen.has(v)) { seen.add(v); todo.push(v) } }
    expect(seen.size).toBe(NAV_NODES.length)
  })
  it('walking between the pits and the lanes is a plausible distance', () => {
    for (const lane of LANES) for (const pit of [OBJ_POS.dragon, OBJ_POS.baron]) {
      const mid = lanePaths[lane][4]
      expect(routeLength(mid, pit)).toBeLessThan(d(mid, pit) * 2.4 + 0.1)
    }
    expect(routeLength(BASE.blue, OBJ_POS.baron)).toBeLessThan(d(BASE.blue, OBJ_POS.baron) * 2.2 + 0.1)
  })
})

describe('champion movement', () => {
  it('every frame carries sub-positions for the minimap', () => {
    for (const r of games) for (const f of r.frames) { expect(f.track?.length).toBe(10); expect(f.track![0].length).toBe(10) }
  })
  it('nobody moves faster than move speed (recalls and respawns excluded)', () => {
    let over = 0, n = 0
    for (const r of games) for (let k = 1; k < r.frames.length; k++) for (let i = 0; i < 10; i++) {
      const side = i < 5 ? 'blue' : 'red', a = r.frames[k - 1], b = r.frames[k]
      if (!a.alive[i] || !b.alive[i] || d(a.pos[i], BASE[side]) < 0.02 || d(b.pos[i], BASE[side]) < 0.02) continue
      if (r.recalls.some((q) => q.idx === i && q.end > a.t && q.end <= b.t)) continue // the recall ended inside this frame: he walked out of the fountain
      n++; if (d(a.pos[i], b.pos[i]) > MAX_SPEED * (b.t - a.t)) over++
    }
    expect(n).toBeGreaterThan(1000)
    expect(over / n).toBeLessThan(0.005)
  })
  it('moves at most one second of walking between two samples (jumps for recalls and teleports excluded)', () => {
    let over = 0, n = 0
    for (const r of games) for (const f of r.frames) for (let i = 0; i < 10; i++) {
      const tr = f.track![i]
      for (let j = 1; j < tr.length; j++) { n++; if (d(tr[j - 1], tr[j]) > MAX_SPEED * 1.02 && d(tr[j - 1], tr[j]) < 0.04) over++ }
    }
    expect(n).toBeGreaterThan(10000)
    expect(over / n).toBeLessThan(0.001)
  })
  it('laners are in their own lane for most of the laning phase', () => {
    let near = 0, n = 0
    for (const r of games) for (const f of r.frames) if (f.t >= 120 && f.t <= 720) for (const i of [0, 2, 3, 5, 7, 8]) {
      if (!f.alive[i]) continue
      const pts = lanePaths[LANES[i % 5 === 0 ? 0 : i % 5 === 2 ? 1 : 2]]
      let best = 9
      for (let s = 0; s < pts.length - 1; s++) for (let q = 0; q <= 10; q++) best = Math.min(best, d(f.pos[i], [pts[s][0] + ((pts[s + 1][0] - pts[s][0]) * q) / 10, pts[s][1] + ((pts[s + 1][1] - pts[s][1]) * q) / 10]))
      n++; if (best < 0.08) near++
    }
    expect(near / n).toBeGreaterThan(0.8)
  })
  it('nobody camps inside an enemy tower range for long', () => {
    let long = 0
    for (const r of games) for (let i = 0; i < 10; i++) {
      const en = i < 5 ? 'red' : 'blue'
      let run = 0, worst = 0
      for (let k = 0; k < r.frames.length; k++) {
        const f = r.frames[k]
        if (!f.alive[i] || f.t < 200) { run = 0; continue }
        const inRange = LANES.some((l, li) => f.towerDown[en][li] < 3 && d(f.pos[i], towerPos(en, l, f.towerDown[en][li])) < 0.062)
        if (inRange) { run += f.t - (r.frames[k - 1]?.t ?? 0); worst = Math.max(worst, run) } else run = 0
      }
      if (worst > 60) long++
    }
    expect(long / (games.length * 10)).toBeLessThan(0.03)
  })
  it('junglers clear their own camps early instead of standing still', () => {
    for (const r of games) for (const i of [1, 6]) {
      const side = i < 5 ? 'blue' : 'red', own = CAMPS.filter((c) => c.side === side)
      const visited = new Set<number>()
      for (const f of r.frames) if (f.t >= 60 && f.t <= 210) own.forEach((c, ci) => { if (d(f.pos[i], c.pos) < 0.045) visited.add(ci) })
      expect(visited.size).toBeGreaterThanOrEqual(2)
    }
  })
  it('is deterministic', () => {
    const a = playGame('T1', 'GEN', 4242), b = playGame('T1', 'GEN', 4242)
    expect(JSON.stringify(a.frames.map((f) => f.track))).toBe(JSON.stringify(b.frames.map((f) => f.track)))
  })
})
