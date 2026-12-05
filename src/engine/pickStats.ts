import { banRate, presence } from '../ai/draftBrain'
import type { Player } from '../types'

/** The pick screen's stat lines for a locked champion: this season's record of the lane's player on it, and the pro pick/ban rates. */
export function pickStatLines(player: Pick<Player, 'poolStats'> | undefined, champId: string): { season: string; rates: string } {
  const st = player?.poolStats?.[champId]
  const season = st && st.games > 0 ? `시즌 ${st.wins}승 ${st.games - st.wins}패 ${Math.round((st.wins / st.games) * 100)}%` : '시즌 기록 없음'
  return { season, rates: `밴픽률 ${Math.round(presence(champId) * 100)}% · 밴 ${Math.round(banRate(champId) * 100)}%` }
}
