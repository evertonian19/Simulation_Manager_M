import { useEffect } from 'react'
import { TEAM_BY_ID } from '../data'
import { TeamLogo } from './Portraits'
import '../styles/intro.css'

/** Total running time (ms). Click, Space, Enter or Escape skip it. */
export const INTRO_MS = 5200

/** A broadcast-style opening before the game: season title over a glowing horizon, the two teams slashing in, then shutters open onto the match. */
export function MatchIntro({ blue, red, year, stage, game, onDone }: { blue: string; red: string; year: number; stage: string; game: number; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, INTRO_MS)
    const key = (e: KeyboardEvent) => { if (['Escape', ' ', 'Enter'].includes(e.key)) onDone() }
    window.addEventListener('keydown', key)
    return () => { clearTimeout(t); window.removeEventListener('keydown', key) }
  }, [onDone])
  const b = TEAM_BY_ID[blue], r = TEAM_BY_ID[red]
  return (
    <div className="mi" onClick={onDone} role="presentation">
      <div className="mi-body">
      <div className="mi-sky" />
      <div className="mi-streaks">{Array.from({ length: 7 }, (_, i) => <i key={i} style={{ ['--i' as string]: i }} />)}</div>
      <div className="mi-horizon"><i /></div>
      <div className="mi-flare" />
      <div className="mi-title">
        <svg className="mi-emblem" viewBox="0 0 200 120" aria-hidden>
          <polygon points="6,8 118,52 96,78 78,60 62,36" fill="#f4f6ff" />
          <polygon points="194,8 82,52 104,78 122,60 138,36" fill="#f4f6ff" opacity="0.95" />
          <polygon points="100,70 118,112 100,100 82,112" fill="#f4f6ff" />
        </svg>
        <b className="mi-lck">LCK</b>
        <span className="mi-season">{Array.from(`${year} SEASON`).map((c, i) => <em key={i} style={{ ['--i' as string]: i }}>{c === ' ' ? ' ' : c}</em>)}</span>
        <small className="mi-stage">{stage}</small>
      </div>
      <div className="mi-teams">
        <div className="mi-team blue"><TeamLogo id={blue} size={170} /><b>{b?.name}</b></div>
        <div className="mi-vs"><span>VS</span><small>{game}세트</small></div>
        <div className="mi-team red"><TeamLogo id={red} size={170} /><b>{r?.name}</b></div>
      </div>
      <div className="mi-slash" />
      </div>
      <div className="mi-shutter top" /><div className="mi-shutter bottom" />
      <span className="mi-skip">클릭 / Space — 건너뛰기</span>
    </div>
  )
}
