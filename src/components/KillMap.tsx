import { useEffect, useMemo, useRef, useState } from 'react'
import { CHAMP_BY_ID, DDRAGON_VERSION } from '../data'
import { PHASES, filterKills, killPoints, type KillPoint, type Phase } from '../engine/killMap'
import type { MatchResult } from '../engine/matchSim'
import type { Side } from '../types'
import { fmtDur } from './ui'

const BLUE = '#3b9cff', RED = '#ff4d5e'
const MAP_URL = `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img/map/map11.png`
const SIZE = 480

/** After the game: kill density heat over the minimap plus one icon per kill; hover an icon for the kill log. */
export function KillMap({ result }: { result: MatchResult }) {
  const [side, setSide] = useState<Side | 'all'>('all')
  const [phase, setPhase] = useState<Phase>('all')
  const [hover, setHover] = useState<number | null>(null)
  const all = useMemo(() => killPoints(result), [result])
  const shown = useMemo(() => filterKills(all, side, phase), [all, side, phase])
  const heat = useRef<HTMLCanvasElement>(null)

  // gentle jitter so kills on the same spot don't hide each other (deterministic)
  const pos = useMemo(() => shown.map((k, i) => ({ x: k.x + Math.sin(i * 12.9898) * 0.012, y: k.y + Math.cos(i * 78.233) * 0.012 })), [shown])

  useEffect(() => {
    const cv = heat.current!, dpr = window.devicePixelRatio || 1
    cv.width = SIZE * dpr; cv.height = SIZE * dpr
    const ctx = cv.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, SIZE, SIZE)
    const col = side === 'blue' ? '59,156,255' : side === 'red' ? '255,77,94' : '255,170,40'
    ctx.globalCompositeOperation = 'lighter'
    shown.forEach((_, i) => {
      const x = pos[i].x * SIZE, y = pos[i].y * SIZE, r = SIZE * 0.1
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(${col},0.38)`); g.addColorStop(1, `rgba(${col},0)`)
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2)
    })
  }, [shown, pos, side])

  const hk: KillPoint | null = hover != null ? shown[hover] : null
  const btn = (on: boolean) => `km-btn ${on ? 'on' : ''}`
  const count = (p: Phase) => filterKills(all, side, p).length

  return (
    <div className="km">
      <div className="km-map" style={{ width: SIZE, height: SIZE }}>
        <img className="km-bg" src={MAP_URL} alt="" />
        <canvas ref={heat} className="km-heat" style={{ width: SIZE, height: SIZE, filter: 'blur(5px)' }} />
        {shown.map((k, i) => (
          <button
            key={`${k.t}-${i}`}
            className={`km-ico ${k.side} ${hover === i ? 'hot' : ''}`}
            style={{ left: `${pos[i].x * 100}%`, top: `${pos[i].y * 100}%`, borderColor: k.side === 'blue' ? RED : BLUE }}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
            aria-label={`${fmtDur(k.t)} ${k.killer.ign} ▶ ${k.victim.ign}`}
          >
            <img src={CHAMP_BY_ID[k.victim.champId].icon} alt="" />
            <img className="km-killer" src={CHAMP_BY_ID[k.killer.champId].icon} alt="" style={{ borderColor: k.side === 'blue' ? BLUE : RED }} />
          </button>
        ))}
        {hk && (
          <div className="km-tip" style={{ left: `${Math.min(48, Math.max(2, pos[hover!].x * 100 - 14))}%`, top: pos[hover!].y > 0.55 ? undefined : `${pos[hover!].y * 100 + 6}%`, bottom: pos[hover!].y > 0.55 ? `${(1 - pos[hover!].y) * 100 + 6}%` : undefined }}>
            <b>{fmtDur(hk.t)} · {hk.lane ? ({ TOP: '탑', MID: '미드', BOT: '바텀' } as Record<string, string>)[hk.lane] ?? '' : '교전'}</b>
            <span className={hk.side === 'blue' ? 'b' : 'r'}>{hk.killer.ign}({CHAMP_BY_ID[hk.killer.champId].name})</span> ▶ <span className={hk.side === 'blue' ? 'r' : 'b'}>{hk.victim.ign}({CHAMP_BY_ID[hk.victim.champId].name})</span>
            {hk.assists.length > 0 && <small>어시스트: {hk.assists.map((a) => a.ign).join(', ')}</small>}
            <em>{hk.text}</em>
          </div>
        )}
      </div>
      <div className="km-side">
        <h3>킬 히트맵</h3>
        <div className="km-row">
          {([['all', '전체'], ['blue', '블루 킬'], ['red', '레드 킬']] as const).map(([id, l]) => <button key={id} className={btn(side === id)} onClick={() => setSide(id)}>{l}</button>)}
        </div>
        <div className="km-row col">
          {PHASES.map((p) => <button key={p.id} className={btn(phase === p.id)} onClick={() => setPhase(p.id)}>{p.label}<b>{count(p.id)}</b></button>)}
        </div>
        <p className="km-note">큰 아이콘 = 죽은 챔피언(테두리는 죽은 팀 색), 작은 아이콘 = 킬러. 마우스를 올리면 킬 로그가 표시됩니다.</p>
      </div>
    </div>
  )
}
