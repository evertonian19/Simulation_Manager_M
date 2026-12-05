import { TEAM_BY_ID } from '../data'
import { AppShell } from '../components/AppShell'
import { TeamBadge } from '../components/Portraits'
import { activeEvent, groupTable, isLck, leagueSeries, type CalEvent } from '../engine/calendar'
import { seriesScore, standings, type Series } from '../engine/league'
import { useGame } from '../store/gameStore'
import '../styles/calendar.css'

export function Table({ rows, highlight, cut }: { rows: ReturnType<typeof standings>; highlight?: string; cut?: number }) {
  return (
    <table className="ev-table">
      <thead><tr><th>#</th><th>팀</th><th>승</th><th>패</th><th>세트</th><th>득실</th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.teamId} className={`${r.teamId === highlight ? 'me' : ''} ${cut === i + 1 ? 'cut' : ''} ${isLck(r.teamId) ? '' : 'intl'}`}>
            <td>{i + 1}</td><td><div className="nm"><TeamBadge id={r.teamId} size={20} /><span>{TEAM_BY_ID[r.teamId].name}</span></div></td>
            <td>{r.w}</td><td>{r.l}</td><td>{r.gw}-{r.gl}</td><td>{r.diff > 0 ? `+${r.diff}` : r.diff}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export const Row = ({ s, user }: { s: Series; user: string }) => {
  const [a, b] = seriesScore(s)
  const mine = s.a === user || s.b === user
  const side = (id: string | null, win: boolean) => <span className={`m-team ${win ? 'win' : ''}`}>{id ? <><TeamBadge id={id} size={18} />{TEAM_BY_ID[id].short}</> : '미정'}</span>
  return (
    <div className={`ev-match ${mine ? 'mine' : ''}`}>
      {side(s.a, s.winner === s.a && !!s.a)}
      <span className={`m-score ${s.winner ? '' : 'wait'}`}>{s.winner ? `${a} : ${b}` : 'vs'}</span>
      {side(s.b, s.winner === s.b && !!s.b)}
    </div>
  )
}

/** Knockout rounds as columns, left to right. */
function Bracket({ list, user }: { list: Series[]; user: string }) {
  const rounds = [...new Set(list.map((s) => s.round))].sort((a, b) => a - b)
  return (
    <div className="ev-bracket">
      {rounds.map((r) => (
        <div key={r} className="col">
          <h4>{list.find((s) => s.round === r)!.label.replace(/ \d.*$/, '')}</h4>
          {list.filter((s) => s.round === r).map((s) => <div key={s.id} className="ev-slot"><small>{s.label} · Bo{s.bestOf}</small><Row s={s} user={user} /></div>)}
        </div>
      ))}
    </div>
  )
}

function EventView({ e, user }: { e: CalEvent; user: string }) {
  const grouped = e.series.filter((s) => s.group !== undefined)
  const ko = e.series.filter((s) => s.group === undefined)
  if (e.kind === 'rest') return <p className="ev-note">스토브리그: 한 해의 결과를 정리하고 새 시즌을 준비합니다.</p>
  if (e.id === 'regular1') return <><div className="ev-cap">상위 6팀 Road to MSI 진출 · 그 외 Road to EWC 도전</div><Table rows={standings(e.series, e.teams)} highlight={user} cut={6} /></>
  if (e.id === 'regular2') {
    return (
      <>
        <div className="ev-groups">
          {e.groups!.map((g, i) => <div key={i}><h4>{i ? '라이즈' : '레전드'}</h4><Table rows={groupTable(grouped.filter((s) => s.group === i), g)} highlight={user} /></div>)}
        </div>
        <h4 className="ev-h">1~4R 합산 (상위 6팀 플레이오프)</h4>
        <Table rows={standings(leagueSeries(useGame.getState().season!.cal), e.teams)} highlight={user} cut={6} />
      </>
    )
  }
  return (
    <>
      {e.groups && (
        <div className="ev-groups">
          {e.groups.map((g, i) => <div key={i}><h4>{e.groups!.length > 1 ? `${String.fromCharCode(65 + i)}조` : '조별'}{e.advance ? ` (상위 ${e.advance}팀 진출)` : ''}</h4><Table rows={groupTable(grouped.filter((s) => s.group === i), g)} highlight={user} cut={e.advance} /></div>)}
        </div>
      )}
      {ko.length > 0 && <><h4 className="ev-h">{e.groups ? '토너먼트' : '대진'}</h4><Bracket list={ko} user={user} /></>}
    </>
  )
}

export function StandingsScreen() {
  const { season, userTeam, viewEvent, setViewEvent } = useGame()
  if (!season || !userTeam) return null
  const cal = season.cal, cur = activeEvent(cal)
  const shown = cal.events.find((e) => e.id === viewEvent) ?? cur
  const tabs = cal.events.filter((e) => e.series.length || e.status !== 'pending')
  const r = shown.result
  return (
    <AppShell crumb={shown.name}>
      <div className="ev">
        <div className="ev-tabs">
          {tabs.map((e) => <button key={e.id} className={`${e.id === shown.id ? 'on' : ''} ${e.id === cur.id ? 'now' : ''}`} onClick={() => setViewEvent(e.id)}>{e.name}</button>)}
        </div>
        <header className="ev-head">
          <h2>{shown.name}</h2><span>{shown.months}</span>
          {r && <b><TeamBadge id={r.champion} size={22} /> {TEAM_BY_ID[r.champion].name} 우승</b>}
        </header>
        <EventView e={shown} user={userTeam} />
      </div>
    </AppShell>
  )
}
