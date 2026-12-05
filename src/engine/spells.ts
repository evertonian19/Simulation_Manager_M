import type { Pos } from '../types'
import { DDRAGON_VERSION } from '../data'
import type { Rng } from './rng'

export type SpellId = 'Flash' | 'Teleport' | 'Ignite' | 'Smite' | 'Heal' | 'Barrier' | 'Exhaust' | 'Ghost' | 'Cleanse'
export const SPELLS: Record<SpellId, { key: string; name: string }> = {
  Flash: { key: 'SummonerFlash', name: '점멸' }, Teleport: { key: 'SummonerTeleport', name: '순간이동' }, Ignite: { key: 'SummonerDot', name: '점화' },
  Smite: { key: 'SummonerSmite', name: '강타' }, Heal: { key: 'SummonerHeal', name: '회복' }, Barrier: { key: 'SummonerBarrier', name: '방어막' },
  Exhaust: { key: 'SummonerExhaust', name: '탈진' }, Ghost: { key: 'SummonerHaste', name: '유체화' }, Cleanse: { key: 'SummonerBoost', name: '정화' },
}
export type SpellPair = [SpellId, SpellId]
export const spellIcon = (id: SpellId) => `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img/spell/${SPELLS[id].key}.png`

export const DEFAULT_SPELLS: Record<Pos, SpellPair> = {
  TOP: ['Flash', 'Teleport'], JGL: ['Flash', 'Smite'], MID: ['Flash', 'Ignite'], ADC: ['Flash', 'Heal'], SUP: ['Flash', 'Ignite'],
}
/** Less common but real combinations. */
export const ALT_SPELLS: Record<Pos, SpellPair[]> = {
  TOP: [['Flash', 'Ignite'], ['Ghost', 'Teleport'], ['Flash', 'Barrier']],
  JGL: [['Ghost', 'Smite']],
  MID: [['Flash', 'Teleport'], ['Flash', 'Exhaust'], ['Ghost', 'Ignite']],
  ADC: [['Flash', 'Cleanse'], ['Flash', 'Barrier'], ['Flash', 'Exhaust']],
  SUP: [['Flash', 'Exhaust'], ['Flash', 'Heal'], ['Flash', 'Barrier'], ['Flash', 'Cleanse']],
}
export const pickAltSpells = (role: Pos, rng: Rng): SpellPair => rng.pick(ALT_SPELLS[role])
export const spellsEqual = (a: SpellPair, b: SpellPair) => a[0] === b[0] && a[1] === b[1]
export const spellText = (s: SpellPair) => `${SPELLS[s[0]].name}·${SPELLS[s[1]].name}`
