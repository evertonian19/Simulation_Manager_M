// Player ratings from per-game pro data (pure functions, no I/O). See scripts/data/games.ts for the data and audit.ts for validation.
//
// Model: every player-game is reduced to role-relative metrics (lane gold/CS diff vs the opposing laner, damage share, kill participation,
// deaths share, ...). Metrics are averaged per player with an exponential age decay, z-scored within role across the whole league,
// shrunk toward the role mean by n/(n+k) (small samples regress instead of spiking) and combined into one skill z. The team-result signal
// (shrunk win rate) is blended in, then OVR = 70 + 9z. Attributes are OVR plus a damped, clamped per-attribute offset so profiles are coherent.
import type { Pos } from './derive'

export interface PG {
  gameId: string; date: string; page: string; link: string; team: string; role: Pos; win: boolean
  k: number; d: number; a: number; gold: number; cs: number; dmg: number; vis: number; min: number
  tk: number; td: number; tdmg: number; tgold: number // own team totals; td = deaths of own team
  ogold: number; ocs: number // opposing laner (same role)
}

export const METRICS = ['gdm', 'csdm', 'dmgSh', 'kp', 'eff', 'surv', 'kda', 'vspm', 'killSh'] as const
export type Metric = (typeof METRICS)[number]
export const GROUPS = ['laning', 'teamfight', 'macro', 'mechanics', 'mental', 'aggression'] as const
export type Group = (typeof GROUPS)[number]

export function metricsOf(g: PG): Record<Metric, number> {
  const min = Math.max(g.min, 10)
  return {
    gdm: (g.gold - g.ogold) / min, csdm: (g.cs - g.ocs) / min,
    dmgSh: g.dmg / Math.max(1, g.tdmg), kp: (g.k + g.a) / Math.max(1, g.tk),
    eff: (g.dmg / Math.max(1, g.tdmg)) / Math.max(0.01, g.gold / Math.max(1, g.tgold)),
    surv: -g.d / Math.max(1, g.td), kda: Math.log1p(Math.min(15, (g.k + g.a) / Math.max(1, g.d))),
    vspm: g.vis / min, killSh: g.k / Math.max(1, g.tk),
  }
}

export type Preset = 'lane' | 'balanced' | 'impact'
const BASE: Record<Preset, Record<Metric, number>> = {
  lane: { gdm: .30, csdm: .15, dmgSh: .10, kp: .10, eff: .10, surv: .10, kda: .05, vspm: .05, killSh: .05 },
  balanced: { gdm: .20, csdm: .10, dmgSh: .15, kp: .12, eff: .10, surv: .12, kda: .10, vspm: .06, killSh: .05 },
  impact: { gdm: .12, csdm: .05, dmgSh: .20, kp: .18, eff: .12, surv: .12, kda: .12, vspm: .05, killSh: .04 },
}
const ROLE_MASK: Record<Pos, Partial<Record<Metric, number>>> = {
  TOP: {}, MID: {}, ADC: {},
  JGL: { csdm: 0.4, vspm: 1.5, kp: 1.4 },
  SUP: { csdm: 0, gdm: 0.3, dmgSh: 0.3, eff: 0.3, kp: 1.5, vspm: 3, kda: 1.5 },
}
export function weights(preset: Preset, role: Pos): Record<Metric, number> {
  const w = Object.fromEntries(METRICS.map((m) => [m, BASE[preset][m] * (ROLE_MASK[role][m] ?? 1)])) as Record<Metric, number>
  const s = METRICS.reduce((a, m) => a + w[m], 0)
  for (const m of METRICS) w[m] /= s
  return w
}
/** Which metrics feed each attribute group (role-specific where a metric is meaningless for the role). */
export function groupMetrics(role: Pos): Record<Group, Metric[]> {
  return {
    laning: role === 'TOP' || role === 'MID' || role === 'ADC' ? ['gdm', 'csdm'] : ['gdm'],
    teamfight: role === 'SUP' ? ['kp'] : ['kp', 'dmgSh'],
    macro: ['vspm'], // plus the team-result z, added in rate()
    mechanics: role === 'SUP' ? ['kda'] : ['eff', 'kda'],
    mental: ['surv'], aggression: ['killSh'],
  }
}

export interface Params { k: number; resW: number; preset: Preset; halfLifeDays: number }
export const DEFAULT_PARAMS: Params = { k: 30, resW: 0.15, preset: 'balanced', halfLifeDays: 400 }
export const MIN_N = 15 // effective games before a player counts toward the league distribution

export interface Rating {
  key: string; link: string; role: Pos; n: number; games: number; z: number; skillZ: number; resultZ: number
  groupZ: Record<Group, number>; consistencyZ: number; winRate: number; lastTeam: string; lastDate: string
}
export const keyOf = (link: string, role: Pos) => `${link}|${role}`
const DAY = 86400000
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const sdOf = (xs: number[], m = mean(xs)) => Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

/** Ratings using only games before `asOf` (ISO date). Deterministic. */
export function rate(pg: PG[], asOf: string, p: Params = DEFAULT_PARAMS): Map<string, Rating> {
  const t1 = Date.parse(asOf)
  const groups = new Map<string, { rows: PG[]; ws: number[] }>()
  for (const g of pg) {
    const t = Date.parse(g.date.replace(' ', 'T') + 'Z')
    if (!(t < t1)) continue
    const w = Math.pow(0.5, (t1 - t) / DAY / p.halfLifeDays)
    const key = keyOf(g.link, g.role)
    const e = groups.get(key) ?? { rows: [], ws: [] }
    e.rows.push(g); e.ws.push(w)
    groups.set(key, e)
  }
  type Agg = { key: string; role: Pos; link: string; n: number; games: number; m: Record<Metric, number>; win: number; rows: PG[]; ws: number[] }
  const aggs: Agg[] = []
  for (const [key, e] of groups) {
    const n = e.ws.reduce((a, b) => a + b, 0)
    const m = Object.fromEntries(METRICS.map((x) => [x, 0])) as Record<Metric, number>
    let win = 0
    e.rows.forEach((g, i) => { const mm = metricsOf(g); for (const x of METRICS) m[x] += (mm[x] * e.ws[i]) / n; win += (g.win ? 1 : 0) * e.ws[i] })
    aggs.push({ key, role: e.rows[0].role, link: e.rows[0].link, n, games: e.rows.length, m, win, rows: e.rows, ws: e.ws })
  }
  const out = new Map<string, Rating>()
  for (const role of ['TOP', 'JGL', 'MID', 'ADC', 'SUP'] as Pos[]) {
    const all = aggs.filter((a) => a.role === role)
    const ref = all.filter((a) => a.n >= MIN_N)
    if (ref.length < 5) continue
    const mu = {} as Record<Metric, number>, sg = {} as Record<Metric, number>
    for (const x of METRICS) { mu[x] = mean(ref.map((a) => a.m[x])); sg[x] = sdOf(ref.map((a) => a.m[x]), mu[x]) }
    const w = weights(p.preset, role), gm = groupMetrics(role)
    const shrink = (a: Agg) => a.n / (a.n + p.k)
    const z = (a: Agg, x: Metric) => ((a.m[x] - mu[x]) / sg[x]) * shrink(a)
    const skillRaw = (a: Agg) => METRICS.reduce((s, x) => s + w[x] * z(a, x), 0)
    const skillSd = sdOf(ref.map(skillRaw))
    // per-game composite spread -> consistency
    const gameComp = (g: PG) => { const mm = metricsOf(g); return METRICS.reduce((s, x) => s + w[x] * ((mm[x] - mu[x]) / sg[x]), 0) }
    const vol = (a: Agg) => (a.rows.length >= 10 ? sdOf(a.rows.map(gameComp)) : null)
    const volRef = ref.map(vol).filter((v): v is number => v != null)
    const vMu = mean(volRef), vSd = sdOf(volRef, vMu)
    const wr = (a: Agg) => (a.win + 0.5 * p.k) / (a.n + p.k)
    const resRef = ref.map((a) => (wr(a) - 0.5) / 0.1)
    const resSd = sdOf(resRef)
    for (const a of all) {
      const skillZ = skillRaw(a) / skillSd
      const resultZ = clamp((wr(a) - 0.5) / 0.1 / resSd, -3, 3)
      const zt = (1 - p.resW) * skillZ + p.resW * resultZ
      const gz = Object.fromEntries(GROUPS.map((gr) => {
        const zs = gm[gr].map((x) => z(a, x) / (sg[x] ? 1 : 1))
        const base = mean(zs.map((v, i) => v / (sdOfMetricShrunk(ref, role, gm[gr][i], mu, sg, p.k) || 1)))
        return [gr, gr === 'macro' ? 0.5 * base + 0.5 * resultZ : base]
      })) as Record<Group, number>
      const v = vol(a)
      const consistencyZ = v == null ? 0 : clamp(-((v - vMu) / vSd) * shrink(a), -3, 3)
      const last = a.rows.reduce((l, g) => (g.date > l.date ? g : l), a.rows[0])
      out.set(a.key, { key: a.key, link: a.link, role, n: a.n, games: a.games, z: zt, skillZ, resultZ, groupZ: gz, consistencyZ, winRate: a.win / a.n, lastTeam: last.team, lastDate: last.date })
    }
  }
  return out
}
// z of a single metric has sd <= shrink factor; renormalise so groups are comparable (approximation: use the sd of shrunk z across ref players)
const sdCache = new WeakMap<object, Map<string, number>>()
function sdOfMetricShrunk(ref: { n: number; m: Record<Metric, number> }[], role: Pos, x: Metric, mu: Record<Metric, number>, sg: Record<Metric, number>, k: number): number {
  let c = sdCache.get(ref); if (!c) { c = new Map(); sdCache.set(ref, c) }
  const key = `${role}${x}`
  if (!c.has(key)) c.set(key, sdOf(ref.map((a) => ((a.m[x] - mu[x]) / sg[x]) * (a.n / (a.n + k)))))
  return c.get(key)!
}

/** Parameters used for the shipped ratings: balanced metric mix, three seasons with a ~15-month half-life, moderate shrinkage. */
export const GAME_RATING_PARAMS: Params = { k: 40, resW: 0.2, preset: 'balanced', halfLifeDays: 450 }

const baseName = (s: string) => s.replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase()
/** A player's rating by Leaguepedia page: exact key, then the same name ignoring case/disambiguation (spellings differ between pages). */
export function findRating(map: Map<string, Rating>, link: string, role: Pos): Rating | undefined {
  const hit = map.get(keyOf(link, role))
  if (hit) return hit
  const same = [...map.values()].filter((r) => r.role === role && baseName(r.link) === baseName(link))
  return same.sort((a, b) => b.n - a.n)[0]
}
/** Day after the newest game, so "as of" is derived from the data (deterministic). */
export function asOfDate(pg: PG[]): string {
  const last = pg.reduce((m, g) => (g.date > m ? g.date : m), '')
  return new Date(Date.parse(last.replace(' ', 'T') + 'Z') + 86400000).toISOString().slice(0, 10)
}

export const ovrOf = (z: number) => clamp(Math.round(70 + 9 * z), 45, 97)
/** Attribute = OVR plus a damped, clamped offset, so a player's profile is coherent but still has real strengths and weaknesses. */
export function attrsOf(r: Rating): Record<'laning' | 'teamfight' | 'macro' | 'mechanics' | 'mental' | 'consistency' | 'aggression', number> {
  const ovr = 70 + 9 * r.z
  const at = (gz: number) => clamp(Math.round(ovr + clamp(4.5 * (gz - r.z), -12, 12)), 35, 99)
  return {
    laning: at(r.groupZ.laning), teamfight: at(r.groupZ.teamfight), macro: at(r.groupZ.macro), mechanics: at(r.groupZ.mechanics),
    mental: at(r.groupZ.mental), consistency: at(r.consistencyZ), aggression: at(r.groupZ.aggression),
  }
}
