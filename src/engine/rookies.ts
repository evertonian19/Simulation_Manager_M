// Deterministic generators shared by the data script (academy squads) and the game (new prospects each season).
import { Rng } from './rng'
import type { CoachAttrs, Player, PlayerAttrs, Pos } from '../types'

export const hashStr = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const ATTR_KEYS: (keyof PlayerAttrs)[] = ['laning', 'teamfight', 'macro', 'mechanics', 'mental', 'consistency', 'aggression']

const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍']
const GIVEN = ['민준', '서준', '도윤', '시우', '하준', '지후', '준우', '현우', '지호', '건우', '승민', '태윤', '은우', '재원', '유찬', '성훈', '동현', '시현', '우진', '지안']
const IGN_A = ['Rain', 'Nox', 'Vex', 'Kuro', 'Zed', 'Mir', 'Sol', 'Ash', 'Neo', 'Tae', 'Jin', 'Hyo', 'Rio', 'Dawn', 'Bolt', 'Fox', 'Ray', 'Sky', 'Lux', 'Kai']
const IGN_B = ['', 'x', 'ie', 'o', 'a', 'ing', 'ey', 'er', 'on', 'i']

/** Role median of the first team, used as the yardstick for prospects. */
function median(a: number[]) { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 60 }

export function potentialFor(overall: number, age: number, rng: Rng) {
  const room = age <= 17 ? rng.range(12, 24) : age <= 19 ? rng.range(8, 17) : age <= 21 ? rng.range(4, 11) : age <= 24 ? rng.range(1, 6) : rng.range(0, 2)
  return clamp(Math.round(overall + room), overall, 97)
}

/** Skewed low: most players are conventional, a few are real wildcards. */
export function eccentricityOf(p: Pick<Player, 'ign' | 'eccentricity'> & { attrs: PlayerAttrs }): number {
  if (p.eccentricity != null) return p.eccentricity
  const h = (hashStr(p.ign) % 1000) / 1000
  return clamp(Math.round(6 + 62 * h * h * h + (p.attrs.aggression - 60) / 5), 1, 95)
}

export interface RookieInput { seed: number; team: string; role: Pos; mains: Player[]; year: number; index: number; ign?: string }

/** A virtual prospect around a role-appropriate level below the first team. */
export function makeRookie(inp: RookieInput): Player {
  const rng = new Rng(inp.seed)
  const same = inp.mains.filter((p) => p.role === inp.role && !p.placeholder)
  const medOvr = median(same.map((p) => p.overall))
  const age = rng.int(17, 20)
  const overall = clamp(Math.round(medOvr - 21 + rng.gauss() * 5 + (age - 18) * 1.5), 38, 78)
  const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, clamp(Math.round(median(same.map((p) => p.attrs[k])) + (overall - medOvr) + rng.gauss() * 6), 30, 92)])) as unknown as PlayerAttrs
  attrs.consistency = clamp(attrs.consistency - 6, 25, 90) // youngsters are streaky
  const count: Record<string, number> = {}
  for (const p of same) for (const c of Object.keys(p.pool)) count[c] = (count[c] ?? 0) + p.pool[c]
  const pool = Object.fromEntries(Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([c]) => [c, clamp(overall - 6 + rng.int(-4, 4), 40, 85)]))
  const ign = inp.ign ?? `${rng.pick(IGN_A)}${rng.pick(IGN_B)}`
  return {
    id: `${inp.team}-ACA-${inp.role}-${inp.index}`, ign, team: inp.team, role: inp.role, overall, attrs, pool, poolStats: {}, stats: null, sampleSize: 0, form: 50,
    confirmed: true, rosterSource: '', placeholder: false, noRecord: true, statsSeason: null, clShare: 1,
    squad: 'academy', age, potential: potentialFor(overall, age, rng), virtual: true,
    eccentricity: undefined,
  }
}
export const rookieRealName = (seed: number) => { const r = new Rng(seed ^ 0x9e3779b1); return r.pick(SURNAMES) + r.pick(GIVEN) }

/** Estimated coaching ratings: team results (avg first-team overall) + tenure + a stable personal spread. Not official. */
export function estimateCoachAttrs(key: string, teamStrength: number, yearsInRole: number): CoachAttrs {
  const rng = new Rng(hashStr(key))
  const base = 52 + (teamStrength - 70) * 0.9 + Math.min(yearsInRole, 6) * 1.6
  const v = (bias = 0) => clamp(Math.round(base + bias + rng.gauss() * 7), 35, 92)
  return { leadership: v(), motivation: v(), tactics: v(), development: v(), discipline: v() }
}
export const COACH_ATTR_LABEL: Record<keyof CoachAttrs, string> = { leadership: '리더십', motivation: '동기부여', tactics: '전술', development: '육성', discipline: '규율' }
