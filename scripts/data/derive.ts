// Pure functions: raw scraped data in, player records out. verify.ts re-runs this on the cached raw data and diffs the result.
import { GAME_RATING_PARAMS, asOfDate, attrsOf, findRating, ovrOf, rate, type PG } from './ratings'
import { eccentricity, findEcc, type BRow } from './eccentricity'
import { ANNOUNCED, LP_ROLE, LP_TEAM, type GolChamp, type GolRow, type LpChange, type LpGame, type LpPlayer } from './sources'

export type Pos = 'TOP' | 'JGL' | 'MID' | 'ADC' | 'SUP'
export const ROLES: Pos[] = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
export const GOL_ROLE: Record<Pos, string> = { TOP: 'TOP', JGL: 'JUNGLE', MID: 'MID', ADC: 'ADC', SUP: 'SUPPORT' }
export const ATTR_KEYS = ['laning', 'teamfight', 'macro', 'mechanics', 'mental', 'consistency', 'aggression'] as const
export type AttrKey = (typeof ATTR_KEYS)[number]
export type Attrs = Record<AttrKey, number>

export interface Raw {
  champId: Record<string, string>
  lpPlayers: LpPlayer[]
  changes: LpChange[]
  games: Record<string, LpGame[]> // key = Leaguepedia page (games since the season used, or since 2026)
  gol: Record<string, GolRow[]> // key = gol.gg season (S16 = 2026; older seasons only for players without a 2026 record)
  champs: Record<string, GolChamp[]> // key = `${season}:${golId}`
  /** League-wide per-game rows (LCK + internationals, last three seasons). When present, ratings come from them instead of gol.gg percentiles. */
  pg?: PG[]
  /** Per-game spells / keystone / items / champion of the same games (2025-2026), the source of the eccentricity rating. */
  behavior?: BRow[]
}
export const SEASONS = ['S16', 'S15', 'S14']
export const SEASON_YEAR: Record<string, number> = { S16: 2026, S15: 2025, S14: 2024 }

export interface Stats {
  games: number; winRate: number; kda: number; kills: number; deaths: number; assists: number
  csm: number; gpm: number; kp: number; dmgPct: number; goldPct: number; dpm: number; vspm: number
  gd15: number; csd15: number; xpd15: number; fb: number; fbVictim: number; solo: number
}
export interface PoolEntry { games: number; wins: number; kda: number }
export interface Built {
  id: string; ign: string; team: string; role: Pos; overall: number; attrs: Attrs
  pool: Record<string, number>; poolStats: Record<string, PoolEntry>; stats: Stats | null
  sampleSize: number; form: number; confirmed: boolean; rosterSource: string; placeholder: boolean
  statsSeason: string | null; noRecord: boolean; clShare: number; lpPage: string | null; golId: string | null
  eccentricity?: number; traitBias?: { temper: number; resilience: number; ambition: number; ego: number }
}

/** First-division games only: no Challengers (CL) / academy / youth / showmatch / scrim pages. */
export const isMajor = (page: string) => !/\bCL\b|Challengers|Showmatch|Academy|Youth|Rising|Scrim/i.test(page)
/** Records made mostly in Challengers are weaker evidence of first-division level: ratings shrink toward 40 by up to this share. */
export const CL_DISCOUNT = 0.3
const num = (s: string | number) => (typeof s === 'number' ? s : parseFloat(String(s).replace('%', '')) || 0)
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const baseName = (s: string) => s.replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase()

/** Deterministic pseudo-random offset in [-4, 4] from a string (FNV-1a), so unknown players differ but a rebuild gives the same file. */
function unknownOffset(key: string): number {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (((h >>> 0) % 1000) / 999) * 8 - 4
}

/** Share of pool values at or below v (mid-rank for ties), 0..1. */
export function percentile(v: number, pool: number[]): number {
  if (!pool.length) return 0.5
  let below = 0, equal = 0
  for (const x of pool) { if (x < v) below++; else if (x === v) equal++ }
  return (below + equal / 2) / pool.length
}
/** 0..1 -> 40..99 */
export const toRating = (p: number) => Math.round(40 + 59 * clamp(p, 0, 1))

export function aggregateGames(games: LpGame[]) {
  const n = games.length
  const wins = games.filter((g) => g.win).length
  const K = games.reduce((a, g) => a + g.k, 0), D = games.reduce((a, g) => a + g.d, 0), A = games.reduce((a, g) => a + g.a, 0)
  return { games: n, wins, kda: (K + A) / Math.max(D, 1), k: K, d: D, a: A }
}

// ---------- roster ----------
export interface Slot { team: string; role: Pos; id: string; lp: LpPlayer | null; confirmed: boolean; source: string; evidence: string; alternatives: string[] }

export function buildRoster(raw: Raw): Slot[] {
  const out: Slot[] = []
  for (const [team, lpTeam] of Object.entries(LP_TEAM)) {
    for (const role of ROLES) {
      const ann = ANNOUNCED[team]?.[role]
      if (ann) { // officially announced before the wiki caught up: that player, exclusively
        const lp = raw.lpPlayers.find((p) => p.id.toLowerCase() === ann.id.toLowerCase() && p.team === lpTeam)
        if (lp) { out.push({ team, role, id: `${team}-${role}`, lp, confirmed: true, source: ann.source, evidence: `announced ${ann.date}`, alternatives: [] }); continue }
      }
      const cands = raw.lpPlayers.filter((p) => p.team === lpTeam && LP_ROLE[p.role] === role && p.retired !== '1' && p.sub !== '1')
        .filter((p) => {
          // a player with a later "Leave" than "Join" (or only a "Leave") since the roster window is gone, even if the wiki's team field is stale
          const ev = raw.changes.filter((c) => c.team === lpTeam && baseName(c.player) === p.id.toLowerCase() && /top|jungle|mid|bot|support/i.test(c.roles))
          const join = ev.filter((c) => c.direction === 'Join').map((c) => c.date).sort().pop()
          const leave = ev.filter((c) => c.direction === 'Leave').map((c) => c.date).sort().pop()
          return !(leave && (!join || leave > join))
        })
        .map((p) => ({ p, major: (raw.games[p.page] ?? []).filter((g) => isMajor(g.page)).length }))
        .sort((a, b) => b.major - a.major)
      const id = `${team}-${role}`
      if (!cands.length) { out.push({ team, role, id, lp: null, confirmed: false, source: '', evidence: 'no player announced', alternatives: [] }); continue }
      const lp = cands[0].p
      const join = raw.changes.filter((c) => c.team === LP_TEAM[team] && c.direction === 'Join' && baseName(c.player) === lp.id.toLowerCase() && /top|jungle|mid|bot|support/i.test(c.roles)).pop()
      out.push({
        team, role, id, lp,
        confirmed: true,
        source: join?.source ?? '',
        evidence: join ? `official join ${join.date.slice(0, 10)}` : 'no departure recorded (contract continues)',
        alternatives: cands.slice(1).map((c) => `${c.p.id} (${c.major} major games)`),
      })
    }
  }
  return out
}

// ---------- gol.gg matching ----------
const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '')
export function matchGol(slot: Slot, rows: GolRow[], lpGames: number): GolRow | null {
  if (!slot.lp) return null
  const c = rows.filter((r) => norm(r.name) === norm(slot.lp!.id) && r.pos === GOL_ROLE[slot.role])
  if (!c.length) return null
  return c.sort((a, b) => Math.abs(num(a.games) - lpGames) - Math.abs(num(b.games) - lpGames))[0]
}

/** Latest season (2026 first) in which the player has a usable record on the list. */
export function pickSeason(slot: Slot, raw: Raw): { season: string; row: GolRow } | null {
  const lpN = (raw.games[slot.lp?.page ?? ''] ?? []).length
  for (const season of SEASONS) {
    const row = matchGol(slot, raw.gol[season] ?? [], lpN)
    if (row && num(row.games) >= 10) return { season, row }
  }
  return null
}

/** gol.gg champion names -> Data Dragon ids (ignores punctuation; falls back to id / first word). */
export function champIdOf(name: string, champId: Record<string, string>): string | null {
  if (champId[name]) return champId[name]
  const n = norm(name)
  const entries = Object.entries(champId)
  return entries.find(([k, v]) => norm(k) === n || norm(v) === n)?.[1] ?? entries.find(([k]) => norm(k.split('&')[0]) === n)?.[1] ?? null
}

export function statsFromGol(r: GolRow): Stats {
  const g = num(r.games)
  return {
    games: g, winRate: num(r.winRate), kda: num(r.kda), kills: num(r.kills), deaths: num(r.deaths), assists: num(r.assists),
    csm: num(r.csm), gpm: num(r.gpm), kp: num(r.kp), dmgPct: num(r.dmgPct), goldPct: num(r.goldPct), dpm: num(r.dpm), vspm: num(r.vspm),
    gd15: num(r.gd15), csd15: num(r.csd15), xpd15: num(r.xpd15), fb: num(r.fb), fbVictim: num(r.fbVictim),
    solo: g ? +(num(r.solo) / g).toFixed(3) : 0,
  }
}

// ---------- attributes ----------
type Metric = { get: (s: Stats) => number; invert?: boolean }
const M = {
  gd15: { get: (s) => s.gd15 }, csd15: { get: (s) => s.csd15 }, xpd15: { get: (s) => s.xpd15 },
  kp: { get: (s) => s.kp }, dmg: { get: (s) => s.dmgPct }, assists: { get: (s) => s.assists },
  win: { get: (s) => s.winRate }, eff: { get: (s) => (s.goldPct ? s.dmgPct / s.goldPct : 0) }, vspm: { get: (s) => s.vspm },
  dpm: { get: (s) => s.dpm }, solo: { get: (s) => s.solo }, kda: { get: (s) => s.kda },
  deaths: { get: (s) => s.deaths, invert: true }, fbv: { get: (s) => s.fbVictim, invert: true },
  fb: { get: (s) => s.fb }, kills: { get: (s) => s.kills },
} satisfies Record<string, Metric>

/** attribute -> metrics averaged by percentile (consistency is computed separately from per-game variance). */
export const FORMULA: Record<Pos, Record<Exclude<AttrKey, 'consistency'>, Metric[]>> = (() => {
  const base = {
    laning: [M.gd15, M.csd15, M.xpd15], teamfight: [M.kp, M.dmg], macro: [M.win, M.eff, M.vspm],
    mechanics: [M.dpm, M.solo, M.kda], mental: [M.deaths, M.fbv], aggression: [M.fb, M.kills, M.solo],
  }
  return {
    TOP: base, JGL: base, MID: base, ADC: base,
    SUP: { ...base, teamfight: [M.kp, M.assists], macro: [M.win, M.vspm, M.kp], mechanics: [M.kda, M.assists], aggression: [M.fb, M.kills] },
  }
})()

const OVR_W: Record<Pos, Attrs> = {
  TOP: { laning: .24, teamfight: .16, macro: .12, mechanics: .14, mental: .12, consistency: .12, aggression: .10 },
  JGL: { laning: .05, teamfight: .20, macro: .26, mechanics: .12, mental: .12, consistency: .13, aggression: .12 },
  MID: { laning: .20, teamfight: .16, macro: .14, mechanics: .18, mental: .10, consistency: .12, aggression: .10 },
  ADC: { laning: .16, teamfight: .24, macro: .08, mechanics: .20, mental: .10, consistency: .14, aggression: .08 },
  SUP: { laning: .08, teamfight: .22, macro: .26, mechanics: .08, mental: .14, consistency: .14, aggression: .08 },
}
export const MIN_POOL_GAMES = 25
const SMALL_SAMPLE = 30
const SMALL_PENALTY_GAMES = 80

const sd = (xs: number[]) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length) }

/** Lower is steadier: spread of per-game deaths and of per-game (kills+assists). */
export function volatility(games: LpGame[]): number | null {
  if (games.length < 20) return null
  const ka = games.map((g) => g.k + g.a), d = games.map((g) => g.d)
  const mka = ka.reduce((a, b) => a + b, 0) / ka.length
  return sd(d) + (mka ? sd(ka) / mka : 0) * 2
}

export function mastery(c: PoolEntry, playerKda: number, ovr: number): number {
  const wr = (c.wins + 2.5) / (c.games + 5)
  const kr = ((c.kda * c.games + playerKda * 3) / (c.games + 3)) / Math.max(playerKda, 0.1)
  const bonus = clamp(8 * (kr - 1), -8, 8)
  return clamp(Math.round(45 + 30 * (1 - Math.exp(-c.games / 5)) + 40 * (wr - 0.5) + bonus + (ovr - 75) * 0.3), 40, 98)
}

/**
 * Hidden personality traits are shifted by what the player really does, compared with the other players of his role (z-scores of per-game stats):
 * temper <- deaths and solo kills (risk taking), resilience <- first-blood victim rate (low) and 15-minute gold diff (high), ambition <- damage and gold share (wants resources),
 * ego <- first-blood and damage share (wants the kills). Each is scaled to about +-12 points; psyche.personalityOf adds it to the attribute-based base.
 */
export function addTraitBias(players: Built[]) {
  const zOf = (group: Built[], f: (s: Stats) => number) => {
    const xs = group.map((p) => f(p.stats!)), m = xs.reduce((a, b) => a + b, 0) / xs.length
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length) || 1
    return (p: Built) => (f(p.stats!) - m) / sd
  }
  for (const role of ROLES) {
    const g = players.filter((p) => p.role === role && p.stats && p.stats.games >= 15)
    if (g.length < 4) continue
    const deaths = zOf(g, (s) => s.deaths), solo = zOf(g, (s) => s.solo), fbv = zOf(g, (s) => s.fbVictim), gd = zOf(g, (s) => s.gd15)
    const dmg = zOf(g, (s) => s.dmgPct), gold = zOf(g, (s) => s.goldPct), fb = zOf(g, (s) => s.fb)
    const sc = (v: number) => Math.round(clamp(9 * v, -12, 12))
    for (const p of g) p.traitBias = {
      temper: sc(0.6 * deaths(p) + 0.4 * solo(p)), resilience: sc(-0.5 * fbv(p) + 0.5 * gd(p)),
      ambition: sc(0.5 * dmg(p) + 0.5 * gold(p)), ego: sc(0.5 * fb(p) + 0.5 * dmg(p)),
    }
  }
}

const median = (xs: number[]) => { const v = [...xs].sort((a, b) => a - b); return v[Math.floor(v.length / 2)] }

export function build(raw: Raw): { players: Built[]; slots: Slot[]; notes: string[] } {
  const slots = buildRoster(raw)
  const notes: string[] = []
  const poolFor = (season: string, role: Pos) => {
    const seen = new Set<string>(); const out: Stats[] = []
    for (const r of raw.gol[season] ?? []) if (r.pos === GOL_ROLE[role] && num(r.games) >= MIN_POOL_GAMES && !seen.has(r.id)) { seen.add(r.id); out.push(statsFromGol(r)) }
    return out
  }

  // per-role volatility among the LCK starters (the only group we have per-game rows for)
  const vol: Record<string, number | null> = {}
  for (const s of slots) if (s.lp) vol[s.id] = volatility((raw.games[s.lp.page] ?? []).filter((g) => isMajor(g.page)))
  const volPool = (role: Pos) => slots.filter((s) => s.role === role && vol[s.id] != null).map((s) => vol[s.id] as number)

  const rated = raw.pg?.length ? rate(raw.pg, asOfDate(raw.pg), GAME_RATING_PARAMS) : null
  const ecc = raw.behavior?.length ? eccentricity(raw.behavior) : null
  const real: Built[] = []
  for (const s of slots) {
    if (!s.lp) continue
    const pick = pickSeason(s, raw)
    if (!pick) continue
    const { season, row } = pick
    const stats = statsFromGol(row)
    const sample = stats.games
    const w = Math.min(1, sample / 50) // small samples are pulled toward the 50th percentile
    const pool = poolFor(season, s.role)
    const lpAll = raw.games[s.lp.page] ?? []
    const major = lpAll.filter((g) => isMajor(g.page))
    const clShare = lpAll.length ? +(1 - major.length / lpAll.length).toFixed(3) : 0
    const level = 1 - CL_DISCOUNT * clShare
    const attrs = {} as Attrs
    for (const k of ATTR_KEYS) {
      if (k === 'consistency') {
        const v = vol[s.id]
        const p = v == null ? 0.5 : 1 - percentile(v, volPool(s.role))
        attrs[k] = Math.round(45 + (50 * (0.5 + (p - 0.5) * Math.min(1, major.length / 50))) * level) // 45..95, relative to LCK starters
        continue
      }
      const ps = FORMULA[s.role][k].map((m) => {
        const p = percentile(m.get(stats), pool.map(m.get))
        return m.invert ? 1 - p : p
      })
      attrs[k] = Math.round(40 + (toRating(0.5 + (ps.reduce((a, b) => a + b, 0) / ps.length - 0.5) * w) - 40) * level)
    }
    const attrOvr = ATTR_KEYS.reduce((a, k) => a + OVR_W[s.role][k] * attrs[k], 0)
    const winP = 0.5 + (percentile(stats.winRate, pool.map((x) => x.winRate)) - 0.5) * w
    let overall = Math.round(0.85 * attrOvr + 0.15 * (40 + (toRating(winP) - 40) * level))
    // ratings from three seasons of per-game data (lane/opponent/team relative, time-decayed, shrunk for small samples) replace the box-score percentiles;
    // with few games they are blended with the percentile model
    const r = rated && findRating(rated, s.lp.page, s.role)
    if (r && r.n >= 6) {
      const wr = Math.min(1, r.n / 30), ra = attrsOf(r)
      for (const k of ATTR_KEYS) attrs[k] = Math.round(wr * ra[k] + (1 - wr) * attrs[k])
      overall = Math.round(wr * ovrOf(r.z) + (1 - wr) * overall)
      notes.push(`rated ${s.lp.id}: ${overall} from ${Math.round(r.n)} weighted games`)
    }
    // few pro games in three seasons (rookies, newcomers): the estimate is shaky, so lean cautious by up to 4 points
    const lname = s.lp.page.replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase()
    const proGames = raw.pg ? raw.pg.filter((g) => g.role === s.role && g.link.replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase() === lname).length : sample
    const pen = proGames < SMALL_PENALTY_GAMES ? Math.round(4 * (1 - proGames / SMALL_PENALTY_GAMES)) : 0
    if (pen > 0) {
      overall = Math.max(40, overall - pen)
      for (const k of ATTR_KEYS) attrs[k] = Math.max(40, attrs[k] - pen)
      notes.push(`small sample -${pen}: ${s.lp.id} (${proGames} pro games)`)
    }

    const poolAgg: Record<string, PoolEntry> = {}
    for (const c of raw.champs[`${season}:${row.id}`] ?? []) {
      const id = champIdOf(c.name, raw.champId)
      if (!id) { notes.push(`unmapped champion "${c.name}" (${s.lp.id})`); continue }
      const prev = poolAgg[id]
      const games = (prev?.games ?? 0) + c.games, wins = (prev?.wins ?? 0) + Math.round((c.winRate / 100) * c.games)
      poolAgg[id] = { games, wins, kda: prev ? +((prev.kda * prev.games + c.kda * c.games) / games).toFixed(2) : c.kda }
    }
    const poolRating: Record<string, number> = {}
    for (const [id, e] of Object.entries(poolAgg)) poolRating[id] = mastery(e, stats.kda, overall)
    real.push({
      id: s.id, ign: s.lp.id, team: s.team, role: s.role, overall, attrs, pool: poolRating, poolStats: poolAgg, stats, sampleSize: sample,
      form: 50, confirmed: s.confirmed, rosterSource: s.source || s.evidence, placeholder: false, statsSeason: season, noRecord: false, clShare,
      lpPage: s.lp.page, golId: row.id, eccentricity: (ecc && findEcc(ecc, s.lp.page, s.role)?.eccentricity) || undefined,
    })
    if (season !== 'S16') notes.push(`${s.lp.id}: no 2026 record, using ${SEASON_YEAR[season]} season`)
    if (sample < SMALL_SAMPLE) notes.push(`small sample: ${s.lp.id} ${sample} games`)
  }

  addTraitBias(real)

  // players without any record (placeholders and rookies): role-median attributes (a little below, since unknown) and the role's most-played champions
  const out: Built[] = []
  for (const s of slots) {
    const hit = real.find((p) => p.id === s.id)
    if (hit) { out.push(hit); continue }
    const same = real.filter((p) => p.role === s.role)
    // unknown players are not identical: a deterministic per-team, per-attribute offset (+-4) around "role median minus 5"
    const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.round(median(same.map((p) => p.attrs[k])) - 5 + unknownOffset(`${s.team}|${s.role}|${s.id}|${k}`))])) as Attrs
    const overall = Math.round(ATTR_KEYS.reduce((a, k) => a + OVR_W[s.role][k] * attrs[k], 0))
    const count: Record<string, number> = {}
    for (const p of same) for (const [c, e] of Object.entries(p.poolStats)) count[c] = (count[c] ?? 0) + e.games
    const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 8)
    const placeholder = !s.lp
    if (!placeholder) notes.push(`${s.lp!.id}: no professional record found, using estimated attributes`)
    out.push({
      id: s.id, ign: s.lp?.id ?? '미정', team: s.team, role: s.role, overall, attrs,
      pool: Object.fromEntries(top.map(([c]) => [c, clamp(overall - 8, 40, 90)])), poolStats: {}, stats: null, sampleSize: 0,
      form: 50, confirmed: s.confirmed, rosterSource: s.source || s.evidence, placeholder, statsSeason: null, noRecord: !placeholder, clShare: 0,
      lpPage: s.lp?.page ?? null, golId: null,
    })
  }
  return { players: out, slots, notes }
}
