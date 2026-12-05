import { useState } from 'react'
import { CHAMP_BY_ID, TEAM_BY_ID } from '../data'
import { usePlayer } from '../store/usePlayer'

export function ChampIcon({ id, size = 40, dim = false, ring }: { id: string; size?: number; dim?: boolean; ring?: string }) {
  const c = CHAMP_BY_ID[id]
  if (!c) return <div style={{ width: size, height: size }} className="rounded bg-zinc-700" />
  return (
    <img
      src={c.icon} alt={c.name} title={c.name} width={size} height={size} loading="lazy"
      className={`rounded-md object-cover ${dim ? 'opacity-30 grayscale' : ''}`}
      style={{ width: size, height: size, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }}
    />
  )
}

/** Player photo from public/photos/<ign>.jpg (downloaded locally by `npm run fetch-photos`), else a team-colored avatar. */
export function PlayerAvatar({ playerId, size = 48 }: { playerId: string; size?: number }) {
  const p = usePlayer(playerId)
  const [failed, setFailed] = useState(false)
  const color = (p && TEAM_BY_ID[p.team]?.color) || '#555'
  if (!p) return null
  if (!failed)
    return (
      <img
        src={`/photos/${encodeURIComponent(p.ign.toLowerCase())}.jpg`} alt={p.ign} width={size} height={size}
        onError={() => setFailed(true)} className="rounded-full object-cover" style={{ width: size, height: size, objectPosition: 'center 20%', boxShadow: `0 0 0 2px ${color}` }}
      />
    )
  return (
    <div className="flex items-center justify-center rounded-full font-bold text-white" style={{ width: size, height: size, background: color, fontSize: size * 0.38 }}>
      {p.ign.slice(0, 2)}
    </div>
  )
}

/** Team logo from public/logos/<id>.png (`npm run fetch-logos` or manual), else the colored short-name badge. */
export function TeamBadge({ id, size = 28 }: { id: string; size?: number }) {
  const t = TEAM_BY_ID[id]
  const [failed, setFailed] = useState(false)
  if (!failed)
    return <img src={`/logos/${id}.png`} alt={t?.short} title={t?.name} width={size} height={size} onError={() => setFailed(true)} className="inline-block object-contain" style={{ width: size, height: size }} />
  return (
    <span className="inline-flex items-center justify-center rounded-md font-bold text-white" style={{ background: t?.color, width: size * 1.6, height: size, fontSize: size * 0.42 }}>
      {t?.short}
    </span>
  )
}

/** Large logo for stages and cards. */
export function TeamLogo({ id, size = 160 }: { id: string; size?: number }) {
  const t = TEAM_BY_ID[id]
  const [failed, setFailed] = useState(false)
  if (!failed)
    return <img src={`/logos/${id}.png`} alt={t?.name} width={size} height={size} onError={() => setFailed(true)} className="object-contain drop-shadow-[0_0_18px_rgba(0,0,0,0.6)]" style={{ width: size, height: size }} />
  return (
    <div className="flex items-center justify-center rounded-full font-black text-white" style={{ width: size, height: size, background: `radial-gradient(circle at 30% 25%, ${t?.color}, #000 130%)`, fontSize: size * 0.32, boxShadow: `0 0 28px ${t?.color}88` }}>
      {t?.short}
    </div>
  )
}

export const TIER_COLOR: Record<string, string> = { S: '#ef4444', A: '#f59e0b', B: '#3b82f6', C: '#71717a', D: '#52525b' }
export const TierBadge = ({ tier }: { tier: string }) => (
  <span className="rounded px-1 text-[10px] font-bold text-white" style={{ background: TIER_COLOR[tier] }}>{tier}</span>
)
