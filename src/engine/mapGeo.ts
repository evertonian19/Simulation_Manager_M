// Minimap geometry in 0..1 coordinates, derived from real Summoner's Rift game coordinates.
// Blue base is bottom-left, red base is top-right (matches Data Dragon map11.png).
import { WALK_N, WALK_ROWS } from './walkMask'
export type Lane = 'TOP' | 'MID' | 'BOT'
export const LANES: Lane[] = ['TOP', 'MID', 'BOT']
export type XY = [number, number]

const W = 14870, H = 14980
/** game units -> minimap 0..1 (y is flipped: game y grows upward). */
export const fromGame = ([x, y]: XY): XY => [x / W, 1 - y / H]
const mirror = ([x, y]: XY): XY => [W - x, H - y]

export const BASE: Record<'blue' | 'red', XY> = { blue: fromGame([1300, 1400]), red: fromGame(mirror([1300, 1400])) }

// Blue half of each lane, from the base outwards: inhibitor tower, inner tower, outer tower, then the lane's middle point.
// Red towers are the point mirror of blue ones: red TOP = mirror of blue BOT and vice versa.
const HALF: Record<Lane, { towers: [XY, XY, XY]; mid: XY }> = {
  TOP: { towers: [[1169, 4287], [1512, 6699], [981, 10441]], mid: [1500, 13200] },
  MID: { towers: [[3651, 3696], [5048, 4812], [5846, 6396]], mid: [7435, 7490] },
  BOT: { towers: [[4281, 1253], [6919, 1483], [10504, 1029]], mid: [13300, 1500] },
}
const OPPOSITE: Record<Lane, Lane> = { TOP: 'BOT', MID: 'MID', BOT: 'TOP' }

const PATHS = {} as Record<Lane, XY[]>
/** Progress (0..1 along the lane, by length) of tower tiers 0 (outer) .. 2 (inhibitor tower). */
export const TOWER_P = { blue: [0, 0, 0], red: [0, 0, 0] }
const TOWER_XY = {} as Record<'blue' | 'red', Record<Lane, XY[]>>
TOWER_XY.blue = {} as Record<Lane, XY[]>; TOWER_XY.red = {} as Record<Lane, XY[]>

const towerProgress: Record<Lane, { blue: number[]; red: number[] }> = {} as never
for (const l of LANES) {
  const b = HALF[l], r = HALF[OPPOSITE[l]]
  const redTowers = r.towers.map(mirror) // red inhib, inner, outer
  const baseB = [1300, 1400] as XY, baseR = mirror(baseB)
  // blue base -> blue inhib, inner, outer -> middle -> red outer, inner, inhib -> red base
  const pts: XY[] = [baseB, ...b.towers, b.mid, ...[...redTowers].reverse(), baseR]
  PATHS[l] = pts.map(fromGame)
  const lens = PATHS[l].slice(1).map((p, i) => Math.hypot(p[0] - PATHS[l][i][0], p[1] - PATHS[l][i][1]))
  const total = lens.reduce((a, c) => a + c, 0)
  const cum = (idx: number) => lens.slice(0, idx).reduce((a, c) => a + c, 0) / total
  // vertex indices: 0 base, 1-3 blue inhib/inner/outer, 4 mid, 5-7 red outer/inner/inhib, 8 base
  towerProgress[l] = { blue: [cum(3), cum(2), cum(1)], red: [cum(5), cum(6), cum(7)] }
  TOWER_XY.blue[l] = [b.towers[2], b.towers[1], b.towers[0]].map(fromGame)
  TOWER_XY.red[l] = [redTowers[2], redTowers[1], redTowers[0]].map(fromGame)
}
// kept for callers that want a lane-independent default (mid lane)
TOWER_P.blue = towerProgress.MID.blue; TOWER_P.red = towerProgress.MID.red

export const lanePaths = PATHS

/** Position along a lane, p=0 at the blue base end, p=1 at the red base end. */
export function lanePos(lane: Lane, p: number): XY {
  const pts = PATHS[lane]
  const lens = pts.slice(1).map((pt, i) => Math.hypot(pt[0] - pts[i][0], pt[1] - pts[i][1]))
  const total = lens.reduce((a, b) => a + b, 0)
  let d = Math.max(0, Math.min(1, p)) * total
  for (let i = 0; i < lens.length; i++) {
    if (d <= lens[i] || i === lens.length - 1) {
      const f = lens[i] === 0 ? 0 : Math.min(1, d / lens[i])
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]
    }
    d -= lens[i]
  }
  return pts[pts.length - 1]
}

/** Real tower position: tier 0 = outer, 1 = inner, 2 = inhibitor tower. */
export const towerPos = (side: 'blue' | 'red', lane: Lane, tier: number): XY => TOWER_XY[side][lane][tier]
/** Progress along the lane of a tower (lanes differ in length, so it is per lane). */
export const towerP = (side: 'blue' | 'red', lane: Lane, tier: number): number => towerProgress[lane][side][tier]

export const OBJ_POS = { dragon: fromGame([9866, 4414]), baron: fromGame([5007, 10471]) }

// blue-side jungle (blue buff, gromp, wolves, raptors, red buff, krugs); red side is the point mirror
const JUNGLE_BLUE: XY[] = ([[3821, 7901], [2112, 8372], [3800, 6500], [6830, 5410], [7762, 3994], [8400, 2700]] as XY[]).map(fromGame)
export const jungleCamps = (side: 'blue' | 'red'): XY[] =>
  side === 'blue' ? JUNGLE_BLUE : JUNGLE_BLUE.map(([x, y]) => [1 - x, 1 - y] as XY)

export type CampKind = 'blue' | 'gromp' | 'wolves' | 'raptors' | 'red' | 'krugs' | 'scuttle'
const CAMP_KINDS: CampKind[] = ['blue', 'gromp', 'wolves', 'raptors', 'red', 'krugs']
// river scuttle crabs: one by the baron pit (top river), one by the dragon pit (bot river)
const SCUTTLE: XY[] = ([[4400, 9600], [W - 4400, H - 9600]] as XY[]).map(fromGame)
/** All 14 camps: 0-5 blue-side jungle, 6-11 red-side jungle (same order), 12-13 scuttle crabs. */
export const CAMPS: { kind: CampKind; pos: XY; side: 'blue' | 'red' | null }[] = [
  ...jungleCamps('blue').map((pos, i) => ({ kind: CAMP_KINDS[i], pos, side: 'blue' as const })),
  ...jungleCamps('red').map((pos, i) => ({ kind: CAMP_KINDS[i], pos, side: 'red' as const })),
  ...SCUTTLE.map((pos) => ({ kind: 'scuttle' as const, pos, side: null })),
]
// first spawn (s) and respawn (s): buffs 5:00, other camps 2:15, scuttle first at 3:30 and every 2:30
export const CAMP_FIRST: number[] = CAMPS.map((c) => (c.kind === 'scuttle' ? 210 : 90))
export const CAMP_RESPAWN: number[] = CAMPS.map((c) => (c.kind === 'scuttle' ? 150 : c.kind === 'blue' || c.kind === 'red' ? 300 : 135))

// ---- walking: path finding on the real minimap's walkability mask (jungle walls from Data Dragon, see scripts/gen-walkmask.ts) ----
const near = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1])
const GN = WALK_N
const OK = new Uint8Array(GN * GN)
WALK_ROWS.forEach((r, y) => { for (let x = 0; x < GN; x++) OK[y * GN + x] = r.charCodeAt(x) === 49 ? 1 : 0 })
const cellOf = ([x, y]: XY) => Math.max(0, Math.min(GN - 1, Math.floor(y * GN))) * GN + Math.max(0, Math.min(GN - 1, Math.floor(x * GN)))
const centerOf = (c: number): XY => [((c % GN) + 0.5) / GN, (Math.floor(c / GN) + 0.5) / GN]
const NB: [number, number, number][] = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]]

/** The nearest walkable cell to a cell (itself when it is walkable). */
function walkable(c: number): number {
  if (OK[c]) return c
  const cx = c % GN, cy = Math.floor(c / GN)
  for (let r = 1; r < GN; r++) {
    let best = -1, bd = Infinity
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
      const x = cx + dx, y = cy + dy
      if (x < 0 || y < 0 || x >= GN || y >= GN || !OK[y * GN + x]) continue
      const d = dx * dx + dy * dy
      if (d < bd) { bd = d; best = y * GN + x }
    }
    if (best >= 0) return best
  }
  return c
}
/** A point moved onto the nearest walkable ground (a point that is already walkable is returned unchanged). */
export function snapToWalk(p: XY): XY {
  const c = cellOf(p)
  return OK[c] ? p : centerOf(walkable(c))
}
/** Like clearLine, but a champion's body counts too: the lines a third of a cell to either side must be clear as well. */
function clearWide(a: XY, b: XY): boolean {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy)
  if (len < 1e-9) return true
  const nx = (-dy / len) * (0.33 / GN), ny = (dx / len) * (0.33 / GN)
  return clearLine(a, b) && clearLine([a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny]) && clearLine([a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny])
}
/** True when a straight walk from a to b stays on walkable ground. */
export function clearLine(a: XY, b: XY): boolean {
  const n = Math.ceil(near(a, b) * GN * 3)
  for (let i = 0; i <= n; i++) {
    const f = n ? i / n : 0
    if (!OK[cellOf([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])]) return false
  }
  return true
}

// A* over the cells (8 neighbours, no corner cutting), then string pulling; routes are cached per (start cell, goal cell)
const G = new Float64Array(GN * GN), PARENT = new Int32Array(GN * GN), STAMP = new Int32Array(GN * GN), CLOSED = new Int32Array(GN * GN)
let stamp = 0
function cellPath(start: number, goal: number): number[] {
  stamp++
  const gx = goal % GN, gy = Math.floor(goal / GN)
  const h = (c: number) => { const dx = Math.abs((c % GN) - gx), dy = Math.abs(Math.floor(c / GN) - gy); return 1.5 * (dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)) }
  const heap: [number, number][] = [[h(start), start]]
  G[start] = 0; PARENT[start] = -1; STAMP[start] = stamp
  while (heap.length) {
    const top = heap[0], last = heap.pop()!
    if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m } }
    const c = top[1]
    if (CLOSED[c] === stamp) continue
    CLOSED[c] = stamp
    if (c === goal) { const out: number[] = []; for (let k = c; k >= 0; k = PARENT[k]) out.push(k); return out.reverse() }
    const cx = c % GN, cy = Math.floor(c / GN)
    for (const [dx, dy, w] of NB) {
      const x = cx + dx, y = cy + dy
      if (x < 0 || y < 0 || x >= GN || y >= GN) continue
      const n = y * GN + x
      if (!OK[n] || CLOSED[n] === stamp || (dx && dy && (!OK[cy * GN + x] || !OK[y * GN + cx]))) continue
      const ng = G[c] + w
      if (STAMP[n] === stamp && ng >= G[n]) continue
      G[n] = ng; PARENT[n] = c; STAMP[n] = stamp
      heap.push([ng + h(n), n]); let i = heap.length - 1
      while (i > 0) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q }
    }
  }
  return [start] // unreachable pocket: stay put
}

const PATHS_CACHE = new Map<number, XY[]>()
/** Waypoints (ending at the walkable point nearest to `to`) for walking from `from` to `to` without crossing a wall. */
export function route(from: XY, to: XY): XY[] {
  if (OK[cellOf(from)] && OK[cellOf(to)] && clearWide(from, to)) return [from, to] // open ground: walk straight
  const start = walkable(cellOf(from)), goal = walkable(cellOf(to))
  const key = start * GN * GN + goal
  let pts = PATHS_CACHE.get(key)
  if (!pts) {
    const cells = cellPath(start, goal)
    // string pulling: from each anchor skip ahead to the farthest cell that can be reached in a straight, wall-free line
    const cs = cells.map(centerOf), res: XY[] = []
    let a: XY = centerOf(start), i = 0
    while (i < cs.length) {
      let j = cs.length - 1
      while (j > i && !clearWide(a, cs[j])) j--
      res.push(cs[j]); a = cs[j]; i = j + 1
    }
    pts = res
    PATHS_CACHE.set(key, pts)
    if (PATHS_CACHE.size > 6000) PATHS_CACHE.delete(PATHS_CACHE.keys().next().value as number)
  }
  return OK[cellOf(to)] ? [...pts, to] : pts
}
/** Walking distance (map units) along `route(from, to)`. */
export function routeLength(from: XY, to: XY): number {
  let d = 0, p = from
  for (const q of route(from, to)) { d += near(p, q); p = q }
  return d
}

// ---- ward spots (blue half, game coordinates; red spots are the point mirror) ----
const WARD_BLUE: { name: string; at: XY; depth: 0 | 1 | 2 }[] = [
  { name: 'buffEntrance', at: [3600, 8900], depth: 0 }, { name: 'raptorEntrance', at: [6900, 5900], depth: 0 }, { name: 'topRiverBush', at: [5200, 9000], depth: 1 },
  { name: 'dragonRiver', at: [9100, 5300], depth: 1 }, { name: 'dragonBush', at: [10100, 3300], depth: 1 }, { name: 'midRiver', at: [7000, 8100], depth: 1 },
  { name: 'baronPitBush', at: [4700, 10900], depth: 2 }, { name: 'enemyRaptors', at: [8100, 9300], depth: 2 }, { name: 'enemyBotJungle', at: [11700, 6500], depth: 2 },
]
/** Ward spots: depth 0 = own jungle entrances, 1 = river, 2 = deep in the enemy half. */
export const WARD_SPOTS: { name: string; at: XY; side: 'blue' | 'red'; depth: 0 | 1 | 2 }[] = [
  ...WARD_BLUE.map((w) => ({ ...w, at: fromGame(w.at), side: 'blue' as const })),
  ...WARD_BLUE.map((w) => ({ ...w, at: fromGame(mirror(w.at)), side: 'red' as const })),
]
