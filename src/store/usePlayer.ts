import { ANY_PLAYER_BY_ID } from '../data'
import type { Player } from '../types'
import { useGame } from './gameStore'

/** Any player in the game: first team, academy or a prospect signed during this save. */
export function usePlayer(id: string | null | undefined): Player | undefined {
  const rookies = useGame((s) => s.rookies)
  if (!id) return undefined
  return ANY_PLAYER_BY_ID[id] ?? rookies.find((r) => r.id === id)
}
