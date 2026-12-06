import { banRate, presence } from '../ai/draftBrain'
import type { Player } from '../types'

export interface PickCard { fearless: string; pickRate: string; wins: number; losses: number; hasRecord: boolean; record: string }

/** The pick screen's panel for a locked champion: the pro pick+ban rate (fearless era), the pick rate alone, and this season's W - L of the lane's player on it. */
export function pickCard(player: Pick<Player, 'poolStats'> | undefined, champId: string): PickCard {
  const st = player?.poolStats?.[champId]
  const games = st?.games ?? 0, wins = st?.wins ?? 0
  const pct = (x: number) => `${(Math.round(x * 1000) / 10).toFixed(1)}%`
  return {
    fearless: pct(presence(champId)), pickRate: pct(Math.max(0, presence(champId) - banRate(champId))),
    wins, losses: Math.max(0, games - wins), hasRecord: games > 0,
    record: games > 0 ? `${wins}W - ${Math.max(0, games - wins)}L` : '기록 없음',
  }
}
