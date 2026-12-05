import { TEAM_BY_ID } from '../data'
import { TeamBadge } from '../components/Portraits'
import { SIDE_OPTIONS, type SideChoice } from '../engine/sides'
import { useGame } from '../store/gameStore'
import '../styles/draft.css'
import '../styles/locker.css'

const label = (c: SideChoice) => `${c.first ? '선픽' : '후픽'} · ${c.blue ? '블루' : '레드'}`
const note = (c: SideChoice) => c.first
  ? (c.blue ? '첫 밴과 첫 픽을 쥐고 블루 진영까지 — 가장 강하지만 실제 패배 팀의 선택은 드뭅니다' : '첫 픽을 잡고 레드 진영으로 — 실제 LCK 2026에서 패배 팀이 가장 많이 고른 조합')
  : (c.blue ? '상대에게 첫 픽을 주는 대신 블루 진영(블루 승률이 약간 높음)' : '상대가 첫 픽과 블루를 모두 가져갑니다 — 카운터 픽에 자신 있을 때')

/** After a loss the losing team chooses pick order and map side for the next game (2026 rule; shares are what real losing teams did). */
export function SideChoiceScreen() {
  const { live, userTeam, chooseSides } = useGame()
  if (!live || !userTeam) return null
  const opp = userTeam === live.blue ? live.red : live.blue
  const last = live.games[live.games.length - 1]
  const mine = live.games.filter((g) => g.winner === userTeam).length, theirs = live.games.length - mine
  return (
    <div className="lol lr-wrap">
      <div className="lr-head lol-frame">
        <div className="lr-side"><TeamBadge id={userTeam} size={44} /><b>{TEAM_BY_ID[userTeam].name}</b></div>
        <div className="lr-center">
          <div className="lol-title">진영 선택</div>
          <div className="lr-score"><span>{mine}</span><i>:</i><span>{theirs}</span></div>
          <div className="lr-sub">{live.games.length}세트 패배 · 다음 세트의 선픽/후픽과 진영을 고르세요{last ? '' : ''}</div>
        </div>
        <div className="lr-side"><b>{TEAM_BY_ID[opp].name}</b><TeamBadge id={opp} size={44} /></div>
      </div>
      <div className="lr-panel lol-frame">
        <div className="lr-step">
          <h3>패배한 팀이 고릅니다 <small>(괄호는 실제 LCK 2026 패배 팀이 그 선택을 한 비율)</small></h3>
          <div className="lr-opts">
            {SIDE_OPTIONS.map((o) => (
              <button key={label(o)} className="lr-opt" onClick={() => chooseSides({ first: o.first, blue: o.blue })}>
                <b>{label(o)} ({Math.round(o.share * 100)}%)</b><span>{note(o)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
