// Pro-draft knowledge used by the draft AI: priority, flex, lane counters, synergies and comp needs.
// Numbers come from real pro games (scripts/data/draft-stats.ts -> src/data/draftStats.json).
import { CHAMP_BY_ID } from '../data'
import stats from '../data/draftStats.json'
import responseJson from '../data/draftResponse.json'
import type { Pos } from '../types'

interface ChampStat { pres: number; ban: number; ban1: number; wr: number; slot: number; games: number; roles: Record<string, number> }
const S = stats as unknown as {
  games: number; champs: Record<string, ChampStat>
  lane: Record<string, Record<string, [number, number]>>; syn: Record<string, [number, number]>
}
export const DRAFT_GAMES = S.games

const cs = (id: string): ChampStat | undefined => S.champs[id]

/** How contested the champion is in pro play (pick + ban rate, 0..~0.6). */
export const presence = (id: string) => cs(id)?.pres ?? 0
export const banRate = (id: string) => cs(id)?.ban ?? 0
/** Average draft slot it gets picked at (0 = first pick .. 9 = last pick); 4.5 when unknown. */
export const pickSlot = (id: string) => cs(id)?.slot ?? 4.5

/** Share of pro games in which the champion is played in this role (falls back to its listed positions). */
export function roleProb(id: string, role: Pos): number {
  const r = cs(id)?.roles
  if (r && (cs(id)?.games ?? 0) >= 8) return r[role] ?? 0
  const pos = CHAMP_BY_ID[id]?.positions ?? []
  return pos.includes(role) ? 1 / pos.length : 0
}
/** Can the champion be played in this role: listed in its positions, or pros really play it there (>= 5% of its games). */
export const canPlayRole = (id: string, role: Pos): boolean =>
  !!CHAMP_BY_ID[id]?.positions.includes(role) || ((cs(id)?.games ?? 0) >= 8 && (cs(id)?.roles?.[role] ?? 0) >= 0.05)
/** 0 = locked into one role, up to ~0.7 for true flex picks. */
export function flex(id: string): number {
  const roles = (['TOP', 'JGL', 'MID', 'ADC', 'SUP'] as Pos[]).map((r) => roleProb(id, r))
  return 1 - roles.reduce((a, p) => a + p * p, 0)
}

const EDGE_SCALE = 0.55, EDGE_CAP = 0.12 // lane stats also contain raw champion strength: damp them
/** Win-rate edge of champion `a` against `b` in the same lane (positive = a is favoured). */
export function laneEdge(a: string, b: string, role: Pos): number {
  const m = S.lane[role]
  if (!m) return 0
  const d = m[`${a}|${b}`]?.[1] ?? (m[`${b}|${a}`] ? -m[`${b}|${a}`][1] : 0)
  return Math.max(-EDGE_CAP, Math.min(EDGE_CAP, d * EDGE_SCALE))
}
/** Win-rate edge of playing the two champions on the same team. */
export function synergy(a: string, b: string): number {
  const d = S.syn[[a, b].sort().join('|')]?.[1] ?? 0
  return Math.max(-EDGE_CAP, Math.min(EDGE_CAP, d * EDGE_SCALE))
}

/** Plausible opponents in a lane: the most-played champions of that role (cheap pool for counter lookups). */
const LANE_POOL: Record<string, string[]> = {}
export function lanePool(role: Pos): string[] {
  return (LANE_POOL[role] ??= Object.keys(S.champs).filter((c) => roleProb(c, role) >= 0.25 && (cs(c)?.games ?? 0) >= 10).sort((a, b) => presence(b) - presence(a)).slice(0, 30))
}

/** How well a set of picks covers what a pro comp needs: frontline, hard engage, balanced damage. Higher is better. */
export function compNeeds(picks: string[]): number {
  const cs_ = picks.map((id) => CHAMP_BY_ID[id]).filter(Boolean)
  if (!cs_.length) return 0
  const tanks = cs_.filter((c) => c.tags.includes('Tank')).length + 0.5 * cs_.filter((c) => c.tags.includes('Fighter')).length
  const engage = cs_.filter((c) => c.traits.engage >= 7).length
  const ap = cs_.reduce((a, c) => a + (c.dmg === 'AP' ? 1 : c.dmg === 'MIXED' ? 0.5 : 0), 0) / cs_.length
  const bal = 1 - Math.abs(ap - 0.4) / 0.6
  const late = picks.length >= 4 ? 1.6 : picks.length >= 3 ? 0.9 : 0.25 // the gaps matter more as the draft closes
  return 0.7 * Math.min(2, tanks) + 0.6 * Math.min(2, engage) + late * Math.max(0, bal)
}

// ---- team habits and draft plans (src/data/teamDraft.json: real LCK 2025-26 pick/ban habits per team) ----
import teamDraftJson from '../data/teamDraft.json'
import patternsJson from '../data/draftPatterns.json'
import { compScores, compNorm, type CompType } from '../engine/compAnalysis'
import { CHAMP_BY_ID as CB } from '../data'

const TD = teamDraftJson as unknown as Record<string, { games: number; pick: Record<string, number>; first: Record<string, number>; ban: Record<string, number> }>
/** Share of this team's recent games in which it picked the champion (0 when unknown). */
export const teamPick = (teamId: string, champ: string) => TD[teamId]?.pick[champ] ?? 0
/** Share of games in which the team opened its picks with the champion (its first pick / R1). */
export const teamFirst = (teamId: string, champ: string) => TD[teamId]?.first[champ] ?? 0
/** Share of games in which the team banned it in the first rotation. */
export const teamBan = (teamId: string, champ: string) => TD[teamId]?.ban[champ] ?? 0
/** How much more than the other teams this team picks the champion (its signature picks have a positive lift). */
const LIFT = new Map<string, number>()
export function teamLift(teamId: string, champ: string): number {
  const key = `${teamId}|${champ}`
  let v = LIFT.get(key)
  if (v === undefined) {
    const others = Object.keys(TD).filter((t) => t !== teamId)
    v = teamPick(teamId, champ) - others.reduce((a, t) => a + teamPick(t, champ), 0) / Math.max(1, others.length)
    LIFT.set(key, v)
  }
  return v
}

// ---- measured draft patterns (src/data/draftPatterns.json, scripts/data/draft-patterns.ts: real LCK 2025-26 drafts) ----
const ROLE_LIST: Pos[] = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
const PT = patternsJson as unknown as {
  seqNext: Record<'first' | 'second', Record<string, number[]>>
  slotRole: { overall: number[][]; byType: Record<string, { counts: number[][] }>; byTeam: Record<string, number[][]> }
  typeShare: Record<string, number>; teamType: Record<string, Record<string, number>>
  banRole: { bySlot: number[][]; rateWhenOpen: { free: number[]; filled: number[] } }
  champEarly: Record<string, number>
  slotChamp: { pick: { c: string; share: number }[][]; ban: { c: string; share: number }[][] }
  duoPairs: { r1r2: { pair: string; share: number }[]; b2b3: { pair: string; share: number }[] }
}
const K_TYPE = 40, K_TEAM = 30 // shrinkage: this many drafts of prior before a comp type's / a team's own habits count fully

/**
 * Probability of taking each of the still-open roles at a draft slot (0..9 = B1 R1 R2 B2 B3 R3 R4 B4 B5 R5), renormalised over `open`.
 * Measured from real drafts: overall by slot, tilted by the comp type the team is building and by the team's own habits.
 */
export function slotRoleProb(slot: number, type: CompType | undefined, team: string, open: Pos[]): Record<string, number> {
  const s = Math.max(0, Math.min(9, slot))
  const base = PT.slotRole.overall[s]
  const tc = type ? PT.slotRole.byType[type]?.counts[s] : undefined
  const tn = tc ? tc.reduce((a, b) => a + b, 0) : 0
  const pt = base.map((b, i) => (tc ? (tc[i] + K_TYPE * b) / (tn + K_TYPE) : b))
  const mc = PT.slotRole.byTeam[team]?.[s]
  const mn = mc ? mc.reduce((a, b) => a + b, 0) : 0
  const pm = pt.map((b, i) => (mc ? (mc[i] + K_TEAM * b) / (mn + K_TEAM) : b))
  const tot = open.reduce((a, r) => a + pm[ROLE_LIST.indexOf(r)], 0) || 1
  return Object.fromEntries(open.map((r) => [r, pm[ROLE_LIST.indexOf(r)] / tot]))
}

/**
 * Which role a team takes next, given the roles it already has (measured: the conditional distribution over real drafts for the first-/second-pick team, which is why
 * support is left to the end and top is the late counter), tilted by what this comp type and this team do at this slot compared with everyone.
 */
export function nextRoleProb(first: boolean, taken: Pos[], slot: number, type: CompType | undefined, team: string, open: Pos[]): Record<string, number> {
  const row = PT.seqNext[first ? 'first' : 'second'][[...taken].sort().join('+')]
  const tilt = slotRoleProb(slot, type, team, open), flat = slotRoleProb(slot, undefined, '', open)
  const w = open.map((r) => ((row?.[ROLE_LIST.indexOf(r)] ?? 0) + 0.5) * (tilt[r] / Math.max(1e-6, flat[r])))
  const tot = w.reduce((a, b) => a + b, 0) || 1
  return Object.fromEntries(open.map((r, i) => [r, w[i] / tot]))
}

/** Share of real first-rotation bans (by ban slot 0..5) that hit the role of a champion; flex champions use their role mix. */
export function banRoleP(slot: number, id: string): number {
  const row = PT.banRole.bySlot[Math.max(0, Math.min(9, slot))]
  const shares = ROLE_LIST.map((r) => roleProb(id, r))
  const tot = shares.reduce((a, b) => a + b, 0) || 1
  return shares.reduce((a, v, i) => a + (v / tot) * row[i], 0)
}
/** Second rotation: how likely a ban is spent on this champion's role given the enemy has not picked it, and whether our team already has it. */
export function denyP(id: string, enemyPicked: Pos[], minePicked: Pos[]): number {
  const shares = ROLE_LIST.map((r) => roleProb(id, r))
  const tot = shares.reduce((a, b) => a + b, 0) || 1
  return shares.reduce((a, v, i) => {
    const r = ROLE_LIST[i]
    if (enemyPicked.includes(r)) return a
    return a + (v / tot) * (minePicked.includes(r) ? PT.banRole.rateWhenOpen.filled[i] : PT.banRole.rateWhenOpen.free[i])
  }, 0)
}
/** Share of this champion's pro picks that happened in the first three pick slots (B1 R1 R2): how much teams treat it as a priority pick. */
export const earlyShare = (id: string) => PT.champEarly[id] ?? 0.3

/** z-score of how strongly a (partial) comp fits each real comp type: the comp's score minus the real average, in real standard deviations. */
const Z1 = new Map<string, Record<CompType, number>>()
export function compZ(champIds: string[]): Record<CompType, number> {
  const key = champIds.length === 1 ? champIds[0] : ''
  const hit = key ? Z1.get(key) : undefined
  if (hit) return hit
  const out = compZRaw(champIds)
  if (key) Z1.set(key, out)
  return out
}
function compZRaw(champIds: string[]): Record<CompType, number> {
  const keys = ['engage', 'peel', 'poke', 'pick', 'splitPush', 'scaling', 'early', 'burst', 'sustain', 'objective'] as const
  const traits = Object.fromEntries(keys.map((k) => [k, 0])) as unknown as Parameters<typeof compScores>[0]
  const n = Math.max(1, champIds.length)
  for (const id of champIds) { const c = CB[id]; if (c) for (const k of keys) (traits as unknown as Record<string, number>)[k] += c.traits[k] / n }
  const sc = compScores(traits)
  return Object.fromEntries((Object.keys(sc) as CompType[]).map((t) => [t, (sc[t] - compNorm[t].mean) / compNorm[t].sd])) as Record<CompType, number>
}

/** What the team wants to build this game: one comp type, drawn once per game from the team's real type mix, tilted by what its players' best champions suit. Stable within a draft. */
const PLAN = new Map<string, CompType>()
export function draftPlan(teamId: string, oppId: string, patchId: string, locked: string[], roster: { pool: Record<string, number> }[]): CompType {
  const ck = `${teamId}|${oppId}|${patchId}|${locked.join(',')}`
  const cached = PLAN.get(ck)
  if (cached) return cached
  const out = draftPlanRaw(teamId, oppId, patchId, locked, roster)
  PLAN.set(ck, out)
  return out
}
function draftPlanRaw(teamId: string, oppId: string, patchId: string, locked: string[], roster: { pool: Record<string, number> }[]): CompType {
  const types = Object.keys(PT.typeShare) as CompType[]
  const fit = (t: CompType) => roster.reduce((a, p) => {
    const top = Object.entries(p.pool).sort((x, y) => y[1] - x[1]).slice(0, 4)
    return a + top.reduce((s, [id, m]) => s + compZ([id])[t] * (m / 100), 0) / Math.max(1, top.length)
  }, 0) / Math.max(1, roster.length)
  const w = types.map((t) => (PT.teamType[teamId]?.[t] ?? PT.typeShare[t]) * Math.exp(fit(t) * 0.5))
  let r = hashStr(`${teamId}|${oppId}|${patchId}|${locked.length}|${locked.join(',')}`) * w.reduce((a, b) => a + b, 0)
  for (let i = 0; i < types.length; i++) { r -= w[i]; if (r <= 0) return types[i] }
  return types[0]
}
const hashStr = (s: string) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296 }

// ---- champion priors per slot and duo pairs (measured: the 14 most common champions of every pick/ban slot, pairs taken together at least 8 times) ----
const slotMap = (rows: { c: string; share: number }[][]) => rows.map((r) => new Map(r.map((x) => [x.c, x.share])))
const PICK_SLOT = slotMap(PT.slotChamp.pick), BAN_SLOT = slotMap(PT.slotChamp.ban)
/** Share of real drafts in which this champion was the pick (0-9, B1 R1 R2 B2 B3 R3 R4 B4 B5 R5) / ban (0-9, B1 R1 B2 R2 B3 R3 R4 B4 R5 B5) of that slot; 0 outside the top 14. */
export const pickSlotShare = (slot: number, champ: string) => PICK_SLOT[slot]?.get(champ) ?? 0
export const banSlotShare = (slot: number, champ: string) => BAN_SLOT[slot]?.get(champ) ?? 0
const DUO = new Map<string, number>()
for (const x of [...PT.duoPairs.r1r2, ...PT.duoPairs.b2b3]) DUO.set(x.pair, (DUO.get(x.pair) ?? 0) + x.share)
/** How often two champions are taken together by one team in the opening duo slots (share of drafts; 0 when they were seen fewer than 8 times). */
export const duoShare = (a: string, b: string) => DUO.get([a, b].sort().join('+')) ?? 0

/** Share of real drafts whose ban in this slot was one of the 14 most common champions of the slot, and those champions with their shares. */
export function banSlotPrior(slot: number): { coverage: number; list: { c: string; share: number }[] } {
  const list = PT.slotChamp.ban[slot] ?? []
  return { coverage: list.reduce((a, x) => a + x.share, 0), list }
}

/** The 14 most common champions of a pick slot with their shares, and the share of all picks of that slot they cover. */
export function pickSlotPrior(slot: number): { coverage: number; list: { c: string; share: number }[] } {
  const list = PT.slotChamp.pick[slot] ?? []
  return { coverage: list.reduce((a, x) => a + x.share, 0), list }
}

// ---- how teams answer each other (src/data/draftResponse.json, scripts/data/draft-response.ts: 17k major-league and international games 2022-26) ----
const RS = responseJson as unknown as {
  banResponse: Record<string, [string, number][]>; protectBan: Record<string, [string, number][]>
  targetBan: { edges: number[] } & Record<string, number[]>
  blindCounter: Record<string, { blind: number; wb: number; wl: number }>
  series: Record<'win' | 'loss', { banRepeat: number; pickRepeat: number }>
  check: { respBan: number; protectBan: number; targetBan: number }
}
/** Real hit rates the AI is compared with (scripts/draft-report.ts). */
export const RESPONSE_CHECK = RS.check
/** Share of its previous game's bans a team repeats in the next game of a series, after a win / a loss. */
export const SERIES_BAN_REPEAT = { win: RS.series.win.banRepeat, loss: RS.series.loss.banRepeat }

const liftOf = (table: Record<string, [string, number][]>, shown: string[], c: string) => {
  let best = 1
  for (const x of shown) for (const [y, l] of table[x] ?? []) if (y === c && l > best) best = l
  return best
}
/** How much more often than usual real teams ban `c` in the second rotation after the enemy showed these picks (1 = no measured link, up to ~4). */
export const banResponseLift = (enemyPicks: string[], c: string) => liftOf(RS.banResponse, enemyPicks, c)
/** The same for the team's own picks: it bans what counters what it holds (1 = no measured link). */
export const protectLift = (ownPicks: string[], c: string) => liftOf(RS.protectBan, ownPicks, c)
/** Chance that a champion is banned when it is this share of an enemy player's games (measured per role; 0 below a 5% share). */
export function targetBanRate(role: Pos | undefined, share: number): number {
  const row = (role && RS.targetBan[role]) || RS.targetBan.all
  let b = -1
  RS.targetBan.edges.forEach((e, i) => { if (share >= e) b = i })
  return b < 0 ? 0 : row[b]
}
/**
 * Share of a player's games a champion would make up, from where it ranks in his pool: pros live on a few champions (the top three are 10%+ each).
 * Mastery values alone say little about this (a pool of 30 champions at 65+ would all look like favourites).
 */
export const RANK_SHARE = [0.24, 0.16, 0.12, 0.09, 0.07, 0.05, 0.04, 0.03]
export function poolShare(pool: Record<string, number>, champ: string): number {
  const m = pool[champ]
  if (!(m > 0)) return 0
  let rank = 0
  for (const v of Object.values(pool)) if (v > m) rank++
  return RANK_SHARE[rank] ?? 0.01
}
/** Positive when real teams take this champion blind (early slots) rather than as a late answer; used with the pick slot. */
export function blindFit(c: string, slot: number): number {
  const b = RS.blindCounter[c]
  if (!b) return 0
  return slot <= 3 ? b.blind - 0.5 + (b.wb - 0.5) : slot >= 8 ? 0.5 - b.blind + (b.wl - 0.5) : 0
}
