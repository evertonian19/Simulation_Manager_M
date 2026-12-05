// How much do player attributes decide a game? Plays teams against each other with a symmetric attribute gap (+g for one side, -g for the other)
// and reports the win rate of the stronger side. Used by `npm run calibrate-skill` and tests/balance.test.ts.
import { PLAYERS } from '../src/data'
import type { PlayerAttrs } from '../src/types'
import { playGame, roster } from '../tests/helpers'

const KEYS: (keyof PlayerAttrs)[] = ['laning', 'teamfight', 'macro', 'mechanics', 'mental', 'consistency', 'aggression']
const PAIRS: [string, string][] = [['T1', 'GEN'], ['HLE', 'KT'], ['DK', 'BNK'], ['NS', 'DRX']]
void PLAYERS

/** Win rate of the side that is `gap` points better (spread over the given attributes; half up for one side, half down for the other). */
export function strongWinRate(gap: number, keys: (keyof PlayerAttrs)[] = KEYS, games = 200, seed0 = 31000): number {
  const grow = (team: string, d: number) => Object.fromEntries(roster(team).map((p) => [p.id, Object.fromEntries(keys.map((k) => [k, d]))]))
  let wins = 0, n = 0
  for (let i = 0; i < games; i++) {
    const [a, b] = PAIRS[i % PAIRS.length], flip = Math.floor(i / PAIRS.length) % 2 === 1
    const strong = flip ? b : a, weak = flip ? a : b
    const blue = Math.floor(i / (PAIRS.length * 2)) % 2 === 0 ? strong : weak, red = blue === strong ? weak : strong
    const growth = { ...grow(strong, gap / 2), ...grow(weak, -gap / 2) } as Record<string, Partial<PlayerAttrs>>
    const r = playGame(blue, red, seed0 + i * 17, { growth })
    const winner = r.winner === 'blue' ? blue : red
    if (winner === strong) wins++
    n++
  }
  return wins / n
}
export { KEYS }
