import { condArrow, condColor, condLabel, condOf, moraleLabel, readiness, type Cond } from '../engine/condition'
import { useGame } from '../store/gameStore'

/** Condition arrow + bar (+ morale text). Pass `cond` directly or a player id to read it from the store. */
export function CondMeter({ cond, playerId, compact = false, showMorale = false }: { cond?: Cond; playerId?: string; compact?: boolean; showMorale?: boolean }) {
  const map = useGame((s) => s.condition)
  const c = cond ?? condOf(map, playerId ?? '')
  const r = readiness(c), color = condColor(c)
  const tip = `컨디션 ${condLabel(c)} (${Math.round(r)}) · ${moraleLabel(c)}`
  if (compact) return <span title={tip} style={{ color, fontWeight: 700 }}>{condArrow(c)}</span>
  return (
    <span title={tip} className="inline-flex items-center gap-1.5 align-middle" style={{ minWidth: 92 }}>
      <span style={{ color, fontWeight: 700, width: 12 }}>{condArrow(c)}</span>
      <span className="relative h-1.5 w-14 overflow-hidden rounded-full bg-zinc-800">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${r}%`, background: color }} />
      </span>
      {showMorale && <span className="text-[10px] text-zinc-400">{moraleLabel(c)}</span>}
    </span>
  )
}
