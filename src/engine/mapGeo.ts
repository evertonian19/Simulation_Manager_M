// Minimap geometry in 0..1 coordinates, derived from real Summoner's Rift game coordinates.
// Blue base is bottom-left, red base is top-right (matches Data Dragon map11.png).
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

// ---- navigation graph: hand-authored. Nodes are the lane vertices, the jungle camps, the pits and a few junction points; links follow the paths
// champions really take (lane, jungle exits, river). Everything is authored for the blue half and mirrored for red. ----
const NAV: XY[] = []
const near = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1])
const addNav = (p: XY) => { const i = NAV.findIndex((q) => near(p, q) < 0.012); if (i >= 0) return i; NAV.push(p); return NAV.length - 1 }
const NAV_EDGES: [number, number][] = []
for (const l of LANES) { const ids = PATHS[l].map(addNav); for (let i = 1; i < ids.length; i++) NAV_EDGES.push([ids[i - 1], ids[i]]) }
CAMPS.forEach((c) => addNav(c.pos))
addNav(OBJ_POS.dragon); addNav(OBJ_POS.baron)
// game coordinates of the blue half's lane vertices, camps, pits and junction points (names only for reading)
const G = {
  tInhib: [1169, 4287], tInner: [1512, 6699], tOuter: [981, 10441],
  mInhib: [3651, 3696], mInner: [5048, 4812], mOuter: [5846, 6396], mid: [7435, 7490],
  bInhib: [4281, 1253], bInner: [6919, 1483], bOuter: [10504, 1029],
  buff: [3821, 7901], gromp: [2112, 8372], wolves: [3800, 6500], raptors: [6830, 5410], red: [7762, 3994], krugs: [8400, 2700],
  dragon: [9866, 4414], baron: [5007, 10471], scuttleTop: [4400, 9600], scuttleBot: [10470, 5380],
  j1: [3000, 5300], j2: [5400, 7000], j3: [3000, 9800], j4: [5600, 3300], j5: [7100, 2900], riverTop: [6200, 8900], riverBot: [8700, 6100],
  // red-side camps that the blue half links to (mirror images of blue camps)
  rRaptors: [W - 6830, H - 5410], rRed: [W - 7762, H - 3994], rKrugs: [W - 8400, H - 2700],
} as Record<string, XY>
const LINKS: [string, string][] = [
  // blue top jungle: buff, gromp, wolves and their exits to the top lane, the mid lane and the base side
  ['buff', 'wolves'], ['buff', 'gromp'], ['buff', 'j2'], ['buff', 'j3'], ['gromp', 'j3'], ['gromp', 'tInner'], ['gromp', 'tOuter'],
  ['wolves', 'j1'], ['wolves', 'j2'], ['j1', 'tInhib'], ['j1', 'tInner'], ['j1', 'mInhib'], ['j2', 'mOuter'], ['j2', 'riverTop'], ['j3', 'tOuter'], ['j3', 'scuttleTop'],
  // top river: scuttle crab, baron pit and the way into the red jungle behind it
  ['scuttleTop', 'baron'], ['scuttleTop', 'riverTop'], ['baron', 'riverTop'], ['baron', 'rRed'], ['baron', 'rKrugs'],
  // mid and the river towards the dragon pit
  ['riverTop', 'mid'], ['riverTop', 'rRaptors'], ['mid', 'riverBot'], ['mInner', 'j4'], ['mOuter', 'raptors'],
  // blue bottom jungle: raptors, red buff, krugs and the way to the bot lane
  ['raptors', 'red'], ['raptors', 'riverBot'], ['raptors', 'j4'], ['red', 'krugs'], ['red', 'j5'], ['j4', 'j5'], ['j4', 'mInhib'], ['j4', 'bInhib'], ['j5', 'bInner'], ['krugs', 'bInner'], ['krugs', 'bOuter'],
  // dragon pit and its crab
  ['riverBot', 'dragon'], ['riverBot', 'scuttleBot'], ['dragon', 'scuttleBot'], ['dragon', 'red'], ['dragon', 'krugs'],
]
const gm = (n: string): XY => fromGame(G[n]), gmM = (n: string): XY => fromGame(mirror(G[n]))
for (const [a, b] of LINKS) {
  NAV_EDGES.push([addNav(gm(a)), addNav(gm(b))])
  NAV_EDGES.push([addNav(gmM(a)), addNav(gmM(b))])
}
export const NAV_NODES = NAV
export const NAV_LINKS = NAV_EDGES
const NN = NAV.length
const DIST: number[][] = Array.from({ length: NN }, (_, i) => Array.from({ length: NN }, (_, j) => (i === j ? 0 : Infinity)))
const NEXT: number[][] = Array.from({ length: NN }, (_, i) => Array.from({ length: NN }, (_, j) => (i === j ? j : -1)))
for (const [a, b] of NAV_EDGES) { const d = near(NAV[a], NAV[b]); if (d < DIST[a][b]) { DIST[a][b] = DIST[b][a] = d; NEXT[a][b] = b; NEXT[b][a] = a } }
for (let k = 0; k < NN; k++) for (let i = 0; i < NN; i++) for (let j = 0; j < NN; j++) {
  if (DIST[i][k] + DIST[k][j] < DIST[i][j]) { DIST[i][j] = DIST[i][k] + DIST[k][j]; NEXT[i][j] = NEXT[i][k] }
}


/** Waypoints (ending at `to`) for walking from `from` to `to` over the navigation graph. */
export function route(from: XY, to: XY): XY[] {
  // enter and leave the graph at whichever of the three nearest nodes gives the shortest total walk
  const nearest3 = (p: XY) => NAV.map((q, i) => [i, near(p, q)] as [number, number]).sort((x, y) => x[1] - y[1]).slice(0, 3)
  let a = 0, b = 0, best = Infinity
  for (const [i, di] of nearest3(from)) for (const [j, dj] of nearest3(to)) {
    const d = di + DIST[i][j] + dj
    if (d < best) { best = d; a = i; b = j }
  }
  const pts: XY[] = []
  for (let c = a; c !== b && c >= 0; c = NEXT[c][b]) pts.push(NAV[c])
  pts.push(NAV[b])
  // drop leading nodes that are behind us (we are already past them on the way to the next one) and trailing ones past the target
  while (pts.length > 1 && near(from, pts[1]) < near(pts[0], pts[1])) pts.shift()
  while (pts.length > 1 && near(to, pts[pts.length - 2]) < near(pts[pts.length - 1], pts[pts.length - 2])) pts.pop()
  return [...pts, to]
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
