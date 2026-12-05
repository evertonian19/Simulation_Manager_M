// Rare situations of a game (tilt, clutch, steals, invades ...): constants, per-player propensities and the labels shown after the game.
// Every case draws from its own random stream in matchSim, so the main sequence (and with it the calibrated averages) only changes where a case actually fires.
import { PLAYERS } from '../data'
import type { Player, Pos } from '../types'
import { personalityOf, type Personality } from './psyche'

/** Probabilities are per game (or per fight / event where stated); effects are bounded and mostly paired (a clutch is matched by a choke), so averages hold. */
export const RARE = {
  awake: 0.03, // comfort pick: the player has a day where it all clicks (+6% form) ...
  slump: 0.03, // ... or one where nothing works (-6%), more often with low consistency
  formFx: 0.06,
  tiltBase: 0.035, // after two deaths within 4 minutes, scaled by temper and (1 - resilience)
  tiltFx: 0.965, // strength multiplier while tilted (4 minutes)
  tiltVictim: 1.4, // ... and how much more likely he is to be the one who dies
  clutch: 0.035, choke: 0.035, clutchFx: 0.08, // elder / baron / nexus fights: per player
  stealBase: 0.07, stealMin: 0.03, stealMax: 0.12, // smite duel: chance that the defender takes the objective despite losing the fight
  bThrow: 0.35, // the leader starts baron into a fight it should not take (scaled by low mental / consistency)
  diveBack: 0.3, // a dive that backfires (defender's mechanics against the diver's aggression)
  visionPick: 0.03, // support / jungler vision picks a player off before an objective (5v4)
  catchP: 0.8, // a split pusher is caught on the side lane
  counterJg: 0.35, // counter-jungle while the enemy jungler is dead or far away
  invade: 0.02, // level-1 invade
  flashWaste: 0.003, // per player and fight: a Flash burned in the wrong direction (more with low mental)
  wardCaught: 0.45, // per game: a support caught alone placing vision
  overextend: 1.1, // per game: a laner shoved too far and caught by the jungler
  scuttle: 0.14, // both junglers contest the first scuttle crab (before the aggression scale)
  outplay: 0.08, // a player of the losing side outplays the fight (mechanics >= 85)
  lastStand: 0.3, // defenders turn a failed nexus attempt into a counter-push
  rematch: 0.25, // a solo-killed hot-head goes back for revenge
  freeze: 0.05, // wave freeze / mismanaged wave in a lane
}

export type RareKind =
  | 'awake' | 'slump' | 'tilt' | 'clutch' | 'choke' | 'smite' | 'throw' | 'dive' | 'vision' | 'catch' | 'counterjg' | 'invade' | 'outplay' | 'laststand' | 'revenge' | 'freeze' | 'tp'
  | 'firstblood' | 'multikill' | 'shutdown' | 'roam' | 'scuttle' | 'flash' | 'ward' | 'overextend'
export const RARE_LABEL: Record<RareKind, { icon: string; name: string }> = {
  awake: { icon: '🔥', name: '시그니처 각성' }, slump: { icon: '🥶', name: '컨디션 난조' }, tilt: { icon: '💢', name: '멘탈 흔들림' }, clutch: { icon: '🧊', name: '클러치' },
  choke: { icon: '😰', name: '긴장' }, smite: { icon: '🎯', name: '강타 싸움' }, throw: { icon: '🐍', name: '바론 스로우' }, dive: { icon: '🔄', name: '다이브 역관광' },
  vision: { icon: '👁', name: '시야 픽' }, catch: { icon: '🪤', name: '사이드 잘림' }, counterjg: { icon: '🦊', name: '카정' }, scuttle: { icon: '🦀', name: '스커틀 싸움' }, flash: { icon: '💨', name: '플래시 실수' }, ward: { icon: '🪤', name: '와드 설치 중 잘림' }, overextend: { icon: '🏃', name: '라인 오버 푸시' }, invade: { icon: '⚔️', name: '레벨1 인베이드' },
  outplay: { icon: '✨', name: '슈퍼플레이' }, laststand: { icon: '🛡', name: '넥서스 앞 역전' }, revenge: { icon: '😤', name: '복수전' }, freeze: { icon: '🧊', name: '웨이브 관리' },
  tp: { icon: '🌀', name: '텔레포트 합류' }, firstblood: { icon: '🩸', name: '퍼스트 블러드' }, multikill: { icon: '💥', name: '멀티킬' }, shutdown: { icon: '💰', name: '셧다운' }, roam: { icon: '🏃', name: '미드 로밍' },
}

// ---- propensities from the player's real stats (Player.stats), as a multiplier around 1 for his role ----
type StatKey = 'solo' | 'fb' | 'fbVictim'
let ROLE_MEAN: Record<string, Record<StatKey, number>> | null = null
function roleMeans() {
  if (ROLE_MEAN) return ROLE_MEAN
  const out: Record<string, Record<StatKey, number>> = {}
  for (const role of ['TOP', 'JGL', 'MID', 'ADC', 'SUP']) {
    const xs = PLAYERS.filter((p) => p.role === role && p.stats && p.stats.games >= 15)
    const m = (k: StatKey) => xs.reduce((a, p) => a + (p.stats![k] || 0), 0) / Math.max(1, xs.length)
    out[role] = { solo: m('solo'), fb: m('fb'), fbVictim: m('fbVictim') }
  }
  return (ROLE_MEAN = out)
}
export interface Propensity { solo: number; fb: number; fbVictim: number }
export function propensity(p: Pick<Player, 'role' | 'stats'>): Propensity {
  const st = p.stats
  if (!st || st.games < 15) return { solo: 1, fb: 1, fbVictim: 1 }
  const m = roleMeans()[p.role]
  const r = (k: StatKey) => (m[k] > 0 ? Math.min(2, Math.max(0.5, (st[k] || 0) / m[k])) : 1)
  return { solo: r('solo'), fb: r('fb'), fbVictim: r('fbVictim') }
}

/** Personality plus the measured behaviour traits that rare situations use. */
export function behaviourOf(p: Pick<Player, 'ign' | 'attrs' | 'traitBias'>): Personality { return personalityOf(p) }
export type { Pos }

/**
 * Teleport as it plays on Summoner's Rift (LoL wiki, "Teleport" / "Unleashed Teleport", checked for patch 26.x):
 * 300 s cooldown, 3 s channel, then a 0.5-5 s dash to an allied turret, minion or ward; the cooldown starts when the dash ends.
 * At 10:00 it becomes Unleashed Teleport (cooldown 330 s at level 1 down to 240 s at level 18, dash 0.5-4 s, a 2 s cooldown right after the upgrade).
 */
export const TP = {
  channel: 3, cd: 300, unleashedAt: 600, afterUpgrade: 2,
  unleashedCd: (level: number) => 330 - (90 * (Math.max(1, Math.min(18, level)) - 1)) / 17,
  /** dash seconds for a straight distance on the unit map (the map diagonal is about 1.4) */
  dash: (dist: number, unleashed: boolean) => 0.5 + Math.min(1, dist / 1.4) * (unleashed ? 3.5 : 4.5),
  joinP: 0.5, // chance that a ready Teleport user who cannot walk to a group fight in time teleports in
  backP: 0.85, // chance that a ready top or mid laner teleports back to lane after recalling instead of walking
}

/** Turret plates (gone at 14:00): a lane pushed into the enemy outer tower takes them one by one; the laner who breaks one gets the gold. */
export const PLATE = { each: 5, gold: 160, until: 840, from: 180, rate: 0.02 }
