// Champion movement for the broadcast minimap. Pure presentation: it reads the simulation state (events, lane push, towers, camps) and never touches the
// simulation's RNG, so match outcomes do not depend on it. Champions walk at real move speed along a navigation graph, lanes have a minion wave that
// crashes into towers and bounces back, laners stand on their side of the wave outside tower range, junglers walk camp to camp, players recall and walk back,
// and fights/objectives are attended by the players involved (who start walking before the event happens).
import type { GameEvent } from './matchSim'
import { FIRST_WAVE, newWave, stepWave, type LaneWave } from './waves'
import { WARD_SPOTS, BASE, clearLine, snapToWalk, CAMPS, LANES, OBJ_POS, lanePos, route, routeLength, towerP, type Lane, type XY } from './mapGeo'

type Side = 'blue' | 'red'
export interface MovePlayer { idx: number; side: Side; role: 'TOP' | 'JGL' | 'MID' | 'ADC' | 'SUP'; home: Lane | 'JGL'; respawnAt: number; deathAt: number }
export interface MoveCtx {
  parts: MovePlayer[]
  events: GameEvent[]
  lanePush: number[]
  towerDown: Record<Side, number[]>
  lastCamp: Record<Side, { c: number; t: number } | null>
  routePtr: Record<Side, number>
  objective: (t: number) => string | null
  compType: (s: Side) => string
  ahead: (s: Side) => boolean
}

/** Map units per second (≈ 365 game units/s on a 14870-unit map): the average pace, used for rough estimates. */
export const SPEED = 365 / 14870
/** Base move speed (game units/s) by role; everyone buys boots (+45) at the first back. */
const BASE_MS: Record<MovePlayer['role'], number> = { TOP: 345, JGL: 350, MID: 340, ADC: 330, SUP: 340 }
const BOOTS_AT = 270
/** Move speed of a player at game time `s`, in map units per second. */
export const speedOf = (role: MovePlayer['role'], s: number) => (BASE_MS[role] + (s >= BOOTS_AT ? 45 : 0)) / 14870
/** The fastest anyone can walk (the quickest role with boots, plus a little slack for small bursts). */
export const MAX_SPEED = 410 / 14870
const STEP = 1 // seconds per movement step
export const TRACK = 10 // sub-positions stored per frame (one per second)
const hash = (a: number, b: number) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1 }
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])
const OBJ_KINDS = new Set(['dragon', 'baron', 'elder', 'herald', 'grubs'])

interface Act { from: number; until: number; site: XY; players?: number[]; side?: Side; lane?: Lane; spread: number }
interface TpPlan { start: number; end: number; to: XY }
interface Recall { walkUntil: number; start: number; end: number; spot: XY }
interface St { nextWard: number; errand?: XY; pos: XY; route: XY[]; goal: XY | null; tpAt: number; plan?: TpPlan; rc?: Recall }
export interface WardLog { idx: number; side: Side; at: XY; t0: number; t1: number; control: boolean }
export const WARD_RADIUS = 0.058
export interface RecallLog { idx: number; start: number; end: number; at: XY }

export interface Mover {
  advance(now: number): { pos: XY[]; track: XY[][] }
  pos(i: number): XY
  /** Seconds a player needs to walk to a site from his last known position. */
  eta(i: number, to: XY): number
  wave(l: Lane): number
  /** Per lane: front line position, blue minions, red minions. */
  waveState(): [number, number, number][]
  /** Starts a recall; returns when he reaches the fountain (now if he could not recall). */
  recall(i: number, now: number): number
  recalls: RecallLog[]
  wards: WardLog[]
  readonly lastT: number
}

export function createMovement(ctx: MoveCtx): Mover {
  const { parts } = ctx
  const st: St[] = parts.map((p) => ({ pos: [...BASE[p.side]] as XY, route: [], goal: null, tpAt: -1, nextWard: p.role === 'SUP' ? 35 : p.role === 'JGL' ? 150 : 200 + p.idx * 17 }))
  const waves: LaneWave[] = [newWave(), newWave(), newWave()]
  const wave = [0.5, 0.5, 0.5] // front line of each lane (where the two waves meet), mirrored from `waves`
  let lastT = 0, known = 0
  const recallLog: RecallLog[] = []
  const wardLog: WardLog[] = []
  let acts: Act[] = []

  const sgn = (s: Side) => (s === 'blue' ? 1 : -1)
  /** Lane progress of the first tower still standing for `side`; waves and players stay on the near side of it. */
  const frontP = (side: Side, li: number) => { const down = ctx.towerDown[side][li]; return down >= 3 ? (side === 'blue' ? 0.04 : 0.96) : towerP(side, LANES[li], down) }
  const hiP = (li: number) => frontP('red', li) - 0.03, loP = (li: number) => frontP('blue', li) + 0.03
  const safe = (side: Side, li: number, p: number) => (side === 'blue' ? Math.min(p, frontP('red', li) - 0.065) : Math.max(p, frontP('blue', li) + 0.065))

  /** Read the events the simulation has added since the last call and turn them into "who goes where, when" windows. */
  function ingest() {
    const evs = ctx.events
    for (; known < evs.length; known++) {
      const e = evs[known], site: XY = [e.x, e.y]
      if (e.type === 'kill') {
        const who = [e.killer, e.victim, ...(e.assists ?? [])].filter((x): x is number => x !== undefined)
        // a teamfight (four or more involved on a kill): everyone on both teams who is alive walks to it, not only the killer, victim and assisters
        if (who.length >= 4) for (const p of parts) if (!who.includes(p.idx)) who.push(p.idx)
        acts.push({ from: e.t - 32, until: e.t + 5, site, players: who, spread: 0.03, lane: e.lane })
      } else if (OBJ_KINDS.has(e.type)) {
        // winners take it; the other team is there too when a fight happened at the pit around the same time
        acts.push({ from: e.t - 40, until: e.t + 7, site, side: e.side, spread: 0.045 })
        const fought = acts.some((a) => a.players && Math.abs(a.until - 5 - e.t) < 20 && dist(a.site, site) < 0.1)
        if (fought) acts.push({ from: e.t - 30, until: e.t + 7, site, side: e.side === 'blue' ? 'red' : 'blue', spread: 0.045 })
      } else if (e.type === 'tower' || e.type === 'inhib') {
        acts.push({ from: e.t - 14, until: e.t + 3, site, side: e.side, lane: e.lane, spread: 0.03 })
      } else if (e.type === 'nexus') {
        acts.push({ from: e.t - 22, until: e.t + 10, site, side: e.side, spread: 0.05 })
      } else if (e.type === 'tp' && e.killer !== undefined && e.dur !== undefined) {
        // Teleport: stands still for the channel, is gone during the dash and appears at the destination
        st[e.killer].plan = { start: e.t, end: e.t + e.dur, to: [e.x, e.y] }
      }
    }
  }

  const laneStand = (p: MovePlayer, s: number): XY => {
    const l = p.home === 'JGL' ? 'MID' : p.home, li = LANES.indexOf(l)
    const dir = sgn(p.side)
    const off = -dir * (p.role === 'SUP' ? 0.028 : p.role === 'ADC' ? 0.04 : 0.036) + hash(p.idx, Math.floor(s / 25)) * 0.006
    return lanePos(l, clamp(safe(p.side, li, wave[li] + off), loP(li), hiP(li)))
  }

  /** Where this player wants to be when nothing special is happening. */
  function idleGoal(p: MovePlayer, s: number): XY {
    const m = s / 60, side = p.side, dir = sgn(side)
    if (p.home === 'JGL' && m < 14) {
      const lc = ctx.lastCamp[side]
      if (lc && s - lc.t < 40) return CAMPS[lc.c].pos
      return CAMPS[(side === 'blue' ? 0 : 6) + (ctx.routePtr[side] % 6)].pos
    }
    const splitTop = p.role === 'TOP' && ctx.compType(side) === 'split'
    if (m < 14 || splitTop) return laneStand(p, s)
    // mid/late game: contest objectives first, otherwise the team moves as a group
    const obj = ctx.objective(s + 45)
    if (obj) {
      const pit = obj === 'dragon' || obj === 'elder' || obj === 'grubs' ? OBJ_POS.dragon : OBJ_POS.baron
      const pitSite = obj === 'grubs' ? OBJ_POS.baron : pit
      // each team sets up on its own side of the pit; frontline closer, carry and support a step behind
      const back = p.role === 'ADC' || p.role === 'SUP' ? 0.035 : p.role === 'MID' ? 0.02 : 0
      return [clamp(pitSite[0] - dir * (0.03 + back) + hash(p.idx, 1) * 0.015, 0.03, 0.97), clamp(pitSite[1] + dir * (0.03 + back) + hash(p.idx, 2) * 0.015, 0.03, 0.97)]
    }
    const pushes = LANES.map((_, i) => ctx.lanePush[i] * dir)
    const ahead = ctx.ahead(side)
    const li = ahead ? pushes.indexOf(Math.max(...pushes)) : pushes.indexOf(Math.min(...pushes)) // behind: defend the lane the enemy pushes
    const l = LANES[li]
    const toward = ahead ? wave[li] - dir * 0.05 : (side === 'blue' ? frontP('blue', li) + 0.07 : frontP('red', li) - 0.07)
    // the top laner plays the side lane (1-3-1) unless the team is grouping on his lane; the rest stand in formation: frontline ahead, carry and support behind
    if (p.role === 'TOP' && l !== 'TOP') return laneStand(p, s)
    const g = lanePos(l, clamp(safe(side, li, toward), loP(li) - 0.05, hiP(li) + 0.05))
    const depth = p.role === 'JGL' ? 0.035 : p.role === 'MID' ? 0 : p.role === 'TOP' ? 0.03 : p.role === 'ADC' ? -0.03 : -0.02
    const ph = lanePos(l, clamp(safe(side, li, toward + dir * depth), loP(li) - 0.05, hiP(li) + 0.05))
    return [clamp(ph[0] + hash(p.idx, 3) * 0.02 - (g[0] - ph[0]) * 0, 0.03, 0.97), clamp(ph[1] + hash(p.idx, 4) * 0.02, 0.03, 0.97)]
  }

  const WARD_EVERY: Record<MovePlayer['role'], number> = { SUP: 55, JGL: 85, MID: 140, TOP: 170, ADC: 200 }
  /** A ward trip: pick a spot on the way (own entrances early, the river mid game, deep spots when ahead) and walk there. */
  function wardErrand(p: MovePlayer, s: number): XY | null {
    const q = st[p.idx], m = s / 60
    if (q.errand) {
      if (dist(q.pos, q.errand) < 0.02) { // arrived: the ward goes down, lasts 90 s (150 s for a support's upgraded trinket)
        const life = p.role === 'SUP' && m >= 3 ? 150 : 90
        wardLog.push({ idx: p.idx, side: p.side, at: [...q.errand] as XY, t0: s, t1: s + life, control: m >= 6 && hash(p.idx, Math.floor(s)) > 0.82 })
        q.errand = undefined; q.nextWard = s + WARD_EVERY[p.role] * (1 + 0.25 * hash(p.idx, Math.floor(s / 7)))
        return null
      }
      if (s > q.nextWard + 60) { q.errand = undefined; q.nextWard = s + 30 } // gave up
      return q.errand ?? null
    }
    if (s < q.nextWard || (m < 3 && p.role !== 'SUP' && p.role !== 'JGL')) return null
    if (p.role === 'ADC' && m < 8) return null
    const depth = m < 3 ? 0 : m < 14 || !ctx.ahead(p.side) ? 1 : 2
    const spots = WARD_SPOTS.filter((w) => w.side === p.side && w.depth === depth)
    const pick = spots[Math.floor((hash(p.idx, Math.floor(s / 11)) * 0.5 + 0.5) * spots.length) % spots.length]
    q.errand = [...pick.at] as XY
    return q.errand
  }

  function goalOf(p: MovePlayer, s: number): XY {
    // before the channel starts a Teleport user stays where he is (the fight he teleports into does not pull him over land)
    const plan = st[p.idx].plan
    if (plan && s < plan.start) return idleGoal(p, s)
    // fights, objectives and structure attempts: the nearest-in-time window that includes this player
    let best: Act | null = null
    for (const a of acts) {
      if (s < a.from || s > a.until) continue
      const mine = a.players ? a.players.includes(p.idx) : a.side === p.side && (a.lane === undefined || p.home === 'JGL' || p.home === a.lane || s / 60 >= 14)
      if (mine && (!best || a.until < best.until)) best = a
    }
    if (best) {
      const j = (n: number) => hash(p.idx, Math.floor(best!.from) * 7 + n) * best!.spread
      return [clamp(best.site[0] + j(1), 0.03, 0.97), clamp(best.site[1] + j(2), 0.03, 0.97)]
    }
    const trip = wardErrand(p, s)
    return trip ?? idleGoal(p, s)
  }

  function updateWave(s: number) {
    for (let li = 0; li < 3; li++) {
      const lane = LANES[li], near = { blue: 0, red: 0 }
      for (const p of parts) {
        if (p.deathAt <= s && s < p.respawnAt) continue
        const pl = p.home === 'JGL' ? null : p.home
        if (pl === lane && dist(st[p.idx].pos, lanePos(lane, waves[li].front)) < 0.09) near[p.side]++
      }
      stepWave(waves[li], s, STEP, s < FIRST_WAVE ? 0 : ctx.lanePush[li], loP(li), hiP(li), near)
      wave[li] = waves[li].front
    }
  }

  function walk(i: number, rawGoal: XY, speed: number) {
    const q = st[i], goal = snapToWalk(rawGoal)
    // a goal that only drifted a little just moves the last waypoint (if the walk to it is still wall-free); a new destination is re-routed
    const prev = q.route.length > 1 ? q.route[q.route.length - 2] : q.pos
    if (!q.goal || dist(q.goal, goal) > 0.02 || !q.route.length || !clearLine(prev, goal)) q.route = route(q.pos, goal)
    else q.route[q.route.length - 1] = goal
    q.goal = goal
    let budget = speed * STEP
    while (budget > 0 && q.route.length) {
      const nx = q.route[0], d = dist(q.pos, nx)
      if (d <= budget) { q.pos = nx; q.route.shift(); budget -= d } else { q.pos = [q.pos[0] + ((nx[0] - q.pos[0]) / d) * budget, q.pos[1] + ((nx[1] - q.pos[1]) / d) * budget]; budget = 0 }
    }
  }

  function advance(now: number) {
    ingest()
    const span = Math.max(0, now - lastT)
    const steps = Math.max(1, Math.round(span / STEP))
    const marks = Array.from({ length: TRACK }, (_, j) => Math.max(0, Math.ceil((steps * (j + 1)) / TRACK) - 1))
    const track: XY[][] = parts.map(() => [])
    for (let k = 0; k < steps; k++) {
      const s = lastT + ((k + 1) * span) / steps
      updateWave(s)
      for (const p of parts) {
        const q = st[p.idx]
        if (p.deathAt <= s && s < p.respawnAt) { q.pos = [...BASE[p.side]] as XY; q.route = []; q.goal = null; q.plan = undefined; q.rc = undefined; continue }
        if (q.plan && s >= q.plan.start) {
          if (s < q.plan.end) continue // channelling, then dashing: untargetable, nobody walks
          q.pos = [...q.plan.to] as XY; q.route = []; q.goal = null; q.plan = undefined
        }
        if (q.rc) { // recall: back off to a safe spot, stand still for the 8 s channel, then appear at the fountain
          const rc = q.rc
          if (s >= rc.end) { q.pos = [...BASE[p.side]] as XY; q.route = []; q.goal = null; q.rc = undefined; continue }
          if (s >= rc.walkUntil) continue
          walk(p.idx, rc.spot, speedOf(p.role, s)); continue
        }
        walk(p.idx, goalOf(p, s), speedOf(p.role, s))
      }
      if (marks.includes(k)) for (const p of parts) for (let j = 0; j < TRACK; j++) if (marks[j] === k) track[p.idx][j] = [Math.round(st[p.idx].pos[0] * 1000) / 1000, Math.round(st[p.idx].pos[1] * 1000) / 1000]
    }
    // drop windows that are over
    acts = acts.filter((a) => a.until >= now - 1)
    lastT = now
    for (const p of parts) for (let j = 0; j < TRACK; j++) if (!track[p.idx][j]) track[p.idx][j] = [...st[p.idx].pos] as XY
    return { pos: parts.map((p) => [...st[p.idx].pos] as XY), track }
  }

  return {
    advance,
    pos: (i) => st[i].pos,
    eta: (i, to) => routeLength(st[i].pos, to) / speedOf(parts[i].role, lastT),
    wave: (l) => wave[LANES.indexOf(l)],
    waveState: () => waves.map((w) => [Math.round(w.front * 1000) / 1000, Math.round(w.blue), Math.round(w.red)] as [number, number, number]),
    recalls: recallLog, wards: wardLog,
    recall: (i, now) => {
      const p = parts[i], q = st[i]
      if (parts[i].respawnAt > now || q.rc) return now
      // safe spot: a little way back from where he stands, towards his own base along the nearest lane
      const toBase = BASE[p.side], d = dist(q.pos, toBase), f = Math.min(1, 0.07 / Math.max(d, 1e-6))
      const spot: XY = d < 0.12 ? q.pos : [q.pos[0] + (toBase[0] - q.pos[0]) * f, q.pos[1] + (toBase[1] - q.pos[1]) * f]
      const walk = d < 0.12 ? 0 : Math.min(6, routeLength(q.pos, spot) / speedOf(p.role, now))
      q.rc = { walkUntil: now + walk, start: now + walk, end: now + walk + 8, spot }
      recallLog.push({ idx: i, start: now + walk, end: now + walk + 8, at: spot })
      return now + walk + 8
    },
    get lastT() { return lastT },
  }
}

