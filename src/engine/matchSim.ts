import { CHAMP_BY_ID, PLAYERS, PLAYER_BY_ID, TEAM_BY_ID } from '../data'
import type { Patch, PlayerAttrs, Pos, Side } from '../types'
import { ROLES } from '../types'
import { laneEdge, synergy } from '../ai/draftBrain'
import { STYLE_EDGE, analyzeComp, typeMatchup, type CompProfile } from './compAnalysis'
import { BASE, CAMPS, CAMP_FIRST, CAMP_RESPAWN, LANES, OBJ_POS, lanePos, towerPos, type Lane, type XY } from './mapGeo'
import { createMovement } from './movement'
import { altBuildFor, buildFor, isCore, itemName, purchases, starterFor } from './items'
import { eccentricityOf } from './rookies'
import { DEFAULT_SPELLS, pickAltSpells, spellText, type SpellPair } from './spells'
import { metaFit, tierPower } from './meta'
import { Rng } from './rng'
import { PLATE, RARE, TP, propensity, behaviourOf, type RareKind } from './rareCases'
import { CONCEPT_FX, STYLE_FX, conceptOf, planFactor, type Concept, type Style, type TeamPlan } from './tactics'

// ---------- public types ----------
export interface SlotSetup { playerId: string; champId: string }
export interface MatchSetup {
  blue: { teamId: string; slots: SlotSetup[] }   // slots in role order TOP, JGL, MID, ADC, SUP
  red: { teamId: string; slots: SlotSetup[] }
  patch: Patch
  seed: number
  /** Match readiness 0-100 per player id (condition + morale, see condition.ts). Missing = 60 (neutral). */
  condition?: Record<string, number>
  /** Locker-room instruction for the next game: lane = play for the lane matchup, objective = rotate for objectives. */
  focus?: Record<string, 'lane' | 'objective'>
  /** Play style per player id (see tactics.ts); overrides `focus`. Missing = 기본. */
  tactics?: Record<string, Style>
  /** Optional manual team concept per side; the default is what the five styles add up to. */
  concept?: Partial<Record<Side, Concept>>
  /** Attribute gains from training (see development.ts), added to each player's base attributes. */
  growth?: Record<string, Partial<PlayerAttrs>>
  /** Coach tactics bonus per side (about -2%..+2% on macro play). */
  coachEdge?: { blue: number; red: number }
  /** Confidence going into the game, -1 (shaken) .. +1 (flying), e.g. from series momentum. Small effect: at most +-2% skill. */
  confidence?: Record<string, number>
}

export type EventType = 'kill' | 'fight' | 'dragon' | 'grubs' | 'herald' | 'baron' | 'elder' | 'tower' | 'inhib' | 'nexus' | 'steal' | 'item' | 'quirk' | 'tp'
export interface GameEvent {
  t: number; type: EventType; side: Side; x: number; y: number; text: string
  killer?: number; victim?: number; assists?: number[]; lane?: Lane; big?: boolean
  /** A rare situation (see rareCases.ts): shown as a highlight after the game. */
  rare?: RareKind
  /** Teleport: where the channel starts and how long channel plus dash last (x/y is the destination, t the start of the channel). */
  from?: XY; dur?: number
}
export interface Frame {
  t: number
  pos: XY[]; alive: boolean[]
  /** Where each player was at t-8, t-6, t-4, t-2 and t (the minimap walks through these between two frames). */
  track?: XY[][]
  gold: number[]; level: number[]; kills: number[]; deaths: number[]; assists: number[]; cs: number[]; dmg: number[]
  teamGold: [number, number]; teamKills: [number, number]
  towers: [number, number]        // towers destroyed BY each side [blue, red]
  dragons: [number, number]; barons: [number, number]; grubs: [number, number]; heralds: [number, number]; plates?: [number, number]
  towerDown: { blue: number[]; red: number[] }  // per lane TOP/MID/BOT: towers lost by that side
  items: number[][]               // per player: item ids held (finished items + a component while saving up)
  campUp: number[]                // per CAMPS entry: game time (s) the camp is available again (<= t means up)
  waves: [number, number, number][] // per lane (TOP, MID, BOT): where the two minion waves meet (0 blue base .. 1 red base), blue and red minions alive
  respawnAt: number[]             // per player: game time (s) he is alive again
  deadFrom: number[]              // per player: game time (s) of his latest death; he is dead while deadFrom <= t < respawnAt (a kill can lie a few seconds after the frame it was decided in)
}
export interface PartResult {
  idx: number; side: Side; role: Pos; playerId: string; ign: string; champId: string
  items?: number[]
  spells?: [string, string]
  /** Set when the player picked an unusual item path / summoner spells this game (기행). */
  quirk?: string
  /** Confidence going into the game (-1..1) and the play style the player was given. */
  confidence?: number; style?: Style
  kills: number; deaths: number; assists: number; cs: number; gold: number; level: number
  dmgDealt: number; dmgTaken: number; vision: number; killParticipation: number; dmgShare: number; goldShare: number
  score: number
}
export interface MatchResult {
  winner: Side; duration: number; seed: number; patchId: string
  blueTeamId: string; redTeamId: string
  frames: Frame[]; events: GameEvent[]; parts: PartResult[]; mvp: number
  dragonTypes: string[]           // drakes slain, in order
  dragonBy: Record<Side, string[]> // the drakes each side took, in order
  wards: { idx: number; side: Side; at: XY; t0: number; t1: number; control: boolean }[] // every ward placed: where, when and until when it gives vision
  recalls: { idx: number; start: number; end: number; at: XY }[] // every recall: the 8 s channel starts at `start` where he stands (`at`) and ends at the fountain
  dragonOrder: string[]           // full spawn order of drake types (the minimap shows the upcoming one)
  comp: { blue: CompProfile; red: CompProfile }
  /** Team concept and how coherent the five styles are, plus each player's style (for the post-game tactical read). */
  plans: Record<Side, TeamPlan>
  styles: Record<string, Style>
}

// ---------- internals ----------
interface P {
  idx: number; side: Side; role: Pos; playerId: string; ign: string; champId: string; champName: string
  fightSkill: number; laneSkill: number; macroSkill: number; champFit: number; form: number
  laneEdge: number // draft lane-matchup edge vs the opposing laner (win-rate fraction)
  consistency: number; aggression: number; mental: number; macro: number
  early: number; mid: number; late: number
  dmgW: number; splitPush: number
  gold: number; xp: number; kills: number; deaths: number; assists: number; cs: number
  dmgDealt: number; dmgTaken: number; vision: number
  respawnAt: number; deathAt: number; streak: number; pos: XY; home: Lane | 'JGL'
  /** In-game confidence (-1.5..1.5): starts from mental/series momentum, rises with kills and objectives, falls with deaths; +-2% strength. */
  conf: number; confBase: number
  csm: number                  // this player's creep score per minute over a whole game (role norm blended with his real record)
  build: number[]; items: number[]; starter: number[]; bought: number; core: number; nextBack: number
  spells: SpellPair; quirk: string | null
  /** Rare-situation inputs: mechanics, personality (0-100), eccentricity, real-stat propensities, spell flags, tilt state. */
  mech: number; temper: number; resilience: number; ambition: number; ecc: number; prop: { solo: number; fb: number; fbVictim: number }
  visionF: number
  tp: boolean; tpReadyAt: number; ignite: boolean; exhaust: boolean; ghost: boolean; cleanse: boolean
  tiltUntil: number; deathTimes: number[]; cvMul: number
}

const DRAGON_TYPES = ['화염', '대지', '바다', '바람', '마법공학', '화학공학']
/** Objective timings of the current season (LoL wiki, V26.01): grubs 8:00-14:45, herald 15:00-19:45, baron 20:00 and every 6:00 after a kill. Atakhan no longer exists. */
/** Share of the old baron attempt chance kept now that baron spawns at 20:00 and respawns after 6:00 (real: about 1.2 barons a game, first one around 24 min). */
const BARON_GATE = 0.5
const OBJ_TIME = { grubs: 480, grubsEnd: 885, herald: 900, baron: 1200, baronRespawn: 360 }
/**
 * Elemental drake buffs as team strength: per stack and as the soul (the third drake's element, claimed with four drakes). Sizes follow the wiki effects:
 * infernal damage, mountain resistances, hextech haste, chemtech tenacity / healing (soul: damage and reduction below half health, so it counts when behind),
 * ocean sustain (soul: regeneration, so it counts in long games), cloud speed.
 */
const DRAGON_FX: Record<string, { stack: number; soul: number }> = {
  '화염': { stack: 0.016, soul: 0.035 }, '대지': { stack: 0.013, soul: 0.03 }, '바다': { stack: 0.008, soul: 0.028 },
  '바람': { stack: 0.008, soul: 0.022 }, '마법공학': { stack: 0.014, soul: 0.03 }, '화학공학': { stack: 0.009, soul: 0.03 },
}
const ROLE_DMG: Record<Pos, number> = { TOP: 0.95, JGL: 0.82, MID: 0.98, ADC: 1.08, SUP: 0.5 } // who takes the share of a fight's damage (real LCK shares: TOP 22.6 / JGL 16.9 / MID 24.4 / ADC 27.8 / SUP 8.9 %)
// Damage to champions is calibrated against real LCK 2024-26 player games (DamageToChampions, ~32 min): team total ~85k, DPM TOP 584 / JGL 431 / MID 677 / ADC 731 / SUP 216.
// A part of it is dealt outside the big fights (lane trades, pokes, skirmishes, sieges); the fights themselves are scaled by FIGHT_DMG_K.
const FIGHT_DMG_K = 0.19
const POKE_DPM: Record<Pos, number> = { TOP: 230, JGL: 160, MID: 270, ADC: 290, SUP: 90 } // per minute alive, once lanes start
// LCK-level creep score per minute by role (jungle CS includes camps) and the extra gold that is not minions/kills (plates, camps, support item)
const ROLE_CSM: Record<Pos, number> = { TOP: 8.3, JGL: 5.9, MID: 8.8, ADC: 9.5, SUP: 1.2 }
const ROLE_AMBIENT: Record<Pos, number> = { TOP: 0, JGL: 4, MID: 6.5, ADC: 8.5, SUP: 1.5 } // gold per 10 s tick
/** Which attributes decide a fight for each role: a support's fights are calls and positioning, a jungler's are timing and macro, carries live on mechanics. Averages out to the old shared mix. */
const FIGHT_MIX: Record<Pos, { teamfight: number; mechanics: number; mental: number; macro: number }> = {
  TOP: { teamfight: 0.4, mechanics: 0.3, mental: 0.25, macro: 0.05 }, JGL: { teamfight: 0.4, mechanics: 0.2, mental: 0.15, macro: 0.25 }, MID: { teamfight: 0.4, mechanics: 0.35, mental: 0.25, macro: 0 },
  ADC: { teamfight: 0.4, mechanics: 0.35, mental: 0.25, macro: 0 }, SUP: { teamfight: 0.5, mechanics: 0.15, mental: 0.2, macro: 0.15 },
}
/** League average of a real stat by role (players with at least 20 games): a player's own value against it scales his vision score and damage share. */
const roleMean = (k: 'vspm' | 'dmgPct') => {
  const out = {} as Record<Pos, number>
  for (const r of ROLES) { const v = PLAYERS.filter((p) => p.role === r && !p.placeholder && p.stats && p.stats.games >= 20 && p.stats[k] > 0).map((p) => p.stats![k]); out[r] = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length) || 1 }
  return out
}
const VSPM_MEAN = roleMean('vspm'), DMGPCT_MEAN = roleMean('dmgPct')
const ROLE_VISION: Record<Pos, number> = { TOP: 0.18, JGL: 0.38, MID: 0.2, ADC: 0.15, SUP: 0.62 }
// cumulative xp to reach level 2..18
const LEVEL_XP = [280, 660, 1140, 1720, 2400, 3180, 4060, 5040, 6120, 7300, 8580, 9960, 11440, 13020, 14700, 16480, 18360]
const HOME: Record<Pos, P['home']> = { TOP: 'TOP', JGL: 'JGL', MID: 'MID', ADC: 'BOT', SUP: 'BOT' }
const other = (s: Side): Side => (s === 'blue' ? 'red' : 'blue')
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
export { fmt as formatTime }

/**
* Pace and decisiveness of the match model, calibrated against 1056 real LCK 2025-26 games (npm run calibrate-sim): length, kills, towers, how big the winner's
* gold lead is and how the lead relates to game length. Nothing here is a game-length timer; length comes out of the state (lead, structures, buffs, death timers).
*/
const TEMPO = {
  blueSide: 0.05, // blue-side fight strength edge, tuned so equal teams win 55% on blue (real LCK: 53.6% of 1056 games in 2025-26, 56.5% of the 501 in 2026)
  lateAt: 29, // minute at which a base attempt is neither early nor late
  goldK: 1.5, // gold lead -> fight strength (a player at +20% gold fights 30% stronger): leads carry, games snowball
  slope: 1.7, // fight win logit slope on the strength ratio
  ls: 3.4, // how one-sided a won fight is (kills for the winner, few losses)
  lk: 0.47, // overall kills per fight
  dayK: 0.05, // per-game day form of a team (sd of ln strength)
  evRate: 0.3, // scale of the random mid-game event rate (fights also come from sieges, objectives and conversions)
  prBase: 1.0, // free-tower chance of the attacker at an even gold ratio
  prEdge: 2.2, // ... per ln(gold ratio)
  prRate: 3, // wave-pressure attempts
  prGain: 3.8, // who pressures: logit gain on the gold ratio
  cvBase: 0.8, // chance that a won fight takes a tower
  cvGold: 0.6, // ... per ln(gold ratio)
  cd: 20, // seconds between two structures taken by one side (sieging takes time; halved under a baron or elder buff)
  spread: 0.5, // preference for outer towers across the map before committing to a base
  deep: 0.3, // preference for the lane that is already deepest once the outer towers are gone
  ihBase: 0.62, // inhibitor break chance at an even game around 27 min
  ihGold: 2.5, // ... per ln(gold ratio)
  ihT: 2.4, // ... how much later games raise it
  ihMin: 0.01, // floor of the early-game multiplier
  nxBias: -2.1, // logit offset of the nexus assault
  nxGold: 2.4, // ... per ln(gold ratio)
  nxT: 4.4, // ... how much late games raise it
  rsK: 0.05, // ... per second of death timer above 40 s
  tgold: 1.5, // gold of a destroyed tower relative to the base amount
  sgBase: 0.06, // siege attempts per 10 s with no push under way
  sgGold: 3.0, // who sieges: logit gain on the gold ratio
  sgLead: 0.1, // extra siege rate per ln(gold ratio)
  tempoK: 0.03, // siege/pressure tempo per point of early-minus-late comp phase
}
const level = (p: P) => 1 + LEVEL_XP.filter((x) => p.xp >= x).length
const respawnSec = (p: P, t: number) => clamp(5 + level(p) * 1.5 + (t / 60) * 0.6, 8, 60)

export function simulateMatch(setup: MatchSetup): MatchResult {
  const rng = new Rng(setup.seed)
  const patch = setup.patch

  // --- build participants ---
  const parts: P[] = []
  const dayEvents: { idx: number; kind: RareKind }[] = []
  const styles: Record<string, Style> = {}
  for (const side of ['blue', 'red'] as Side[]) {
    setup[side].slots.forEach((slot, i) => {
      const pl = PLAYER_BY_ID[slot.playerId]
      const ch = CHAMP_BY_ID[slot.champId]
      const g = setup.growth?.[pl.id]
      const a = g ? (Object.fromEntries((Object.keys(pl.attrs) as (keyof PlayerAttrs)[]).map((k) => [k, clamp(pl.attrs[k] + (g[k] ?? 0), 1, 99)])) as unknown as PlayerAttrs) : pl.attrs
      const mastery = pl.pool[slot.champId] ?? Math.max(25, pl.overall - 48)
      const posFit = ch.positions[0] === ROLES[i] ? 1 : ch.positions.includes(ROLES[i]) ? 0.96 : 0.9
      // real record on this champion: a proven pick gets up to +-4% (full weight from 10 games)
      const ps = pl.poolStats?.[slot.champId]
      const record = ps && ps.games >= 3 ? ((ps.wins / ps.games - 0.5) * 0.08 + clamp((ps.kda - 3) * 0.004, -0.015, 0.02)) * Math.min(1, ps.games / 10) : 0
      // a signature pick (mastery 85+, 20+ real games on it) plays a little above its mastery number
      const signature = ps && ps.games >= 20 && mastery >= 85 ? 0.015 : 0
      let champFit = (1 + signature) * (0.84 + 0.16 * (mastery / 100)) * posFit * tierPower(patch, ch.id) * (1 + metaFit(patch, ch) * 0.05) * (1 + record)
      const sk = (v: number) => Math.exp((v - 78) / 150)
      // condition (0-100, 60 neutral): tired / low-morale players are weaker and less consistent
      const cond = setup.condition?.[pl.id] ?? 60
      const sigma = (0.02 + ((100 - a.consistency) / 100) * 0.22) * (1 + clamp((60 - cond) / 120, -0.2, 0.5))
      const form = clamp(1 + rng.gauss() * sigma + (pl.form - 50) / 1000 + (cond - 60) / 600 + 0.03 * ((a.consistency - 60) / 40), 0.78 + 0.05 * ((a.consistency - 60) / 40), 1.22)
      const baseCsm = ROLE_CSM[ROLES[i]], st = pl.stats
      const csm = st && st.games >= 8 && st.csm > 0 ? clamp(0.7 * st.csm + 0.3 * baseCsm, baseCsm * 0.75, baseCsm * 1.25) : baseCsm
      let build = buildFor(ch, ROLES[i])
      // 기행: eccentric players sometimes pick an unusual (but class-appropriate) item path or summoner spells.
      // Own RNG stream so the main simulation sequence is unaffected.
      let spells: SpellPair = DEFAULT_SPELLS[ROLES[i]], quirk: string | null = null
      const qr = new Rng(setup.seed * 7919 + (side === 'blue' ? 0 : 5) + i * 131)
      const ecc = eccentricityOf({ ign: pl.ign, eccentricity: pl.eccentricity, attrs: a })
      if (qr.chance(0.01 + (ecc / 99) * 0.08)) {
        if (ROLES[i] !== 'JGL' && qr.chance(0.5)) { spells = pickAltSpells(ROLES[i], qr); quirk = `소환사 주문 ${spellText(spells)}` }
        else if (ROLES[i] === 'JGL' && qr.chance(0.35)) { spells = pickAltSpells('JGL', qr); quirk = `소환사 주문 ${spellText(spells)}` }
        else { const std = build; build = altBuildFor(ch, ROLES[i], qr.int(0, 5)); quirk = `비주류 아이템 빌드(${itemName(build.find((id) => !std.includes(id)) ?? build[0])} 선택)` }
        champFit *= 1 + qr.gauss() * 0.02 - 0.004
      }
      // a day when the comfort pick clicks (+6%) or nothing works (-6%, more often when inconsistent); own stream, paired so the average stays put
      const ar = new Rng(setup.seed * 4421 + (side === 'blue' ? 0 : 5) * 53 + i * 29 + 3)
      const beh = behaviourOf({ ign: pl.ign, attrs: a, traitBias: pl.traitBias })
      let dayMul = 1, dayRare: RareKind | null = null
      if (mastery >= 78 && ar.chance(RARE.awake)) { dayMul = 1 + RARE.formFx; dayRare = 'awake' }
      else if (ar.chance(RARE.slump * (1 + clamp((70 - a.consistency) / 40, -0.5, 1)))) { dayMul = 1 - RARE.formFx; dayRare = 'slump' }
      const style: Style = setup.tactics?.[pl.id] ?? (setup.focus?.[pl.id] === 'lane' ? 'lane' : setup.focus?.[pl.id] === 'objective' ? 'objective' : 'default')
      const fx = STYLE_FX[style]
      styles[pl.id] = style
      const phase = (k: 'early' | 'mid' | 'late') => fx[k] *
        (0.9 + 0.2 * ((k === 'early' ? ch.traits.early : k === 'late' ? ch.traits.scaling : (ch.traits.engage + ch.traits.objective + ch.traits.pick) / 3) / 10))
      const idx = (side === 'blue' ? 0 : 5) + i
      const confBase0 = clamp((a.mental - 70) / 80 + (setup.confidence?.[pl.id] ?? 0) * 0.8, -1, 1)
      parts.push({
        idx, side, role: ROLES[i], playerId: pl.id, ign: pl.ign, champId: ch.id, champName: ch.name,
        fightSkill: sk(a.teamfight * FIGHT_MIX[ROLES[i]].teamfight + a.mechanics * FIGHT_MIX[ROLES[i]].mechanics + a.mental * FIGHT_MIX[ROLES[i]].mental + a.macro * FIGHT_MIX[ROLES[i]].macro) * fx.fight,
        laneSkill: sk(a.laning * 0.5 + a.mechanics * 0.3 + a.mental * 0.2) * fx.lane,
        macroSkill: sk(a.macro * 0.7 + a.mental * 0.3) * fx.macro * (1 + (setup.coachEdge?.[side] ?? 0)),
        champFit, form: form * dayMul, consistency: a.consistency, aggression: clamp(a.aggression + fx.aggr, 1, 99), mental: a.mental, macro: a.macro,
        csm, build, items: starterFor(ch, ROLES[i]), starter: starterFor(ch, ROLES[i]), bought: 0, core: 0, nextBack: 270 + rng.range(0, 60), spells, quirk,
        laneEdge: laneEdge(ch.id, setup[side === 'blue' ? 'red' : 'blue'].slots[i].champId, ROLES[i]),
        early: phase('early'), mid: phase('mid'), late: phase('late'),
        dmgW: ROLE_DMG[ROLES[i]] * (0.85 + ch.traits.burst * 0.03 + ch.traits.scaling * 0.01) * (st && st.games >= 10 && st.dmgPct > 0 ? clamp(1 + (st.dmgPct / DMGPCT_MEAN[ROLES[i]] - 1) * 0.6 * Math.min(1, st.games / 30), 0.8, 1.25) : 1),
        visionF: st && st.games >= 10 && st.vspm > 0 ? clamp(1 + (st.vspm / VSPM_MEAN[ROLES[i]] - 1) * 0.8 * Math.min(1, st.games / 30), 0.7, 1.4) : 1, splitPush: clamp(ch.traits.splitPush + fx.split, 0, 10),
        gold: 500, xp: 0, kills: 0, deaths: 0, assists: 0, cs: 0, dmgDealt: 0, dmgTaken: 0, vision: 0,
        respawnAt: 0, deathAt: 0, streak: 0, pos: [...BASE[side]] as XY, home: HOME[ROLES[i]],
        conf: confBase0, confBase: confBase0,
        mech: a.mechanics, temper: beh.temper, resilience: beh.resilience, ambition: beh.ambition, ecc, prop: propensity(pl),
        tp: spells.includes('Teleport'), tpReadyAt: 0, ignite: spells.includes('Ignite'), exhaust: spells.includes('Exhaust'), ghost: spells.includes('Ghost'), cleanse: spells.includes('Cleanse'),
        tiltUntil: 0, deathTimes: [], cvMul: 1,
      })
      if (dayRare) dayEvents.push({ idx, kind: dayRare })
    })
  }
  const side$ = (s: Side) => parts.filter((p) => p.side === s)
  const comp = {
    blue: analyzeComp(setup.blue.slots.map((s) => s.champId)),
    red: analyzeComp(setup.red.slots.map((s) => s.champId)),
  }

  // team concept = what the five styles add up to (or the manager's override); the two concepts interact (cycle + early/late profile)
  const plans = Object.fromEntries((['blue', 'red'] as Side[]).map((sd) => {
    const base = conceptOf(setup[sd].slots.map((x) => styles[x.playerId] ?? 'default'), setup[sd].slots.map((x) => x.champId))
    return [sd, setup.concept?.[sd] ? { concept: setup.concept[sd]!, coherence: base.concept === setup.concept[sd] ? base.coherence : Math.min(base.coherence, 0.4) } : base]
  })) as Record<Side, TeamPlan>
  const cfx = (k: keyof (typeof CONCEPT_FX)['early']) => (CONCEPT_FX[plans.blue.concept][k] + CONCEPT_FX[plans.red.concept][k]) / 2 // both teams shape the game's events
  const teamPhase = (sd: Side, now: number) => {
    const m = now / 60, we = clamp((14 - m) / 10, 0, 1), wl = clamp((m - 18) / 12, 0, 1), f = CONCEPT_FX[plans[sd].concept]
    return 1 + (f.early - 1) * we + (f.late - 1) * wl
  }

  // a team simply has a good or a bad day (+-3% in fights); its own stream keeps the main sequence unchanged
  const rare = new Rng(setup.seed * 104729 + 13) // every rare situation draws from this stream, never from the main one
  const dayRng = new Rng(setup.seed * 6007 + 11)
  const dayForm: Record<Side, number> = { blue: Math.exp(dayRng.gauss() * TEMPO.dayK), red: Math.exp(dayRng.gauss() * TEMPO.dayK) }

  // --- state of the rare situations ---
  let invadeChecked = false, invadeDone = false, scuttleChecked = false, minuteMark = 0, wardDone = false, overDone = false
  const revenge: { at: number; a: P; b: P; lane: Lane }[] = []
  const freezes: ({ start: number; said: boolean } | null)[] = [0, 1, 2].map(() => (rare.chance(RARE.freeze) ? { start: 240 + rare.next() * 480, said: false } : null))

  // --- world state ---
  const towerDown = { blue: [0, 0, 0], red: [0, 0, 0] }          // towers lost per lane by side
  const inhibUp: Record<Side, number[]> = { blue: [0, 0, 0], red: [0, 0, 0] } // time inhibitor respawns (0 = up)
  const inhibDownEver = { blue: [false, false, false], red: [false, false, false] }
  const lanePush = [0, 0, 0] // + favors blue
  const cnt = {
    kills: { blue: 0, red: 0 }, towers: { blue: 0, red: 0 }, dragons: { blue: 0, red: 0 }, barons: { blue: 0, red: 0 },
    grubs: { blue: 0, red: 0 }, heralds: { blue: 0, red: 0 }, plates: { blue: 0, red: 0 },
  }
  const platesLeft: Record<Side, number[]> = { blue: LANES.map(() => PLATE.each), red: LANES.map(() => PLATE.each) }
  const three = [...DRAGON_TYPES].sort(() => rng.next() - 0.5).slice(0, 3) // only three element types spawn in a game: two random drakes, then the rift's element for every drake after
  const dragonKinds = [three[0], three[1], three[2], three[2], three[2], three[2], three[2], three[2]]
  const dragonBy: Record<Side, string[]> = { blue: [], red: [] }
  const dragonLog: string[] = []
  let nextDragon = 300, grubsLeft = 3, heraldTaken = false, nextBaron = OBJ_TIME.baron, soulSide: Side | null = null
  let elderAt = Infinity, elderBuff: { side: Side; until: number } | null = null
  let baronBuff: { side: Side; until: number } | null = null
  const events: GameEvent[] = []
  const frames: Frame[] = []
  // jungle camps: time each camp is available again; junglers clear them in route order
  const campUp = CAMP_FIRST.slice()
  const nextClear: Record<Side, number> = { blue: 95, red: 95 }
  const routePtr: Record<Side, number> = { blue: 0, red: 0 }
  const lastCamp: Record<Side, { c: number; t: number } | null> = { blue: null, red: null }
  let winner: Side | null = null
  let t = 0
  const dt = 10
  const MAX_T = 3300

  const teamGold = (s: Side) => side$(s).reduce((a, p) => a + p.gold, 0)
  const alive = (s: Side, now: number) => side$(s).filter((p) => p.respawnAt <= now)
  const nm = (p: P) => `${p.ign}(${p.champName})`
  const laneIdx = (l: Lane) => LANES.indexOf(l)
  const sideName = (s: Side) => (s === 'blue' ? '블루' : '레드')
  const teamName = (s: Side) => TEAM_BY_ID[setup[s].teamId]?.short ?? sideName(s)
  const push = (e: GameEvent) => events.push(e)
  for (const d of dayEvents) { const p = parts[d.idx]; push({ t: 1, type: 'quirk', side: p.side, x: BASE[p.side][0], y: BASE[p.side][1], killer: p.idx, rare: d.kind, text: d.kind === 'awake' ? `🔥 ${p.ign}, ${p.champName}(으)로 각성한 날` : `🥶 ${p.ign}, 오늘은 손이 안 풀린다` }) }
  for (const p of parts) if (p.quirk) push({ t: 1, type: 'quirk', side: p.side, x: BASE[p.side][0], y: BASE[p.side][1], killer: p.idx, text: `🤪 기행! ${p.ign}, ${p.quirk}` })

  // team-wide buff multiplier (dragons, soul, baron, elder)
  const buff = (s: Side, now: number) => {
    const min = now / 60, soulType = dragonKinds[2]
    let m = 1 + (s === 'blue' ? TEMPO.blueSide : 0) + dragonBy[s].reduce((a, t) => a + (DRAGON_FX[t]?.stack ?? 0.012), 0)
    if (soulSide === s) m += DRAGON_FX[soulType].soul * (soulType === '화학공학' ? (goldLead(s) < 0 ? 1.5 : 0.6) : soulType === '바다' ? 0.7 + clamp((min - 20) / 30, 0, 0.6) : 1)
    if (baronBuff?.side === s && now < baronBuff.until) m += 0.05
    if (elderBuff?.side === s && now < elderBuff.until) m += 0.09
    return m
  }
  const phaseOf = (p: P, now: number) => {
    const m = now / 60
    const we = clamp((14 - m) / 10, 0, 1), wl = clamp((m - 18) / 12, 0, 1), wm = Math.max(0, 1 - we - wl)
    return p.early * we + p.mid * wm + p.late * wl
  }
  const avgGold = () => parts.reduce((a, p) => a + p.gold, 0) / parts.length
  const strength = (p: P, now: number, kind: 'fight' | 'lane') => {
    const gf = clamp(1 + TEMPO.goldK * (p.gold / avgGold() - 1), 0.8, 1.4)
    // a good lane matchup matters while the lanes are being played (full until 14 min, gone by 20 min)
    const fade = clamp(1 - (now - 840) / 360, 0, 1)
    let lane = kind === 'lane' ? 1 + p.laneEdge * 0.6 * fade : 1
    // the jungler never lanes, so his matchup edge shows in early skirmishes and ganks instead
    if (kind === 'fight' && p.role === 'JGL') lane = 1 + p.laneEdge * 0.3 * clamp(1 - (now - 600) / 600, 0, 1)
    // item timing: finished core items vs the game average; early champions spike on the first items, scalers on the third
    const avgCore = parts.reduce((a, q) => a + q.core, 0) / parts.length
    const trait = p.core <= 1 ? p.early : p.core >= 3 ? p.late : p.mid
    const itemF = clamp(1 + 0.018 * (p.core - avgCore) * (1 + (trait - 1) * 3), 0.94, 1.07)
    // early skirmishes are won by laning skill, late fights by teamfighting; aggression helps early (first blood) and costs late
    const m = now / 60, we = clamp((14 - m) / 10, 0, 1), wl = clamp((m - 18) / 12, 0, 1), ag = (p.aggression - 60) / 40
    const base = kind === 'fight' ? Math.pow(p.fightSkill, 1 - 0.5 * we) * Math.pow(p.laneSkill, 0.5 * we) : p.laneSkill
    const agF = 1 + 0.11 * ag * we - 0.035 * ag * wl
    return base * agF * (1 + 0.02 * clamp(p.conf, -1.5, 1.5)) * p.champFit * p.form * phaseOf(p, now) * teamPhase(p.side, now) * gf * lane * itemF * (now < p.tiltUntil ? RARE.tiltFx : 1) * p.cvMul
  }
  // champions that win together (pro duo stats): at most +-2% fight strength
  const synBonus = Object.fromEntries((['blue', 'red'] as Side[]).map((sd) => {
    const ids = setup[sd].slots.map((x) => x.champId)
    let sum = 0
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) sum += synergy(ids[i], ids[j])
    return [sd, clamp(sum / 10 * 0.5, -0.02, 0.02)]
  })) as Record<Side, number>
  const dmgBalancePenalty = (s: Side, now: number) => 1 - (1 - comp[s].dmgBalance) * 0.05 * clamp(now / 1500, 0.3, 1.2)

  const sitePos = (x: number, y: number): XY => [x, y]
  const jitter = (xy: XY, a = 0.02): XY => [clamp(xy[0] + rng.range(-a, a), 0.02, 0.98), clamp(xy[1] + rng.range(-a, a), 0.02, 0.98)]

  const addGold = (p: P, g: number) => { p.gold += g }
  const ehp = (p: P) => 2300 + level(p) * 190 + p.gold * 0.08

  // ---- fight resolution ----
  interface FightOut { winner: Side; kills: number; deathsL: P[]; deathsW: P[] }
  const killText = (k: P, v: P, solo: boolean, tag?: 'dive') => {
    if (solo) return rng.pick([`${nm(k)}, ${nm(v)} 솔로킬!`, `${nm(k)}이(가) ${nm(v)}을(를) 1대1로 처치`, `${nm(k)}의 완벽한 라인전 - ${nm(v)} 솔로킬`])
    if (tag === 'dive') return rng.pick([`${nm(k)}, 타워 다이브로 ${nm(v)} 처치`, `${nm(v)}이(가) 타워 밑에서 ${nm(k)}에게 잡힘`])
    return rng.pick([`${nm(k)}이(가) ${nm(v)}을(를) 처치`, `${nm(k)}, ${nm(v)} 처치`, `${nm(v)}이(가) ${nm(k)}에게 쓰러짐`])
  }
  // ---- rare situations that follow a kill: multi-kills, shutdowns, tilt after quick deaths (own stream; effects only through tiltUntil) ----
  const multi = new Map<number, { t: number; n: number }>()
  const MULTI = ['', '', '더블킬', '트리플킬', '쿼드라킬', '펜타킬']
  function rareAfterKill(killer: P, v: P, at: number, hadStreak: number, gold: number, killerSide: Side, site: XY) {
    const m = multi.get(killer.idx), n = m && at - m.t <= 10 ? m.n + 1 : 1
    multi.set(killer.idx, { t: at, n })
    if (n >= 3) push({ t: at + 0.5, type: 'fight', side: killerSide, x: site[0], y: site[1], big: true, rare: 'multikill', killer: killer.idx, text: `💥 ${nm(killer)}, ${MULTI[Math.min(5, n)]}!` })
    if (hadStreak >= 4) push({ t: at + 0.6, type: 'fight', side: killerSide, x: site[0], y: site[1], big: true, rare: 'shutdown', killer: killer.idx, victim: v.idx, text: `💰 ${nm(killer)}, ${nm(v)} 현상금 셧다운 (+${gold}골드)` })
    v.deathTimes.push(at)
    const recent = v.deathTimes.filter((x) => x > at - 240).length
    if (recent >= 2 && at > v.tiltUntil && rare.chance(RARE.tiltBase * (v.temper / 55) * clamp(1.35 - v.resilience / 100, 0.35, 1.2))) {
      v.tiltUntil = at + 240
      push({ t: at + 1, type: 'fight', side: v.side, x: BASE[v.side][0], y: BASE[v.side][1], rare: 'tilt', killer: v.idx, text: `💢 ${nm(v)}, 연속 데스로 멘탈이 흔들린다` })
    }
  }
  /** Per-player strength multipliers for the fight being resolved (rare situations set them just before the call; resolveFight clears them). */
  let mods: Map<P, number> | null = null
  let curObj: string | null = null // the objective an 'objective' fight is for
  const addMod = (p: P, f: number) => { mods ??= new Map(); mods.set(p, (mods.get(p) ?? 1) * f) }
  /**
   * A Teleport (see TP in rareCases.ts): channel from `start`, a dash to the destination, then the cooldown. The upgrade at 10:00 puts a spell that is
   * still on cooldown back to a 2 s cooldown; afterwards the cooldown follows the player's level.
   */
  function tpUse(p: P, from: XY, to: XY, start: number, text: string, rareTag?: RareKind): number {
    const unleashed = start >= TP.unleashedAt
    const dash = TP.dash(Math.hypot(to[0] - from[0], to[1] - from[1]), unleashed), dur = TP.channel + dash, end = start + dur
    push({ t: start, type: 'tp', side: p.side, x: to[0], y: to[1], from: [from[0], from[1]], dur, killer: p.idx, rare: rareTag, text })
    const cd = end >= TP.unleashedAt ? TP.unleashedCd(level(p)) : TP.cd
    p.tpReadyAt = start < TP.unleashedAt && end + cd > TP.unleashedAt ? TP.unleashedAt + TP.afterUpgrade : end + cd
    return dur
  }
  /** A landing spot a little off the exact site (drawn from the rare stream so the main random sequence is untouched). */
  const landing = (site: XY, a = 0.02): XY => [clamp(site[0] + rare.range(-a, a), 0.03, 0.97), clamp(site[1] + rare.range(-a, a), 0.03, 0.97)]
  /** Seconds a Teleport from `p`'s position to `site` would take (channel + dash), for planning when a fight can start. */
  const tpTime = (p: P, site: XY, at: number) => TP.channel + TP.dash(Math.hypot(site[0] - mover.pos(p.idx)[0], site[1] - mover.pos(p.idx)[1]), at >= TP.unleashedAt)
  function resolveFight(bluePs: P[], redPs: P[], kind: 'skirmish' | 'teamfight' | 'gank' | 'objective' | 'siege', site: XY, now: number, lane?: Lane, tag?: 'dive'): FightOut | null {
    const out = resolveFightCore(bluePs, redPs, kind, site, now, lane, tag)
    mods = null
    return out
  }
  function resolveFightCore(bluePs: P[], redPs: P[], kind: 'skirmish' | 'teamfight' | 'gank' | 'objective' | 'siege', site: XY, now: number, lane?: Lane, tag?: 'dive'): FightOut | null {
    if (!bluePs.length || !redPs.length) return null
    if (kind === 'objective' && (curObj === 'baron' || curObj === 'elder')) {
      for (const p of [...bluePs, ...redPs]) {
        const pc = RARE.clutch * clamp(1 + (p.mental - 60) / 60 + (p.ambition - 50) / 200, 0.2, 2.4), pk = RARE.choke * clamp(1 - (p.resilience - 50) / 70, 0.3, 2.2)
        const u = rare.next()
        if (u < pc) { addMod(p, 1 + RARE.clutchFx); push({ t: now, type: 'fight', side: p.side, x: site[0], y: site[1], rare: 'clutch', killer: p.idx, text: `🧊 ${nm(p)}, 결정적인 순간에 침착하다` }) }
        else if (u < pc + pk) { addMod(p, 1 - RARE.clutchFx); push({ t: now, type: 'fight', side: p.side, x: site[0], y: site[1], rare: 'choke', killer: p.idx, text: `😰 ${nm(p)}, 큰 교전에서 긴장한다` }) }
      }
    }
    // rare: a Flash burned in the wrong direction costs the player strength in this fight (low mental more often)
    for (const p of [...bluePs, ...redPs]) {
      if (kind !== 'skirmish' && kind !== 'teamfight' && kind !== 'gank' && kind !== 'objective') continue
      if (rare.chance(RARE.flashWaste * clamp(1 + (60 - p.mental) / 50, 0.5, 2.2))) {
        addMod(p, 0.9)
        push({ t: now, type: 'fight', side: p.side, x: site[0], y: site[1], rare: 'flash', killer: p.idx, text: `💨 ${nm(p)}, 플래시를 엉뚱한 곳에 쓴다` })
      }
    }
    const eng = (s: Side, o: Side) => {
      const a = comp[s].traits, b = comp[o].traits
      if (kind === 'teamfight' || kind === 'objective') return 1 + 0.006 * (a.engage - b.engage) + 0.0035 * (a.peel - b.peel) + typeMatchup(comp[s].type, comp[o].type) * 0.6
      if (kind === 'siege') return 1 + 0.008 * (a.poke - b.poke) + 0.003 * (a.engage - b.engage)
      return 1 + 0.008 * (a.pick - b.pick) + 0.003 * (a.burst - b.burst) // skirmish / gank (the style effects are small in real games: all styles win about half of them)
    }
    const strSide = (s: Side, ps: P[], o: Side) => ps.reduce((a, p) => a + strength(p, now, 'fight') * (mods?.get(p) ?? 1), 0) * buff(s, now) * eng(s, o) * STYLE_EDGE[comp[s].type] * dmgBalancePenalty(s, now) * (1 + synBonus[s]) * dayForm[s] * planFactor(plans[s], plans[o]) * (kind === 'teamfight' || kind === 'objective' ? CONCEPT_FX[plans[s].concept].fight : 1)
    const noise = (ps: P[]) => Math.exp(rng.gauss() * 0.09 * (1 + (100 - ps.reduce((a, p) => a + p.consistency, 0) / ps.length) / 120))
    const A = strSide('blue', bluePs, 'red') * noise(bluePs)
    const B = strSide('red', redPs, 'blue') * noise(redPs)
    const pw = 1 / (1 + Math.exp(-TEMPO.slope * Math.log(A / B)))
    const w: Side = rng.chance(pw) ? 'blue' : 'red'
    const W = w === 'blue' ? bluePs : redPs, L = w === 'blue' ? redPs : bluePs
    const margin = Math.abs(pw - 0.5) * 2
    const solo = bluePs.length === 1 && redPs.length === 1
    let lossCount = solo ? 1 : clamp(Math.round(L.length * (0.2 + 0.5 * margin * TEMPO.ls) * TEMPO.lk + rng.gauss() * 0.5), 1, L.length)
    if (kind === 'gank') lossCount = Math.min(lossCount, 2)
    if (!solo && elderBuff?.side === w && now < elderBuff.until) lossCount = Math.min(L.length, lossCount + 1) // Elder's execute (below 20% health) finishes one more
    let winLoss = solo ? 0 : clamp(Math.round(W.length * Math.max(0, 0.36 - 0.5 * margin * TEMPO.ls) + rng.gauss() * 0.45), 0, Math.max(0, W.length - 1))
    if (kind === 'gank') winLoss = Math.min(winLoss, 1)

    const pickVictims = (group: P[], n: number) => {
      const pool = [...group], out: P[] = []
      while (out.length < n && pool.length) {
        // aggressive players over-extend: a bit more likely to be the one who dies
        const wts = pool.map((p) => (p.role === 'ADC' ? 1.15 : p.role === 'MID' ? 1.1 : p.role === 'SUP' ? 1 : p.role === 'JGL' ? 0.9 : 0.8) * (0.85 + p.aggression / 330) * (now < p.tiltUntil ? RARE.tiltVictim : 1) * rng.range(0.6, 1.4))
        // weighted draw (real deaths are spread: ~2.6-3.4 per player in every role); the argmax made the same carry die every fight
        let r = rng.next() * wts.reduce((a, b) => a + b, 0), i = 0
        for (; i < wts.length - 1; i++) { r -= wts[i]; if (r <= 0) break }
        out.push(pool.splice(i, 1)[0])
      }
      return out
    }
    const deathsL = pickVictims(L, lossCount), deathsW = pickVictims(W, winLoss)
    // rare: a loser with real mechanics outplays the fight and takes extra kills
    let star: P | null = null
    const cand0 = L.filter((p) => p.mech >= 82 && !deathsL.includes(p)).sort((a, b) => b.mech - a.mech)[0]
    if (cand0 && !solo && kind !== 'gank' && deathsL.length >= 2 && rare.chance(RARE.outplay * clamp((cand0.mech - 78) / 15, 0.3, 1.5))) {
      star = cand0
      const extra = W.filter((p) => !deathsW.includes(p))
      for (const x of extra.slice(0, Math.max(0, Math.min(2, W.length - 1 - deathsW.length)))) deathsW.push(x)
    }

    // damage accounting
    const dmgPool = (victims: P[], survivors: P[]) => victims.reduce((a, p) => a + ehp(p) * 1.15, 0) + survivors.reduce((a, p) => a + ehp(p) * 0.3, 0)
    const dealToL = dmgPool(deathsL, L.filter((p) => !deathsL.includes(p))) * rng.range(1.25, 1.65) * FIGHT_DMG_K
    const dealToW = dmgPool(deathsW, W.filter((p) => !deathsW.includes(p))) * rng.range(1.25, 1.65) * FIGHT_DMG_K
    const spread = (group: P[], total: number) => {
      const wts = group.map((p) => p.dmgW * strength(p, now, 'fight'))
      const sum = wts.reduce((a, b) => a + b, 0)
      group.forEach((p, i) => { p.dmgDealt += (total * wts[i]) / sum })
    }
    spread(W, dealToL); spread(L, dealToW)
    const taken = (group: P[], total: number) => {
      const e = group.reduce((a, p) => a + ehp(p), 0)
      group.forEach((p) => { p.dmgTaken += (total * ehp(p)) / e })
    }
    taken(L, dealToL); taken(W, dealToW)

    // record kills in order, offset a few seconds apart
    let off = rng.range(0, 3)
    const record = (victims: P[], killers: P[], killerSide: Side, prefer?: P) => {
      for (const v of victims) {
        const kWts = killers.map((p) => p.dmgW * strength(p, now, 'fight') * (p.respawnAt <= now + off ? 1 : 0.2))
        const kSum = kWts.reduce((a, b) => a + b, 0)
        let r = rng.next() * kSum, ki = 0
        for (; ki < kWts.length - 1; ki++) { r -= kWts[ki]; if (r <= 0) break }
        if (prefer && killers.includes(prefer)) ki = killers.indexOf(prefer)
        const killer = killers[ki]
        const assistants = killers.filter((p) => p !== killer && rng.chance(0.62))
        const firstKill = cnt.kills.blue + cnt.kills.red === 0
        const hadStreak = v.streak
        killer.kills++; killer.streak++; cnt.kills[killerSide]++
        const bounty = 300 + Math.min(500, v.streak * 100) + (v.gold > avgGold() * 1.25 ? 100 : 0)
        addGold(killer, bounty * 0.85 + 40)
        assistants.forEach((a) => { a.assists++; addGold(a, (bounty * 0.35) / Math.max(1, assistants.length) + 40) })
        killer.xp += 130; assistants.forEach((a) => (a.xp += 90))
        v.deaths++; v.streak = 0
        killer.conf = clamp(killer.conf + 0.14, -1.5, 1.5); assistants.forEach((a) => (a.conf = clamp(a.conf + 0.05, -1.5, 1.5)))
        v.conf = clamp(v.conf - 0.18 * (1.35 - v.mental / 100), -1.5, 1.5) // a steady head takes a death better
        v.deathAt = now + off; v.respawnAt = v.deathAt + respawnSec(v, now)
        push({
          t: now + off, type: 'kill', side: killerSide, x: site[0], y: site[1], lane, killer: killer.idx, victim: v.idx, assists: assistants.map((a) => a.idx),
          text: killText(killer, v, solo && kind === 'skirmish', tag), rare: firstKill ? 'firstblood' : undefined,
        })
        rareAfterKill(killer, v, now + off, hadStreak, Math.round(bounty * 0.85 + 40), killerSide, site)
        off += rng.range(0.6, 2.8)
      }
    }
    record(deathsL, W, w)
    record(deathsW, L, other(w), star ?? undefined)
    if (star && deathsW.length >= 2) push({ t: now + off, type: 'fight', side: other(w), x: site[0], y: site[1], big: true, rare: 'outplay', killer: star.idx, text: `✨ ${nm(star)}, ${deathsW.length}킬 슈퍼플레이!` })

    if (deathsL.length + deathsW.length >= 3) {
      const ace = deathsL.length === L.length
      const comeback = teamGold(w) < teamGold(other(w)) * 0.9 && deathsL.length >= 3
      push({
        t: now + off, type: 'fight', side: w, x: site[0], y: site[1], big: true,
        text: `${teamName(w)} ${comeback ? '한타 역전!' : '한타 승리'} (${deathsL.length}:${deathsW.length})${ace ? ' - 에이스!' : ''}`,
      })
    }
    return { winner: w, kills: deathsL.length, deathsL, deathsW }
  }

  // ---- structures ----
  const INHIB_FROM = 840, NEXUS_FROM = 1260 // physical floors only (turret plating ends at 14:00; the shortest real LCK game 2025-26 lasted 21:55); when a base falls is decided by the game state below
  /** ln(gold ratio): positive when `s` is ahead. */
  /** -1.2 (early) .. 1.5 (long game): items are complete, death timers near a minute and vision is thin, so late attempts are held less often. */
  const lateness = (now: number) => clamp((now / 60 - TEMPO.lateAt) / 8, -1.2, 1.5)
  const goldLead = (s: Side) => Math.log(Math.max(1, teamGold(s)) / Math.max(1, teamGold(other(s))))
  /** Mean macro skill of the players who are alive: how well the team closes out a game. */
  const closing = (s: Side, now: number) => { const a = alive(s, now); return a.length ? a.reduce((x, p) => x + p.macroSkill, 0) / a.length : 1 }
  const bestLane = (s: Side, now: number = t): Lane => {
    // lane where this side has the most push (closest to enemy base); a lane whose inhibitor is already down is not worth another attempt
    const sign = s === 'blue' ? 1 : -1, d = other(s)
    const outerLeft = towerDown[d].some((v) => v === 0)
    const scores = LANES.map((_, i) => lanePush[i] * sign + rng.range(0, 0.25) + (towerDown[d][i] === 0 ? (outerLeft ? TEMPO.spread : 0) : outerLeft ? -TEMPO.spread : TEMPO.deep * towerDown[d][i]) - (inhibUp[d][i] > now ? 0.8 : 0)) // outer towers across the map first, then the team commits to one lane: stomps do not run down a single lane
    return LANES[scores.indexOf(Math.max(...scores))]
  }
  // sieging takes time (clearing the wave, walking, the structure's health): a side takes one structure every so often, a bit faster under a baron or elder buff
  const lastStructure: Record<Side, number> = { blue: -999, red: -999 }
  const structureGap = (att: Side, now: number) => TEMPO.cd * ((baronBuff?.side === att && now < baronBuff.until) || (elderBuff?.side === att && now < elderBuff.until) ? 0.5 : 1)
  function takeTower(att: Side, lane: Lane, now: number, who?: P): boolean {
    const def = other(att), li = laneIdx(lane)
    const tier = towerDown[def][li]
    if (now - lastStructure[att] < structureGap(att, now)) return false
    if (tier >= 3) { const ok = takeInhib(att, lane, now); if (ok) lastStructure[att] = now; return ok }
    lastStructure[att] = now
    towerDown[def][li]++
    cnt.towers[att]++
    side$(att).forEach((p) => addGold(p, 90 * TEMPO.tgold))
    if (who) addGold(who, 150 * TEMPO.tgold)
    const [x, y] = towerPos(def, lane, tier)
    const names = ['1차', '2차', '억제기']
    push({ t: now, type: 'tower', side: att, x, y, lane, text: `${teamName(att)}, ${lane === 'BOT' ? '바텀' : lane === 'MID' ? '미드' : '탑'} ${names[tier]} 타워 파괴` })
    lanePush[li] = clamp(lanePush[li] + (att === 'blue' ? 0.25 : -0.25), -1, 1)
    return true
  }
  function takeInhib(att: Side, lane: Lane, now: number): boolean {
    const def = other(att), li = laneIdx(lane)
    if (inhibUp[def][li] > now || (now < INHIB_FROM && !(baronBuff?.side === att && now < baronBuff.until))) return false
    // breaking an inhibitor needs the edge: a gold lead, more players alive, a buff
    const buffs = (baronBuff?.side === att && now < baronBuff.until ? 0.25 : 0) + (elderBuff?.side === att && now < elderBuff.until ? 0.3 : 0)
    if (!rng.chance(clamp((TEMPO.ihBase + TEMPO.ihGold * goldLead(att) + 0.08 * (alive(att, now).length - alive(def, now).length) + buffs) * clamp(1 + TEMPO.ihT * lateness(now), TEMPO.ihMin, 1.5), 0.08, 0.95))) return false
    inhibUp[def][li] = now + 300
    inhibDownEver[def][li] = true
    const [x, y] = towerPos(def, lane, 2)
    push({ t: now, type: 'inhib', side: att, x, y, lane, big: true, text: `${teamName(att)}, ${lane === 'BOT' ? '바텀' : lane === 'MID' ? '미드' : '탑'} 억제기 파괴` })
    side$(att).forEach((p) => addGold(p, 50))
    return true
  }
  const inhibIsDown = (def: Side, now: number) => inhibUp[def].some((u) => u > now)
  function tryNexus(att: Side, now: number, deadEnemies: number): boolean {
    const def = other(att)
    if (!inhibIsDown(def, now) || now < NEXUS_FROM) return false
    // the assault succeeds more often with defenders dead, more attackers alive, a gold lead, buffs, several inhibitors open and a better closing team
    const buffs = (baronBuff?.side === att && now < baronBuff.until ? 0.7 : 0) + (elderBuff?.side === att && now < elderBuff.until ? 0.9 : 0)
    const open = inhibUp[def].filter((u) => u > now).length
    const x = 1.45 * (deadEnemies - 2) + 0.3 * (alive(att, now).length - 3) + TEMPO.nxGold * goldLead(att) + buffs + 0.4 * (open - 1) + 0.8 * Math.log(closing(att, now) / closing(def, now)) + TEMPO.rsK * (respawnSec(side$(def)[0], now) - 40) + TEMPO.nxBias + TEMPO.nxT * lateness(now) // death timers grow with the game, so a late pick-off keeps the base open longer
    if (!rng.chance((deadEnemies < 1 ? 0.1 : 1) / (1 + Math.exp(-x)))) { lastStand(att, now); return false }
    winner = att
    cnt.towers[att] += 2 // the two nexus towers fall before the nexus
    for (const k of [0, 1]) push({ t: now + 2 + k * 2, type: 'tower', side: att, x: BASE[def][0], y: BASE[def][1], lane: 'MID', text: `${teamName(att)}, 넥서스 타워 파괴` })
    push({ t: now + 8, type: 'nexus', side: att, x: BASE[def][0], y: BASE[def][1], big: true, text: `${teamName(att)}, 넥서스 파괴! 승리` })
    return true
  }

  // rare: the defenders turn a failed nexus attempt into a counter-push (an ace of the attackers); once per game
  let lastStandDone = false
  function lastStand(att: Side, now: number) {
    const def = other(att)
    const aD = alive(def, now), aA = alive(att, now)
    if (lastStandDone || winner || aD.length < 3 || aA.length < 2) return
    const dm = aD.reduce((a, p) => a + p.mental + p.mech, 0) / aD.length / 2
    if (!rare.chance(RARE.lastStand * clamp(1 + (dm - 60) / 40, 0.4, 2))) return
    lastStandDone = true
    for (const p of aD) addMod(p, 1.25)
    const f = resolveFight(att === 'blue' ? aA : aD, att === 'blue' ? aD : aA, 'teamfight', BASE[def], now + 2)
    if (f && f.winner === def && f.deathsL.length >= 2) {
      push({ t: now + 8, type: 'fight', side: def, x: BASE[def][0], y: BASE[def][1], big: true, rare: 'laststand', text: `🛡 ${teamName(def)}, 넥서스 앞에서 한타 역전!` })
      convert(def, f, undefined, now + 10)
    }
  }

  // after a fight win: follow-up objective/tower conversion
  function convert(w: Side, _fight: FightOut, lane: Lane | undefined, now: number) {
    const L = other(w)
    const dead = alive(L, now + 1).length
    const deadN = 5 - dead
    if (deadN < 2) return
    const buffed = baronBuff?.side === w && now < baronBuff.until
    // spend the won fight where it is worth most: with an inhibitor open and three or more dead the base is the prize, otherwise an objective is often taken first
    const open = inhibIsDown(L, now)
    if (!buffed && rng.chance(open && deadN >= 3 ? 0.1 : 0.5) && takeAvailableObjective(w, now, true)) return
    const lns = lane && !(towerDown[L][laneIdx(lane)] >= 3 && inhibUp[L][laneIdx(lane)] > now) ? lane : bestLane(w, now)
    const chain = deadN >= 4 ? 4 : deadN >= 3 ? 3 : 2
    const ward = alive(w, now + 1)
    const who = ward.length ? rng.pick(ward) : undefined
    let taken = 0
    for (let i = 0; i < chain; i++) {
      if (winner) return
      const pc = clamp(TEMPO.cvBase + 0.12 * (deadN - 2) + TEMPO.cvGold * goldLead(w) - 0.1 * i + (buffed ? 0.3 : 0), 0.15, 0.95)
      if (now < 540 || !rng.chance(pc)) break
      if (takeTower(w, lns, now + 3 + i * 5, who)) taken++
    }
    if (!winner) tryNexus(w, now + 3 + taken * 5, deadN) // the same fight can break an inhibitor and then end the game
  }

  // ---- objectives ----
  function objectiveAvailable(now: number): 'baron' | 'elder' | 'dragon' | 'herald' | 'grubs' | null {
    if (now >= elderAt) return 'elder'
    if (now >= nextBaron && now >= OBJ_TIME.baron) return 'baron'
    if (soulSide === null && now >= nextDragon && cnt.dragons.blue < 4 && cnt.dragons.red < 4) return 'dragon'
    if (!heraldTaken && now >= OBJ_TIME.herald && now < 1185) return 'herald'
    if (grubsLeft > 0 && now >= OBJ_TIME.grubs && now < OBJ_TIME.grubsEnd) return 'grubs'
    return null
  }
  function giveObjective(w: Side, kind: 'baron' | 'elder' | 'dragon' | 'herald' | 'grubs', now: number, stolen: boolean) {
    const pos = kind === 'dragon' || kind === 'elder' ? OBJ_POS.dragon : OBJ_POS.baron
    if (kind === 'dragon') {
      const type = dragonKinds[Math.min(cnt.dragons.blue + cnt.dragons.red, dragonKinds.length - 1)]
      cnt.dragons[w]++; nextDragon = now + 300; dragonLog.push(type); dragonBy[w].push(type)
      side$(w).forEach((p) => { addGold(p, 40); p.conf = clamp(p.conf + 0.05, -1.5, 1.5) })
      push({ t: now, type: 'dragon', side: w, x: pos[0], y: pos[1], big: true, text: `${teamName(w)}, ${type} 드래곤 처치${stolen ? ' (스틸!)' : ''} [${cnt.dragons[w]}]` })
      if (cnt.dragons[w] >= 4) {
        soulSide = w; elderAt = now + 360
        push({ t: now + 1, type: 'dragon', side: w, x: pos[0], y: pos[1], big: true, text: `${teamName(w)}, 드래곤 영혼 획득!` })
      }
    } else if (kind === 'elder') {
      elderAt = now + 360; elderBuff = { side: w, until: now + 150 }
      side$(w).forEach((p) => addGold(p, 120))
      push({ t: now, type: 'elder', side: w, x: pos[0], y: pos[1], big: true, text: `${teamName(w)}, 장로 드래곤 처치${stolen ? ' (스틸!)' : ''}` })
    } else if (kind === 'baron') {
      cnt.barons[w]++; nextBaron = now + OBJ_TIME.baronRespawn; baronBuff = { side: w, until: now + 180 }
      side$(w).forEach((p) => { addGold(p, 300); p.conf = clamp(p.conf + 0.12, -1.5, 1.5) })
      push({ t: now, type: 'baron', side: w, x: pos[0], y: pos[1], big: true, text: `${teamName(w)}, 내셔 남작 처치${stolen ? ' (스틸!)' : ''}` })
    } else if (kind === 'herald') {
      heraldTaken = true; cnt.heralds[w]++
      side$(w).forEach((p) => addGold(p, 100))
      push({ t: now, type: 'herald', side: w, x: pos[0], y: pos[1], text: `${teamName(w)}, 전령 처치` })
      if (rng.chance(teamGold(w) >= teamGold(other(w)) * 0.97 ? 0.4 : 0.15)) takeTower(w, bestLane(w, now), now + 12) // the free tower goes mostly to the side that is not behind
    } else {
      const n = rng.chance(0.55) ? 3 : rng.chance(0.6) ? 2 : 1
      const got = Math.min(n, grubsLeft)
      grubsLeft -= got; cnt.grubs[w] += got
      side$(w).forEach((p) => addGold(p, 20 * got))
      lanePush[laneIdx('TOP')] = clamp(lanePush[laneIdx('TOP')] + (w === 'blue' ? 0.1 : -0.1) * got, -1, 1) // the grubs' buff opens the top lane for the team that took them
      push({ t: now, type: 'grubs', side: w, x: pos[0], y: pos[1], text: `${teamName(w)}, 공허 유충 ${got}마리 처치` })
    }
    if (stolen) push({ t: now, type: 'steal', side: w, x: pos[0], y: pos[1], big: true, text: `${teamName(w)}의 오브젝트 스틸!` })
  }
  function takeAvailableObjective(w: Side, now: number, free: boolean): boolean {
    const kind = objectiveAvailable(now)
    if (!kind) return false
    giveObjective(w, kind, now + 6, false)
    return free
  }
  function contestObjective(now: number) {
    const kind = objectiveAvailable(now)
    if (!kind) return false
    // teams with better macro calls make the big objective attempts more often
    if ((kind === 'baron' || kind === 'elder') && !rng.chance(clamp((0.34 + 0.15 * (parts.reduce((a, p) => a + p.macroSkill, 0) / parts.length - 1) + 0.04 * Math.abs(alive('blue', now).length - alive('red', now).length) + 0.35 * Math.abs(Math.log(Math.max(1, teamGold('blue')) / Math.max(1, teamGold('red'))))) * BARON_GATE, 0.07, 0.4))) return false
    const pos = kind === 'dragon' || kind === 'elder' ? OBJ_POS.dragon : OBJ_POS.baron
    const aliveB = alive('blue', now), aliveR = alive('red', now)
    if (aliveB.length === 0 && aliveR.length === 0) return false
    const macro = (s: Side) => alive(s, now).reduce((a, p) => a + p.macroSkill * (p.role === 'JGL' ? 1.6 : p.role === 'SUP' ? 1.2 : 1), 0) * (1 + 0.02 * comp[s].traits.objective)
    const tb = macro('blue') * rng.range(0.78, 1.22), tr = macro('red') * rng.range(0.78, 1.22)
    const attacker: Side = tb >= tr ? 'blue' : 'red'
    const defenderAlive = alive(other(attacker), now)
    // a scaling comp that is behind gives an early objective up instead of forcing a fight it wants to avoid
    const behindScaler = (s: Side) => comp[s].type === 'scaling' && now < 1500 && goldLead(s) < -0.03
    const contestP = (kind === 'grubs' ? 0.3 : kind === 'herald' ? 0.4 : 0.55) * (behindScaler(other(attacker)) ? 0.7 : 1)
    const needed = kind === 'baron' || kind === 'elder' ? 3 : 2
    const attAlive = alive(attacker, now)
    if (attAlive.length < needed && defenderAlive.length < needed) return false
    if (defenderAlive.length < 2 || !rng.chance(contestP)) {
      if (attAlive.length >= needed) { giveObjective(attacker, kind, now + 5, false); return true }
      return false
    }
    // rare: a vision pick before the fight (the better-warded side catches one player: 5v4), and a leader that forces baron it should not take
    const eyes = (sd: Side) => alive(sd, now).filter((p) => p.role === 'SUP' || p.role === 'JGL').reduce((a, p) => a + p.vision + 5, 0)
    for (const sd of [attacker, other(attacker)] as Side[]) {
      const ev = eyes(sd), eo = eyes(other(sd))
      if (kind !== 'grubs' && ev > 0 && rare.chance(RARE.visionPick * clamp(ev / Math.max(1, eo), 0.5, 2))) {
        const sup = alive(sd, now).find((p) => p.role === 'SUP') ?? alive(sd, now)[0]
        const target = rare.pick(alive(other(sd), now).filter((p) => p.role !== 'JGL'))
        if (sup && target) { addMod(target, 0.7); push({ t: now, type: 'fight', side: sd, x: pos[0], y: pos[1], rare: 'vision', killer: sup.idx, victim: target.idx, text: `👁 ${nm(sup)}의 시야 장악 - ${nm(target)} 끊겨 ${teamName(other(sd))} 5대4 구도` }) }
        break
      }
    }
    // Teleport users far from the pit teleport in (to a ward, minion or turret near it) instead of walking; they arrive about when the fight starts
    if (kind !== 'grubs' && now >= 240) {
      for (const p of [...aliveB, ...aliveR]) {
        if (p.tp && now >= p.tpReadyAt && mover.eta(p.idx, pos) > 22 && rare.chance(TP.joinP * clamp(0.6 + p.macro / 100, 0.6, 1.4) * (p.role === 'TOP' ? 1 : 0.6))) {
          tpUse(p, mover.pos(p.idx), landing(pos), now, `🌀 ${nm(p)}, 텔레포트로 ${kind === 'dragon' ? '드래곤' : kind === 'herald' ? '전령' : kind === 'baron' ? '바론' : '장로'} 싸움에 합류`, 'tp')
          addMod(p, 1.05)
        }
      }
    }
    // poke comps wear the pit down before it starts: the side with more poke starts the fight with the edge (and the log says so when it is clear)
    if (kind !== 'grubs') {
      const pk = comp[attacker].traits.poke - comp[other(attacker)].traits.poke
      if (Math.abs(pk) >= 1) {
        const ps = pk > 0 ? attacker : other(attacker), gain = 1 + 0.012 * clamp(Math.abs(pk), 0, 4)
        for (const p of alive(ps, now)) addMod(p, gain)
        if (Math.abs(pk) >= 2.2) push({ t: now - 4, type: 'fight', side: ps, x: pos[0], y: pos[1], text: `☄ ${teamName(ps)}, 포킹으로 오브젝트 앞 주도권을 잡는다` })
      }
    }
    let threw = false
    if (kind === 'baron' && goldLead(attacker) > 0.1) {
      const mm = attAlive.reduce((a, p) => a + p.mental, 0) / Math.max(1, attAlive.length), cc = attAlive.reduce((a, p) => a + p.consistency, 0) / Math.max(1, attAlive.length)
      if (rare.chance(RARE.bThrow * clamp(1 + (68 - mm) / 25, 0.4, 2.2) * clamp(1 + (60 - cc) / 80, 0.7, 1.4))) { threw = true; for (const p of attAlive) addMod(p, 0.86) }
    }
    curObj = kind
    const f = resolveFight(attacker === 'blue' ? attAlive : defenderAlive, attacker === 'blue' ? defenderAlive : attAlive,
      kind === 'grubs' || kind === 'herald' ? 'skirmish' : 'objective', sitePos(...pos), now)
    curObj = null
    if (!f) return false
    const w = f.winner
    if (threw && w !== attacker) push({ t: now + 7, type: 'fight', side: w, x: pos[0], y: pos[1], big: true, rare: 'throw', text: `🐍 ${teamName(attacker)}, 앞서고도 바론 스로우! ${teamName(w)} 역전의 발판` })
    if (kind === 'elder' && w !== attacker && teamGold(attacker) > teamGold(w) * 1.08) {
      push({ t: now + 7, type: 'fight', side: w, x: pos[0], y: pos[1], big: true, text: `${teamName(attacker)}, 장로 드래곤 스로우! ${teamName(w)}에게 역전 기회` })
    }
    const alW = alive(w, now + 8)
    if (alW.length >= 1) {
      // smite duel: the side that lost the fight still takes it when its jungler out-smites the other (mechanics decide; flat 7% on average before)
      const jw = parts.find((p) => p.side === w && p.role === 'JGL'), ja = parts.find((p) => p.side === attacker && p.role === 'JGL')
      const pSteal = jw && ja ? clamp(RARE.stealBase * Math.exp(0.05 * (jw.mech - ja.mech) + 0.2 * (jw.prop.fb - ja.prop.fb)), RARE.stealMin, RARE.stealMax) : RARE.stealBase
      const stolen = w !== attacker && (kind === 'baron' || kind === 'elder' || kind === 'dragon') && rare.chance(pSteal)
      if (stolen && jw) push({ t: now + 8, type: 'fight', side: w, x: pos[0], y: pos[1], big: true, rare: 'smite', killer: jw.idx, text: `🎯 ${nm(jw)}, 강타 싸움에서 ${kind === 'dragon' ? '드래곤' : kind === 'baron' ? '바론' : '장로'}을 가져간다` })
      giveObjective(w, kind, now + 8, stolen)
      convert(w, f, undefined, now + 12)
    }
    return true
  }

  // ---- per-tick event generation ----
  function laneAdv(l: Lane, now: number): { blue: P[]; red: P[]; adv: number } {
    const pick = (s: Side) => {
      const ps = alive(s, now).filter((p) => (l === 'BOT' ? p.home === 'BOT' : p.home === l))
      return ps
    }
    const b = pick('blue'), r = pick('red')
    const sB = b.reduce((a, p) => a + strength(p, now, 'lane'), 0) / Math.max(1, b.length)
    const sR = r.reduce((a, p) => a + strength(p, now, 'lane'), 0) / Math.max(1, r.length)
    const adv = b.length && r.length ? clamp(Math.log(sB / sR), -1.5, 1.5) : b.length ? 0.6 : r.length ? -0.6 : 0
    return { blue: b, red: r, adv }
  }

  // ---- economy: creep score, items, jungle ----
  // CS per minute by phase (no minions before 1:05, slower farm once teams group and waves are lost); averages ~1.0 over a normal game
  const csPhase = (m: number) => (m < 1.4 ? 0 : m < 3 ? 0.6 : m < 14 ? 1.16 : m < 25 ? 1.08 : 1.03)

  /** Back to base: spend gold on the build; a component icon shows while saving for the next item. */
  function shop(p: P, now: number) {
    const m = now / 60
    const { owned, partial } = purchases(p.build, Math.max(0, p.gold - 500 - 14 * m)) // 500 start gold + wards/consumables
    // gold is net worth and can dip (lane drift), but an item that was bought is never lost
    p.bought = Math.max(p.bought, owned.length)
    const have = p.build.slice(0, p.bought)
    // the Doran's / pet / Atlas stays in the bag until the third item is done (pros sell it late); the potion is used up by the first back
    p.items = [...(p.bought <= 3 ? [p.starter[0]] : []), ...(partial && p.bought === owned.length ? [...have, partial] : have)].slice(0, 6)
    const core = have.filter(isCore)
    if (core.length > p.core) {
      for (const id of core.slice(p.core, 3)) {
        push({ t: now, type: 'item', side: p.side, x: BASE[p.side][0], y: BASE[p.side][1], killer: p.idx, text: `${p.ign}, ${itemName(id)} 완성` })
      }
      p.core = core.length
    }
    p.nextBack = Math.max(p.nextBack, now + 90)
  }

  /** Junglers clear their camps in route order (and an occasional scuttle); each cleared camp respawns on its timer. */
  function clearCamps(now: number) {
    for (const side of ['blue', 'red'] as Side[]) {
      const jg = parts.find((p) => p.side === side && p.role === 'JGL')
      if (!jg || jg.respawnAt > now || now < nextClear[side]) continue
      const m = now / 60
      // rare: counter-jungle while the enemy jungler is dead (aggressive junglers do it more): a camp changes hands, a small gold transfer
      const foeJ = parts.find((p) => p.side === other(side) && p.role === 'JGL')
      if (m >= 3 && m < 20 && foeJ && foeJ.respawnAt > now + 15 && rare.chance(RARE.counterJg * clamp(1 + (jg.aggression - 60) / 60, 0.4, 2))) {
        const eb = side === 'blue' ? 6 : 0, c = eb + rare.int(0, 5)
        if (campUp[c] <= now) {
          campUp[c] = now + CAMP_RESPAWN[c]; addGold(jg, 130); addGold(foeJ, -60)
          push({ t: now, type: 'item', side, x: CAMPS[c].pos[0], y: CAMPS[c].pos[1], rare: 'counterjg', killer: jg.idx, text: `🦊 ${nm(jg)}, 상대 정글 카정 성공` })
        }
      }
      if (!rng.chance(m < 16 ? 1 : 0.35)) { nextClear[side] = now + 20; continue }
      const base = side === 'blue' ? 0 : 6
      let pick = -1
      if (m >= 3.5 && rng.chance(0.3)) {
        const crabs = [12, 13].filter((c) => campUp[c] <= now)
        if (crabs.length) pick = rng.pick(crabs)
      }
      if (pick < 0) {
        for (let k = 0; k < 6; k++) {
          const c = base + ((routePtr[side] + k) % 6)
          if (campUp[c] <= now + 5) { pick = c; routePtr[side] = (routePtr[side] + k + 1) % 6; break }
        }
      }
      if (pick < 0) { nextClear[side] = now + 10; continue }
      campUp[pick] = now + CAMP_RESPAWN[pick]
      lastCamp[side] = { c: pick, t: now }
      const buff = CAMPS[pick].kind === 'blue' || CAMPS[pick].kind === 'red'
      nextClear[side] = now + (buff ? 26 : 19) + rng.range(0, 8)
    }
  }

  function tick(now: number) {
    const m = now / 60

    // income: passive gold + minions/camps (player's own CS rate) + support item; kills/objectives add gold where they happen
    for (const p of parts) {
      const isAlive = p.respawnAt <= now
      if (!isAlive) { p.xp += 8; shop(p, now); continue }
      const csGain = (p.csm / 6) * csPhase(m) * (0.88 + 0.12 * p.laneSkill) * Math.exp(rng.gauss() * 0.1)
      p.cs += csGain
      p.gold += (m >= 1.83 ? 20.4 : 0) + csGain * 21 + (p.role === 'SUP' && m >= 3 ? 8 : 0) + ROLE_AMBIENT[p.role]
      if (m >= 1.83) { const poke = (POKE_DPM[p.role] / 6) * (0.75 + 0.25 * p.laneSkill) * (m < 14 ? 0.85 : 1.1) * Math.exp(rng.gauss() * 0.12); p.dmgDealt += poke; p.dmgTaken += poke * 0.9 }
      if (m >= 1.4) p.xp += 96 * (p.role === 'SUP' ? 0.82 : p.role === 'JGL' ? 0.95 : 1)
      p.vision += ROLE_VISION[p.role] * (0.85 + 0.15 * p.macroSkill) * (m > 5 ? 1.15 : 0.8) * p.visionF
      if (now >= p.nextBack) {
        shop(p, now); const home = mover.recall(p.idx, now); p.nextBack = now + rng.range(150, 270)
        // a top or mid laner with a ready Teleport lands back on the wave instead of walking from the fountain
        if (p.tp && (p.role === 'TOP' || p.role === 'MID') && m >= 3 && m < 14 && now >= p.tpReadyAt && rare.chance(TP.backP)) {
          const l: Lane = p.role === 'TOP' ? 'TOP' : 'MID', to = lanePos(l, mover.wave(l))
          tpUse(p, BASE[p.side], landing(to, 0.015), home + 1.5, `🌀 ${nm(p)}, 귀환 후 텔레포트로 라인 복귀`)
        }
      }
    }
    clearCamps(now)
    if (Math.floor(now / 60) > minuteMark) {
      minuteMark = Math.floor(now / 60)
      // rare: a support caught alone while placing vision in the river (more often when the enemy jungle has the vision lead is not modelled: a plain per-game rate, scaled by the support's vision habit)
      if (!wardDone && m >= 6 && m < 24 && rare.chance(RARE.wardCaught / 18)) {
        const sd: Side = rare.chance(0.5) ? 'blue' : 'red', sup = alive(sd, now).find((p) => p.role === 'SUP')
        const foes = alive(other(sd), now), jg = foes.find((p) => p.role === 'JGL'), mid = foes.find((p) => p.role === 'MID' || p.role === 'ADC')
        if (sup && jg && mid && rare.chance(clamp(1 - (sup.macro - 50) / 120, 0.5, 1.4))) {
          wardDone = true
          const spot = lanePos(rare.chance(0.5) ? 'TOP' : 'BOT', 0.5), att = [jg, mid]
          const ready = mover.lastT + Math.max(...att.map((p) => mover.eta(p.idx, spot)))
          if (ready <= now + 20) {
            const when = Math.max(now, ready - 2)
            const f = resolveFight(other(sd) === 'blue' ? att : [sup], other(sd) === 'blue' ? [sup] : att, 'gank', jitter(spot, 0.01), when)
            if (f && f.winner !== sd) push({ t: when + 3, type: 'fight', side: other(sd), x: spot[0], y: spot[1], rare: 'ward', killer: sup.idx, text: `🪤 ${nm(sup)}, 와드를 박으러 갔다가 ${nm(jg)}에게 잘린다` })
          }
        }
      }
      // rare: an aggressive laner shoves the wave past the river and the jungler and mid arrive
      if (!overDone && m >= 6 && m < 21 && rare.chance(RARE.overextend / 15)) {
        const sd: Side = rare.chance(0.5) ? 'blue' : 'red', l: Lane = rare.chance(0.5) ? 'TOP' : 'BOT', pushed = sd === 'blue' ? lanePush[laneIdx(l)] : -lanePush[laneIdx(l)]
        const laner = alive(sd, now).find((p) => p.role === (l === 'TOP' ? 'TOP' : 'ADC')), foes = alive(other(sd), now)
        const jg = foes.find((p) => p.role === 'JGL'), second = foes.find((p) => p.role === (l === 'TOP' ? 'MID' : 'SUP'))
        if (laner && jg && second && pushed > 0.25 && rare.chance(clamp(0.4 + (laner.aggression - 60) / 80, 0.15, 0.9))) {
          overDone = true
          const spot = lanePos(l, clamp(0.5 + 0.22 * lanePush[laneIdx(l)], 0.1, 0.9)), att = [jg, second]
          const ready = mover.lastT + Math.max(...att.map((p) => mover.eta(p.idx, spot)))
          if (ready <= now + 25) {
            const when = Math.max(now, ready - 2)
            const f = resolveFight(other(sd) === 'blue' ? att : [laner], other(sd) === 'blue' ? [laner] : att, 'gank', jitter(spot, 0.01), when, l)
            if (f && f.winner !== sd) push({ t: when + 3, type: 'fight', side: other(sd), x: spot[0], y: spot[1], rare: 'overextend', killer: laner.idx, text: `🏃 ${nm(laner)}, 라인을 너무 밀다가 ${nm(jg)}에게 잘린다` })
          }
        }
      }
    }
    if (!scuttleChecked && now >= 215) {
      scuttleChecked = true
      // rare: both junglers go for the first scuttle crab (the mids sometimes help) and it turns into a fight at the river
      const jb = alive('blue', now).find((p) => p.role === 'JGL'), jr = alive('red', now).find((p) => p.role === 'JGL')
      if (jb && jr && rare.chance(RARE.scuttle * clamp(1 + ((jb.aggression + jr.aggression) / 2 - 60) / 60, 0.4, 2))) {
        const site = CAMPS[rare.chance(0.5) ? 12 : 13].pos, help = rare.chance(0.4)
        const mids = (s: Side) => alive(s, now).filter((p) => p.role === 'MID')
        push({ t: now, type: 'fight', side: jb.side, x: site[0], y: site[1], rare: 'scuttle', text: `🦀 ${nm(jb)} vs ${nm(jr)}, 스커틀 크랩을 두고 정글러끼리 부딪힌다` })
        resolveFight([jb, ...(help ? mids('blue') : [])], [jr, ...(help ? mids('red') : [])], 'skirmish', sitePos(site[0], site[1]), now + 4)
      }
    }
    if (!invadeChecked && now >= 60) {
      invadeChecked = true
      // rare: a level-1 invade (aggressive teams with a good jungler); the fight happens at the enemy jungle entrance
      for (const sd of ['blue', 'red'] as Side[]) {
        const mine = alive(sd, now), foe = alive(other(sd), now)
        const ag = mine.reduce((a, p) => a + p.aggression, 0) / Math.max(1, mine.length)
        if (!invadeDone && rare.chance(RARE.invade * clamp(1 + (ag - 60) / 40, 0.3, 2))) {
          invadeDone = true
          const att = mine.filter((p) => p.role === 'JGL' || p.role === 'SUP' || p.role === 'ADC' || p.role === 'MID'), def = foe.filter((p) => p.role === 'JGL' || p.role === 'SUP' || p.role === 'ADC')
          const site = CAMPS[sd === 'blue' ? 6 : 0].pos
          push({ t: now, type: 'fight', side: sd, x: site[0], y: site[1], rare: 'invade', text: `⚔️ ${teamName(sd)}, 레벨1 인베이드!` })
          resolveFight(sd === 'blue' ? att : def, sd === 'blue' ? def : att, 'skirmish', sitePos(site[0], site[1]), now + 5)
        }
      }
    }
    for (let i = revenge.length - 1; i >= 0; i--) {
      const rv = revenge[i]
      if (now < rv.at) continue
      revenge.splice(i, 1)
      if (rv.a.respawnAt > now || rv.b.respawnAt > now) continue
      addMod(rv.b, 1.08) // the victim comes back for revenge
      const pos = lanePos(rv.lane, mover.wave(rv.lane))
      const f = resolveFight(rv.a.side === 'blue' ? [rv.a] : [rv.b], rv.a.side === 'blue' ? [rv.b] : [rv.a], 'skirmish', pos, now, rv.lane)
      if (f) push({ t: now + 3, type: 'fight', side: f.winner, x: pos[0], y: pos[1], rare: 'revenge', killer: rv.b.idx, text: f.winner === rv.b.side ? `😤 ${nm(rv.b)}, 복수 성공!` : `😤 ${nm(rv.b)}, 복수하러 갔다가 또 잡힌다` })
    }

    // lane drift and push (laning phase pushes gold into lane winners)
    for (const l of LANES) {
      const { blue, red, adv } = laneAdv(l, now)
      const li = laneIdx(l)
      lanePush[li] = clamp(lanePush[li] * 0.93 + adv * 0.18 + rng.range(-0.04, 0.04), -1, 1)
      if (now >= PLATE.from && now < PLATE.until) {
        // a lane pushed into the enemy outer tower breaks its plates one at a time
        for (const sd of ['blue', 'red'] as Side[]) {
          const foe = other(sd), pushed = sd === 'blue' ? lanePush[li] : -lanePush[li]
          if (pushed > 0.3 && towerDown[foe][li] === 0 && platesLeft[foe][li] > 0 && rng.chance(PLATE.rate * (pushed - 0.15) * 4)) {
            platesLeft[foe][li]--; cnt.plates[sd]++
            const mine = sd === 'blue' ? blue : red
            if (mine[0]) addGold(mine[0], PLATE.gold)
          }
        }
      }
      if (m < 16) {
        const drift = adv * 10
        blue.forEach((p) => (p.gold += drift)); red.forEach((p) => (p.gold -= drift))
        // rare: one laner freezes the wave (or mismanages it) for two minutes: a small steady transfer towards the better wave manager
        const fz = freezes[li]
        if (fz && now >= fz.start && now < fz.start + 120 && blue.length && red.length) {
          const pb = blue[0], pr = red[0], bw = pb.laneSkill * pb.macroSkill, rw = pr.laneSkill * pr.macroSkill, d = bw >= rw ? 1 : -1, who = d > 0 ? pb : pr
          blue.forEach((p) => (p.gold += 5 * d)); red.forEach((p) => (p.gold -= 5 * d))
          if (!fz.said) { fz.said = true; push({ t: now, type: 'fight', side: who.side, x: BASE[who.side][0], y: BASE[who.side][1], rare: 'freeze', killer: who.idx, text: `🧊 ${nm(who)}, 웨이브를 얼려 상대 CS를 말린다` }) }
        }
      }
    }

    for (const p of parts) p.conf += (p.confBase - p.conf) * 0.02 // confidence drifts back to its baseline
    const nEvents = rng.chance((m < 4 ? 0.012 : m < 10 ? 0.034 : m < 20 ? 0.04 : 0.033) * TEMPO.evRate) ? 1 : 0
    for (let k = 0; k < nEvents && !winner; k++) event(now + rng.range(0, 8))
    // planned objective check every tick once up
    if (!winner && objectiveAvailable(now) && rng.chance((m < 9 ? 0.09 : 0.22) * cfx('objective'))) contestObjective(now + rng.range(0, 6))
    const tempo = (at: number) => clamp(1 + TEMPO.tempoK * (((comp.blue.phase.early + comp.red.phase.early) - (comp.blue.phase.late + comp.red.phase.late)) / 2) * (at < 1800 ? 1 : -0.5), 0.85, 1.15) // early comps push earlier, scaling comps later
    const pushing = inhibIsDown('blue', now) || inhibIsDown('red', now) || (!!baronBuff && now < baronBuff.until)
    if (!winner && m > 14 && rng.chance((TEMPO.sgBase + (pushing ? 0.11 : 0) + clamp(Math.abs(goldLead('blue')) * TEMPO.sgLead, 0, 0.1)) * cfx('siege') * tempo(now))) siege(now + rng.range(0, 8))
    if (!winner && m > 9 && rng.chance((m < 22 ? 0.12 : 0.1) * TEMPO.prRate)) pressure(now + rng.range(0, 8))
  }

  function event(now: number) {
    const m = now / 60
    // a team far ahead with low-mental players sometimes forces a bad fight; late game also opens backdoor attempts
    const gB0 = teamGold('blue'), gR0 = teamGold('red')
    const lead: Side = gB0 >= gR0 ? 'blue' : 'red'
    const leadMental = side$(lead).reduce((a, p) => a + p.mental, 0) / 5
    const w = {
      solo: m < 14 ? 0.8 : 0.15,
      gank: (m >= 3.2 && m < 22 ? 1.4 : 0.2) * cfx('gank'),
      skirmish: m >= 6 ? 1.0 : 0.2,
      fight: m >= 11 ? (0.8 + 0.12 * Math.min(10, (comp.blue.traits.engage + comp.red.traits.engage) / 2)) * cfx('fight') : 0,
      split: m >= 12 ? 0.35 * ((comp.blue.traits.splitPush + comp.red.traits.splitPush) / 8) * cfx('split') : 0,
      pickoff: m >= 5 ? 0.45 * ((comp.blue.traits.pick + comp.red.traits.pick) / 8) : 0,
      throwFight: m >= 16 && Math.max(gB0, gR0) > Math.min(gB0, gR0) * 1.1 ? 1.0 * clamp(1 + (68 - leadMental) / 25, 0.4, 2.2) * clamp(1 + (60 - side$(lead).reduce((x, p) => x + p.consistency, 0) / 5) / 80, 0.7, 1.4) : 0,
      backdoor: m >= 22 ? 0.9 * ((comp.blue.traits.splitPush + comp.red.traits.splitPush) / 10) * cfx('split') : 0,
    }
    const entries = Object.entries(w) as [keyof typeof w, number][]
    let r = rng.next() * entries.reduce((a, [, v]) => a + v, 0), kind = entries[0][0]
    for (const [k, v] of entries) { r -= v; if (r <= 0) { kind = k; break } }

    if (kind === 'solo') {
      const l = rng.pick(LANES)
      const { blue, red, adv } = laneAdv(l, now)
      if (!blue.length || !red.length) return
      const pAct = 0.2 + Math.abs(adv) * 1.2 + (blue.concat(red).reduce((a, p) => a + p.aggression, 0) / (blue.length + red.length)) / 300
      if (!rng.chance(pAct)) return
      const bs = l === 'BOT' ? blue : [rng.pick(blue)], rs = l === 'BOT' ? red : [rng.pick(red)]
      const pos = lanePos(l, mover.wave(l))
      // rare: Ignite makes a lane duel a little more lethal
      for (const p of [...bs, ...rs]) if (p.ignite) addMod(p, 1.04)
      const f = resolveFight(bs, rs, 'skirmish', pos, now, l)
      if (f && f.deathsL.length === 1 && bs.length === 1 && rs.length === 1) {
        const v = f.deathsL[0], k = f.winner === 'blue' ? bs[0] : rs[0]
        if (v.temper >= 55 && rare.chance(RARE.rematch * clamp(v.temper / 60, 0.5, 1.5) * clamp(v.prop.solo, 0.7, 1.3))) revenge.push({ at: now + rare.range(60, 110), a: k, b: v, lane: l })
      }
      if (f && m > 10 && f.deathsL.length && rng.chance(0.15)) takeTower(f.winner, l, now + 6)
      return
    }
    if (kind === 'gank') {
      const jb = alive('blue', now).find((p) => p.role === 'JGL'), jr = alive('red', now).find((p) => p.role === 'JGL')
      const gankers = [jb, jr].filter(Boolean) as P[]
      if (!gankers.length) return
      // rare: the mid laner roams to a side lane instead of the jungler coming (aggressive, roam-minded mids; own stream decides)
      const mids = alive('blue', now).concat(alive('red', now)).filter((p) => p.role === 'MID')
      const roamer = mids.length && rare.chance(0.12) ? rare.pick(mids) : null
      const g = roamer ?? (gankers.length > 1 ? (() => { const gw = gankers.map((p) => 0.4 + comp[p.side].phase.early / 8 + comp[p.side].traits.pick / 12); let u = rng.next() * gw.reduce((a, b) => a + b, 0); for (let i = 0; i < gankers.length; i++) { u -= gw[i]; if (u <= 0) return gankers[i] } return gankers[0] })() : gankers[0])
      // prefer lanes the jungler's laner is winning or losing badly
      // the jungler goes where a gank pays: a lane his laner is winning (kill pressure) or one that is losing badly (help), not a random lane
      const l: Lane = roamer ? (rare.chance(0.5) ? 'TOP' : 'BOT') : (() => {
        const lw = LANES.map((ln) => { const a = laneAdv(ln, now).adv * (g.side === 'blue' ? 1 : -1); return 0.6 + 2 * Math.max(0, a) + Math.max(0, -a) })
        let u = rng.next() * lw.reduce((x, y) => x + y, 0)
        for (let i = 0; i < LANES.length; i++) { u -= lw[i]; if (u <= 0) return LANES[i] }
        return LANES[0]
      })()
      const { blue, red } = laneAdv(l, now)
      const mine = (g.side === 'blue' ? blue : red), theirs = (g.side === 'blue' ? red : blue)
      if (!mine.length && l !== 'MID') return
      if (!theirs.length) return
      const att = [g, ...mine.slice(0, 2)].filter((p, i, a) => a.indexOf(p) === i)
      const jDef = (g.side === 'blue' ? jr : jb)
      const def = jDef && rng.chance(0.25) ? [...theirs, jDef] : theirs
      const pos = lanePos(l, mover.wave(l))
      // the jungler has to be able to walk there: too far away and there is no gank
      const ready = mover.lastT + mover.eta(g.idx, pos)
      if (ready > now + 25) return
      const when = Math.max(now, ready - 2)
      // lane already shoved into the victim's tower: it is a dive
      const dive = m > 5 && (g.side === 'blue' ? lanePush[laneIdx(l)] > 0.35 : lanePush[laneIdx(l)] < -0.35)
      // rare: a dive that backfires (the defenders' mechanics against the diver's aggression; an exhaust helps them)
      let backfire = false
      if (dive) {
        const dm = theirs.reduce((a, p) => a + p.mech, 0) / Math.max(1, theirs.length)
        if (rare.chance(RARE.diveBack * clamp(1 + (dm - g.aggression) / 50, 0.3, 2) * (theirs.some((p) => p.exhaust) ? 1.3 : 1))) { backfire = true; for (const p of att) addMod(p, 0.8) }
      }
      const f = resolveFight(g.side === 'blue' ? att : def, g.side === 'blue' ? def : att, 'gank', pos, when, l, dive ? 'dive' : undefined)
      if (f && backfire && f.winner !== g.side) push({ t: when + 4, type: 'fight', side: f.winner, x: pos[0], y: pos[1], rare: 'dive', big: true, text: `🔄 다이브 역관광! ${nm(g)}의 진입이 막힌다` })
      if (f && roamer && f.winner === g.side) push({ t: when + 4, type: 'fight', side: g.side, x: pos[0], y: pos[1], rare: 'roam', killer: g.idx, text: `🏃 ${nm(g)}, 로밍으로 ${l === 'TOP' ? '탑' : '바텀'} 킬` })
      if (f && f.winner === g.side && m > 10 && rng.chance(0.15)) takeTower(g.side, l, when + 6, g)
      return
    }
    if (kind === 'skirmish') {
      const n = rng.int(2, 4)
      const aB = alive('blue', now), aR = alive('red', now)
      if (aB.length < 2 || aR.length < 2) return
      const l = rng.pick(LANES)
      const site = lanePos(l, mover.wave(l))
      const sel = (a: P[]) => [...a].sort((x, y) => mover.eta(x.idx, site) - mover.eta(y.idx, site)).slice(0, Math.min(n, a.length))
      const sb = sel(aB), sr = sel(aR)
      const ready = mover.lastT + Math.max(...[...sb, ...sr].map((p) => mover.eta(p.idx, site)))
      if (ready > now + 30) return
      const when = Math.max(now, ready - 2)
      const f = resolveFight(sb, sr, 'skirmish', jitter(site, 0.02), when, l)
      if (f && f.deathsL.length >= 2) convert(f.winner, f, l, when + 8)
      return
    }
    if (kind === 'fight') {
      const aB = alive('blue', now), aR = alive('red', now)
      if (aB.length < 3 || aR.length < 3) return
      const obj = objectiveAvailable(now)
      const l = bestLane(rng.chance((comp.blue.traits.engage + 2) / (comp.blue.traits.engage + comp.red.traits.engage + 4)) ? 'blue' : 'red')
      const site = obj ? (obj === 'dragon' || obj === 'elder' ? OBJ_POS.dragon : OBJ_POS.baron) : lanePos(l, mover.wave(l))
      const reach = (ps: P[]) => ps.filter((p) => mover.eta(p.idx, site) <= 32)
      const rb = reach(aB), rr = reach(aR)
      // Teleport users who cannot walk there in time teleport in (to an allied minion, ward or turret near the fight), but only if the Teleport is ready
      const joiners = [...aB.filter((p) => !rb.includes(p)), ...aR.filter((p) => !rr.includes(p))].filter((p) => p.tp && m >= 4 && now >= p.tpReadyAt
        && rare.chance(TP.joinP * clamp(0.6 + p.macro / 100, 0.6, 1.4) * (p.role === 'TOP' ? 1 : 0.6)))
      const gb = [...rb, ...joiners.filter((p) => p.side === 'blue')], gr = [...rr, ...joiners.filter((p) => p.side === 'red')]
      if (gb.length < 3 || gr.length < 3) return
      const ready = mover.lastT + Math.max(0, ...[...rb, ...rr].map((p) => mover.eta(p.idx, site)))
      const tpWait = Math.max(0, ...joiners.map((p) => tpTime(p, site, now) + 0.5))
      const when = Math.max(now, ready - 3, now + tpWait)
      for (const p of joiners) {
        const dur = tpTime(p, site, when)
        tpUse(p, mover.pos(p.idx), landing(site), when - dur, `🌀 ${nm(p)}, 텔레포트로 ${objectiveAvailable(now) ? '오브젝트 한타' : '한타'}에 합류`, 'tp')
        addMod(p, 1.05) // arriving from out of sight
      }
      const f = resolveFight(gb, gr, 'teamfight', jitter(site, 0.02), when, l)
      if (f) convert(f.winner, f, l, when + 10)
      return
    }
    if (kind === 'split') {
      // best split-pusher among both sides pushes a lane; opponents may rotate to stop it
      const cand = parts.filter((p) => p.respawnAt <= now).sort((a, b) => b.splitPush * b.laneSkill - a.splitPush * a.laneSkill)[0]
      if (!cand) return
      const l: Lane = cand.role === 'TOP' ? 'TOP' : rng.pick(LANES)
      const ops = alive(other(cand.side), now)
      if (ops.length >= 2 && m >= 20 && rare.chance(RARE.catchP * clamp(1 + (cand.aggression - 60) / 60 - (cand.macro - 60) / 80, 0.4, 2) * (cand.ghost ? 0.5 : 1))) {
        // rare: the split pusher is caught on the side lane by two players
        const ds = [rare.pick(ops)]; ds.push(rare.pick(ops.filter((p) => p !== ds[0])))
        const pos = lanePos(l, 0.5 + 0.3 * (cand.side === 'blue' ? 1 : -1))
        const f = resolveFight(cand.side === 'blue' ? [cand] : ds, cand.side === 'blue' ? ds : [cand], 'skirmish', pos, now, l)
        if (f && f.winner !== cand.side) push({ t: now + 4, type: 'fight', side: f.winner, x: pos[0], y: pos[1], rare: 'catch', big: true, killer: cand.idx, text: `🪤 ${nm(cand)}, 사이드 라인에서 잘린다` })
        return
      }
      const splitComp = comp[cand.side].type === 'split'
      if (rng.chance(splitComp ? 0.45 : 0.55) && ops.length >= 1) {
        const defenders = [rng.pick(ops)]
        if (rng.chance(0.4) && ops.length > 1) defenders.push(rng.pick(ops.filter((p) => p !== defenders[0])))
        const pos = lanePos(l, 0.5 + 0.3 * (cand.side === 'blue' ? 1 : -1))
        const f = resolveFight(cand.side === 'blue' ? [cand] : defenders, cand.side === 'blue' ? defenders : [cand], 'skirmish', pos, now, l)
        if (f && f.winner === cand.side && rng.chance(splitComp ? 0.62 : 0.5)) takeTower(cand.side, l, now + 5, cand)
      } else takeTower(cand.side, l, now + 10, cand)
      return
    }
    if (kind === 'pickoff') {
      // a pick comp catches the player who is furthest from his team: 2-3 of them arrive from the fog
      const side: Side = rng.chance((comp.blue.traits.pick ** 2 + 1) / (comp.blue.traits.pick ** 2 + comp.red.traits.pick ** 2 + 2)) ? 'blue' : 'red'
      const foes = alive(other(side), now), mine = alive(side, now)
      if (foes.length < 3 || mine.length < 3) return
      const cx = foes.reduce((a, p) => a + mover.pos(p.idx)[0], 0) / foes.length, cy = foes.reduce((a, p) => a + mover.pos(p.idx)[1], 0) / foes.length
      const off = (p: P) => Math.hypot(mover.pos(p.idx)[0] - cx, mover.pos(p.idx)[1] - cy)
      const victim = [...foes].sort((a, b) => off(b) - off(a))[0]
      if (off(victim) < 0.12) return // they are together: nothing to catch
      const spot = mover.pos(victim.idx)
      const att = [...mine].sort((a, b) => mover.eta(a.idx, spot) - mover.eta(b.idx, spot)).slice(0, rng.int(2, 3))
      const ready = mover.lastT + Math.max(...att.map((p) => mover.eta(p.idx, spot)))
      if (ready > now + 20) return
      const when = Math.max(now, ready - 2)
      const f = resolveFight(side === 'blue' ? att : [victim], side === 'blue' ? [victim] : att, 'gank', jitter(spot, 0.01), when)
      if (f && f.winner === side) convert(side, f, undefined, when + 8)
      return
    }
    if (kind === 'throwFight') {
      // the leader sends only 2-3 players into a fight the whole losing team is ready for
      const trail = other(lead)
      const aL = alive(lead, now), aT = alive(trail, now)
      if (aL.length < 3 || aT.length < 3) return
      const sub = [...aL].sort(() => rng.next() - 0.5).slice(0, rng.int(2, 3))
      const l = bestLane(lead)
      const site = lanePos(l, clamp(0.5 + 0.22 * lanePush[laneIdx(l)], 0.1, 0.9))
      const f = resolveFight(lead === 'blue' ? sub : aT, lead === 'blue' ? aT : sub, 'skirmish', jitter(site, 0.04), now, l)
      if (f && f.winner === trail) {
        push({ t: now + 6, type: 'fight', side: trail, x: site[0], y: site[1], big: true, text: `${teamName(lead)}의 무리한 교전! ${teamName(trail)} 역전의 발판` })
        convert(trail, f, l, now + 10)
      }
      return
    }
    if (kind === 'backdoor') {
      // the best split-pusher slips into the enemy base while the others are busy; macro decides whether the enemy reacts in time
      const cand = parts.filter((p) => p.respawnAt <= now).sort((a, b) => b.splitPush * b.laneSkill - a.splitPush * a.laneSkill)[0]
      if (!cand || cand.splitPush < 3) return
      const def = other(cand.side), dAlive = alive(def, now)
      const l = bestLane(cand.side)
      const defMacro = dAlive.reduce((a, p) => a + p.macro, 0) / Math.max(1, dAlive.length)
      const pOk = clamp(0.3 + (cand.macro - defMacro) / 100 + (dAlive.length < 4 ? 0.15 : 0), 0.1, 0.65)
      if (rng.chance(pOk)) {
        push({ t: now + 4, type: 'fight', side: cand.side, x: BASE[def][0], y: BASE[def][1], big: true, text: `${teamName(cand.side)} ${nm(cand)}의 백도어!` })
        takeTower(cand.side, l, now + 8, cand)
        if (!winner) tryNexus(cand.side, now + 12, 5 - dAlive.length)
      } else if (dAlive.length >= 2) {
        const guards = [...dAlive].sort(() => rng.next() - 0.5).slice(0, 2)
        const pos = towerPos(def, l, Math.min(2, towerDown[def][laneIdx(l)]))
        resolveFight(cand.side === 'blue' ? [cand] : guards, cand.side === 'blue' ? guards : [cand], 'skirmish', pos, now, l)
      }
    }
  }

  /** A side with the lead takes structures without a full fight (wave pressure, split push, enemy rotating late). */
  function pressure(now: number) {
    const gB = teamGold('blue'), gR = teamGold('red')
    const att: Side = rng.chance(1 / (1 + Math.exp(-TEMPO.prGain * (Math.log(gB / gR) + 0.9 * Math.log(side$('blue').reduce((a, q) => a + q.macroSkill, 0) / side$('red').reduce((a, q) => a + q.macroSkill, 0)))))) ? 'blue' : 'red'
    const aA = alive(att, now)
    if (aA.length < 2) return
    const l = bestLane(att, now)
    const defenders = alive(other(att), now)
    // free structures come to the side with the edge, and mostly while the defenders are not all back: a team set up to defend stops the wave
    const setUp = defenders.length >= 4 ? 0.12 : defenders.length === 3 ? 0.45 : 0.85
    if (!rng.chance(setUp * clamp(TEMPO.prBase + TEMPO.prEdge * goldLead(att), 0.2, 1))) return
    const tier = towerDown[other(att)][laneIdx(l)]
    if ((tier >= 1 && now < 900) || (tier >= 2 && now < 1020)) return // inner towers do not fall to wave pressure early
    takeTower(att, l, now + 4, rng.pick(aA))
    if (!winner && defenders.length <= 2) tryNexus(att, now + 8, 5 - defenders.length)
  }

  function siege(now: number) {
    // The side with the stronger current state (and any buff) pushes into the enemy's base.
    const sB = side$('blue').reduce((a, p) => a + strength(p, now, 'fight'), 0) * buff('blue', now)
    const sR = side$('red').reduce((a, p) => a + strength(p, now, 'fight'), 0) * buff('red', now)
    const att: Side = rng.chance(1 / (1 + Math.exp(-(4.5 * Math.log(sB / sR) + TEMPO.sgGold * goldLead('blue'))))) ? 'blue' : 'red'
    const aA = alive(att, now), aD = alive(other(att), now)
    if (aA.length < 3) return
    const l = bestLane(att, now)
    const defTier = towerDown[other(att)][laneIdx(l)]
    const pos = defTier >= 3 ? BASE[other(att)] : towerPos(other(att), l, Math.min(2, defTier))
    if (aD.length >= 3 || (aD.length === 2 && rng.chance(0.7))) { // defenders in place: a fight; otherwise the structure falls without one
      const f = resolveFight(att === 'blue' ? aA : aD, att === 'blue' ? aD : aA, 'siege', jitter(pos, 0.03), now, l)
      if (f && f.winner === att) convert(att, f, l, now + 10)
    } else {
      takeTower(att, l, now + 6, rng.pick(aA))
      if (!winner && aD.length <= 2) tryNexus(att, now + 8, 5 - aD.length)
    }
  }

  // ---- positions for a frame: walking champions (see movement.ts), presentation only ----
  const mover = createMovement({
    parts, events, lanePush, towerDown, lastCamp, routePtr,
    objective: (at) => objectiveAvailable(at),
    compType: (sd) => comp[sd].type,
    ahead: (sd) => teamGold(sd) >= teamGold(other(sd)) * 0.98,
  })

  function snapshot(now: number) {
    const mv = mover.advance(now)
    const pos = mv.pos
    parts.forEach((p, i) => (p.pos = pos[i]))
    frames.push({
      t: now,
      pos: pos.map((p) => [...p] as XY), track: mv.track, alive: parts.map((p) => !(p.deathAt <= now && now < p.respawnAt)),
      gold: parts.map((p) => Math.round(p.gold)), level: parts.map(level), kills: parts.map((p) => p.kills),
      deaths: parts.map((p) => p.deaths), assists: parts.map((p) => p.assists), cs: parts.map((p) => Math.round(p.cs)),
      dmg: parts.map((p) => Math.round(p.dmgDealt)),
      teamGold: [Math.round(teamGold('blue')), Math.round(teamGold('red'))],
      teamKills: [cnt.kills.blue, cnt.kills.red], towers: [cnt.towers.blue, cnt.towers.red],
      dragons: [cnt.dragons.blue, cnt.dragons.red], barons: [cnt.barons.blue, cnt.barons.red],
      grubs: [cnt.grubs.blue, cnt.grubs.red], heralds: [cnt.heralds.blue, cnt.heralds.red], plates: [cnt.plates.blue, cnt.plates.red],
      towerDown: { blue: [...towerDown.blue], red: [...towerDown.red] },
      items: parts.map((p) => [...p.items]), campUp: [...campUp], respawnAt: parts.map((p) => Math.round(p.respawnAt)), deadFrom: parts.map((p) => Math.ceil(p.deathAt * 10) / 10), waves: mover.waveState(),
    })
  }

  // ---- main loop ----
  snapshot(0)
  while (!winner && t < MAX_T) {
    t += dt
    tick(t)
    snapshot(t)
  }
  if (!winner) {
    // hard cap: side with more gold takes the nexus
    winner = teamGold('blue') >= teamGold('red') ? 'blue' : 'red'
    push({ t, type: 'nexus', side: winner, x: BASE[other(winner)][0], y: BASE[other(winner)][1], big: true, text: `${teamName(winner)}, 넥서스 파괴! 승리` })
  }
  const endT = Math.max(t, events.filter((e) => e.type === 'nexus').map((e) => e.t)[0] ?? t)
  events.sort((a, b) => a.t - b.t)
  if (endT > frames[frames.length - 1].t) { t = endT; snapshot(endT) }

  // ---- results ----
  const teamKillsTot = { blue: Math.max(1, cnt.kills.blue), red: Math.max(1, cnt.kills.red) }
  const teamDmg = { blue: Math.max(1, side$('blue').reduce((a, p) => a + p.dmgDealt, 0)), red: Math.max(1, side$('red').reduce((a, p) => a + p.dmgDealt, 0)) }
  const tg = { blue: teamGold('blue'), red: teamGold('red') }
  const results: PartResult[] = parts.map((p) => {
    const kp = (p.kills + p.assists) / teamKillsTot[p.side]
    const dmgShare = p.dmgDealt / teamDmg[p.side]
    const kda = (p.kills * 1.0 + p.assists * 0.6) / Math.max(1, p.deaths)
    const score = kda * 1.2 + kp * 3 + dmgShare * 6 + (winner === p.side ? 2.5 : 0) + p.vision * 0.01
    return {
      idx: p.idx, side: p.side, role: p.role, playerId: p.playerId, ign: p.ign, champId: p.champId, items: [...p.items], spells: [p.spells[0], p.spells[1]], quirk: p.quirk ?? undefined, confidence: Math.round(p.confBase * 100) / 100, style: styles[p.playerId],
      kills: p.kills, deaths: p.deaths, assists: p.assists, cs: Math.round(p.cs), gold: Math.round(p.gold), level: level(p),
      dmgDealt: Math.round(p.dmgDealt), dmgTaken: Math.round(p.dmgTaken), vision: Math.round(p.vision),
      killParticipation: kp, dmgShare, goldShare: p.gold / tg[p.side], score,
    }
  })
  const winners = results.filter((r) => r.side === winner)
  const mvp = winners.sort((a, b) => b.score - a.score)[0].idx

  return {
    winner, duration: t, seed: setup.seed, patchId: patch.id,
    blueTeamId: setup.blue.teamId, redTeamId: setup.red.teamId,
    frames, events, parts: results, mvp, dragonTypes: dragonLog, dragonBy, recalls: mover.recalls, wards: mover.wards, dragonOrder: [...dragonKinds], comp, plans, styles,
  }
}
