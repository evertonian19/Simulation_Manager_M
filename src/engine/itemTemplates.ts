// Class-based template builds. Since builds.json (lol.ps standard builds) these are only the fallback: used for champions lol.ps has no data for,
// and for a champion played outside its main lane (lol.ps publishes one lane per champion).
import type { Champion, Pos } from '../types'

// ---- builds: purchase order, boots placed where pros usually buy them ----
const MARKSMAN = [
  [6672, 3006, 3031, 3046, 3036, 3026], // Kraken crit
  [3032, 3006, 3031, 3085, 3036, 3072],
  [6672, 3006, 3085, 3094, 3031, 3026], // on-hit / rapid fire
]
const MAGE = [
  [6655, 3020, 4645, 3089, 3157, 3135],
  [6653, 3020, 4628, 3089, 3157, 3135],
  [4629, 3020, 3089, 3157, 4645, 3102],
]
const AP_ASSASSIN = [[3100, 3020, 4645, 3089, 3157, 3135], [3152, 3020, 4645, 3089, 3157, 3135]]
const AD_ASSASSIN = [[3142, 3158, 6699, 6694, 3814, 3036], [6699, 3158, 3142, 3814, 6694, 3036]]
const BRUISER = [[3078, 3047, 3053, 6333, 3156, 3026], [3071, 3111, 3078, 3053, 6333, 3156], [6631, 3047, 3053, 6333, 3071, 3026]]
const AP_FIGHTER = [[6653, 3020, 4633, 3089, 3157, 3135], [4633, 3020, 3116, 3089, 3157, 3135]]
const TANK = [[3084, 3047, 6665, 3075, 3143, 3083], [3068, 3047, 6665, 3143, 2504, 3083], [2502, 3111, 3084, 3110, 3065, 3083]]
const ENCHANTER = [[6617, 3158, 3504, 6616, 3107, 3222], [2065, 3158, 6620, 3107, 3222, 6616]]
const ENGAGE_SUP = [[3190, 3047, 3050, 3109, 3107, 3143]]

// ---- off-meta builds: lower pick rate but seen in real pro games (sensible for the champion's class) ----
export const ALT: Record<string, number[][]> = {
  MARKSMAN: [[6673, 3006, 3031, 3046, 3026, 3036], [3094, 3006, 6672, 3031, 3026, 3036], [6672, 3111, 3031, 3085, 3036, 3026]],
  MAGE: [[3157, 3020, 6655, 3089, 3135, 3102], [4628, 3158, 4645, 3089, 3157, 3135], [6655, 3111, 3089, 3157, 3135, 3102]],
  AP_ASSASSIN: [[3152, 3158, 4645, 3089, 3157, 3102], [3100, 3020, 3157, 3089, 4645, 3135]],
  AD_ASSASSIN: [[6694, 3047, 3142, 6699, 3814, 3036], [3142, 3111, 6694, 3814, 6699, 3036]],
  BRUISER: [[3053, 3111, 3078, 6333, 3156, 3026], [6631, 3047, 3071, 3053, 3156, 3026]],
  AP_FIGHTER: [[3116, 3020, 6653, 3089, 3157, 3135]],
  TANK: [[3075, 3047, 3084, 6665, 3143, 3083], [3110, 3111, 3084, 6665, 3065, 3083]],
  ENCHANTER: [[3504, 3158, 6617, 3107, 3222, 6620], [6620, 3158, 3504, 6616, 3222, 3107]],
  ENGAGE_SUP: [[3050, 3111, 3190, 3109, 3143, 3107]],
}

export function classOf(ch: Champion, role: Pos): { main: number[][]; key: string } {
  const first = ch.tags[0], ap = ch.dmg === 'AP'
  const pick = (key: string, main: number[][]) => ({ key, main })
  if (role === 'SUP') return first === 'Tank' || ch.tags.includes('Tank') ? pick('ENGAGE_SUP', ENGAGE_SUP) : pick('ENCHANTER', ENCHANTER)
  if (first === 'Marksman') return ap ? pick('MAGE', MAGE) : pick('MARKSMAN', MARKSMAN)
  if (first === 'Mage') return ap || ch.dmg === 'MIXED' ? pick('MAGE', MAGE) : pick('MARKSMAN', MARKSMAN)
  if (first === 'Assassin') return ap ? pick('AP_ASSASSIN', AP_ASSASSIN) : pick('AD_ASSASSIN', AD_ASSASSIN)
  if (first === 'Fighter') return ap ? pick('AP_FIGHTER', AP_FIGHTER) : pick('BRUISER', BRUISER)
  if (first === 'Tank') return pick('TANK', TANK)
  return role === 'ADC' ? pick('MARKSMAN', MARKSMAN) : pick('BRUISER', BRUISER)
}


/** Starting items (Doran's, jungle pets, World Atlas), a potion and the trinket: bought with the 500 starting gold. */
export const STARTER_IDS = [1054, 1055, 1056, 1101, 1102, 1103, 3865, 2003, 3340]
export const TEMPLATE_IDS = [...new Set([MARKSMAN, MAGE, AP_ASSASSIN, AD_ASSASSIN, BRUISER, AP_FIGHTER, TANK, ENCHANTER, ENGAGE_SUP, ...Object.values(ALT), STARTER_IDS].flat(2))]
export { MARKSMAN, MAGE, AP_ASSASSIN, AD_ASSASSIN, BRUISER, AP_FIGHTER, TANK, ENCHANTER, ENGAGE_SUP }
