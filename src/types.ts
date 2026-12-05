export type Pos = 'TOP' | 'JGL' | 'MID' | 'ADC' | 'SUP'
export const ROLES: Pos[] = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
export type Tier = 'S' | 'A' | 'B' | 'C' | 'D'
export type Side = 'blue' | 'red'

export interface Traits {
  engage: number; peel: number; poke: number; pick: number; splitPush: number
  scaling: number; early: number; burst: number; sustain: number; objective: number
}

export interface Champion {
  id: string; name: string; title: string; tags: string[]
  positions: Pos[]; dmg: 'AP' | 'AD' | 'MIXED'; traits: Traits
  icon: string; splash: string
}

export interface PlayerAttrs {
  laning: number; teamfight: number; macro: number; mechanics: number
  mental: number; consistency: number; aggression: number
}

/** Real 2026 season record (gol.gg season totals); null for slots without a professional record. */
export interface PlayerStats {
  games: number; winRate: number; kda: number; kills: number; deaths: number; assists: number
  csm: number; gpm: number; kp: number; dmgPct: number; goldPct: number; dpm: number; vspm: number
  gd15: number; csd15: number; xpd15: number; fb: number; fbVictim: number; solo: number
}
export interface PoolStat { games: number; wins: number; kda: number }

export interface Player {
  id: string; ign: string; team: string; role: Pos; overall: number
  /** 1-99 ratings derived from the real record (see scripts/data/derive.ts). */
  attrs: PlayerAttrs
  /** Mastery 40-98 per champion played; the simulator and AI read this. */
  pool: Record<string, number>
  /** Real games/wins/KDA per champion. */
  poolStats: Record<string, PoolStat>
  stats: PlayerStats | null
  sampleSize: number
  form: number
  /** True when the roster move is officially announced (or the contract simply continues). */
  confirmed: boolean
  rosterSource: string
  /** Empty roster slot ("미정"): no player has been announced for it. */
  placeholder: boolean
  /** Player without any professional record: ratings are role-median estimates. */
  noRecord: boolean
  /** gol.gg season the record comes from (S16 = 2026). */
  statsSeason: string | null
  /** Share (0-1) of the record's games played in Challengers; ratings are discounted by it. */
  clShare: number
  /** Squad the player belongs to; absent = first team. */
  squad?: 'main' | 'academy'
  /** Ceiling (1-99) the player can grow to. Absent for first-team veterans (treated as current + small room). */
  potential?: number
  age?: number
  /** 1-99 "기행": chance of an unusual but sensible item/spell choice. Derived from the ign when absent. */
  eccentricity?: number
  /** Data-derived shift (points, about +-12) of the four hidden personality traits, from the player's real per-game stats; see psyche.personalityOf. */
  traitBias?: { temper: number; resilience: number; ambition: number; ego: number }
  /** Generated prospect, not a real person. */
  virtual?: boolean
  realName?: string | null
  /** Home league of an international player (absent = LCK). */
  region?: 'LCK' | 'LPL' | 'LEC' | 'LCP' | 'LTA'
}

export interface CoachAttrs { leadership: number; motivation: number; tactics: number; development: number; discipline: number }
export interface Coach {
  id: string; ign: string; team: string
  realName?: string | null; birthYear?: number | null; nationality?: string | null
  title: string; since: string | null; placeholder: boolean
  /** Estimated from the staff's tenure history and the team's results; not an official figure. */
  attrs: CoachAttrs
}

export interface Team { id: string; name: string; short: string; color: string; roster: string[]; /** Absent = LCK. */ region?: 'LCK' | 'LPL' | 'LEC' | 'LCP' | 'LTA' }

export interface Patch {
  id: string; note: string; tiers: Record<string, Tier>
  changes?: { champId: string; from: Tier; to: Tier }[]
  metaBias: Partial<Record<keyof Traits, number>>
}

/** Real-world facts, filled only when verified from a source (null = unknown). */
export interface PlayerProfileData { realName?: string | null; birthYear?: number | null; nationality?: string | null }
