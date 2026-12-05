import { useState } from 'react'
import { TEAM_BY_ID } from '../data'
import { AppShell } from '../components/AppShell'
import { TeamBadge } from '../components/Portraits'
import { Card, DataTable, type Col } from '../components/ui'
import { activeEvent, allSeries } from '../engine/calendar'
import { seriesScore, type Series } from '../engine/league'
import { useGame } from '../store/gameStore'
import { Row } from './Standings'

export function Fixtures() {
  const { season, userTeam } = useGame()
  const [all, setAll] = useState(false)
  if (!season || !userTeam) return null
  const mine = allSeries(season.cal).filter((s) => s.a === userTeam || s.b === userTeam)
  const cols: Col<Series>[] = [
    { key: 'ev', label: '대회', value: (s) => allSeries(season.cal).indexOf(s), render: (s) => `${season.cal.events.find((e) => e.id === s.event)?.name ?? ''} · ${s.label}` },
    { key: 'opp', label: '상대', render: (s) => { const o = s.a === userTeam ? s.b : s.a; return o ? <span className="flex items-center gap-2"><TeamBadge id={o} size={22} />{TEAM_BY_ID[o].name}</span> : '미정' } },
    { key: 'bo', label: '방식', align: 'center', render: (s) => `Bo${s.bestOf}` },
    { key: 'res', label: '결과', align: 'center', render: (s) => {
      if (!s.winner) return <span className="text-[#a09b8c]">{s === next ? '다음 경기' : '예정'}</span>
      const [a, b] = seriesScore(s), won = s.winner === userTeam
      return <span className="flex items-center justify-center gap-2"><span>{s.a === userTeam ? `${a}:${b}` : `${b}:${a}`}</span><span className={`result-chip ${won ? 'win' : 'loss'}`}>{won ? '승' : '패'}</span></span>
    } },
  ]
  const next = mine.find((s) => !s.winner && s.a && s.b)
  return (
    <AppShell>
      <div className="mx-auto max-w-6xl space-y-5 p-6">
        <Card title="내 일정">
          <DataTable rows={mine} cols={cols} rowKey={(s) => s.id} selected={next?.id} defaultSort="ev" desc={false} />
        </Card>
        <Card title="전체 경기">
          <button className="lol-sbtn mb-3" onClick={() => setAll((v) => !v)}>{all ? '접기' : '모든 라운드 보기'}</button>
          {all && (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[...new Set(activeEvent(season.cal).series.map((s) => s.round))].sort((x, y) => x - y).map((r) => (
                <div key={r} className="p-2">
                  <p className="mb-1 text-xs font-bold text-[#785a28]">{activeEvent(season.cal).series.find((s) => s.round === r)?.label}</p>
                  {activeEvent(season.cal).series.filter((s) => s.round === r).map((s) => <Row key={s.id} s={s} user={userTeam} />)}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  )
}
