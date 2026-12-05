import { useState } from 'react'
import { TEAM_BY_ID } from '../data'
import { COACH_ATTR_LABEL } from '../engine/rookies'
import type { Coach, CoachAttrs } from '../types'

export function CoachPhoto({ coach, size = 72 }: { coach: Coach; size?: number }) {
  const [failed, setFailed] = useState(false)
  const color = TEAM_BY_ID[coach.team]?.color ?? '#555'
  if (!failed && !coach.placeholder)
    return <img src={`/photos/${encodeURIComponent(coach.ign.toLowerCase())}.jpg`} alt={coach.ign} width={size} height={size} onError={() => setFailed(true)} className="rounded-full object-cover" style={{ width: size, height: size, objectPosition: 'center 20%', boxShadow: `0 0 0 2px ${color}` }} />
  return <div className="flex items-center justify-center rounded-full font-bold text-white" style={{ width: size, height: size, background: color, fontSize: size * 0.36 }}>{coach.placeholder ? '?' : coach.ign.slice(0, 2)}</div>
}

const titleKo = (t: string) => (t === 'Interim Head Coach' ? '감독 대행' : '감독')

/** The head coach: photo, name and the five coaching ratings (estimates). */
export function CoachCard({ coach, compact = false }: { coach: Coach; compact?: boolean }) {
  const team = TEAM_BY_ID[coach.team]
  const keys = Object.keys(COACH_ATTR_LABEL) as (keyof CoachAttrs)[]
  return (
    <div className="flex items-center gap-4">
      <CoachPhoto coach={coach} size={compact ? 56 : 80} />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] text-[#a09b8c]">{team?.name} · {titleKo(coach.title)}</p>
        <p className="text-lg font-black text-[#f0e6d2]">{coach.placeholder ? '감독 미정' : coach.ign} {coach.realName && !compact && <span className="text-xs font-normal text-[#a09b8c]">{coach.realName}</span>}</p>
        {!compact && (
          <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 sm:grid-cols-5">
            {keys.map((k) => (
              <div key={k} className="text-xs"><span className="text-[#a09b8c]">{COACH_ATTR_LABEL[k]}</span> <b className="text-[#c8aa6e]">{coach.attrs[k]}</b></div>
            ))}
          </div>
        )}
        {!compact && <p className="mt-1 text-[10px] text-[#785a28]">능력치는 재임 기간·팀 성적으로 계산한 추정치입니다.</p>}
      </div>
    </div>
  )
}
