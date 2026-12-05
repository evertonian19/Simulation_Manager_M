import { allSeries } from '../engine/calendar'
import { useState } from 'react'
import { PLAYER_BY_ID, TEAM_BY_ID } from '../data'
import { AppShell } from '../components/AppShell'
import { PlayerProfile } from '../components/PlayerProfile'
import { PlayerTable } from '../components/PlayerTable'
import { TeamBadge, TeamLogo } from '../components/Portraits'
import { Card } from '../components/ui'
import { COMP_LABEL, analyzeComp } from '../engine/compAnalysis'
import { seriesScore } from '../engine/league'
import { nextAction } from '../engine/nextAction'
import { signature } from '../engine/playerInsight'
import { useGame } from '../store/gameStore'

export function Opposition() {
  const { season, userTeam } = useGame()
  const [sel, setSel] = useState<string | null>(null)
  if (!season || !userTeam) return null
  const opp = nextAction(season, userTeam).opponent
  if (!opp) return <AppShell><div className="p-6"><Card title="상대 분석"><p className="text-sm text-[#a09b8c]">다음 상대가 없습니다. 계속 버튼으로 시즌을 진행하세요.</p></Card></div></AppShell>
  const team = TEAM_BY_ID[opp]
  const players = team.roster.map((id) => PLAYER_BY_ID[id])
  const comp = analyzeComp(players.map((p) => signature(p, 1)[0]?.champId).filter(Boolean))
  const all = allSeries(season.cal)
  const recent = all.filter((s) => s.winner && (s.a === opp || s.b === opp)).slice(-5).reverse()
  const h2h = all.filter((s) => s.winner && ((s.a === opp && s.b === userTeam) || (s.b === opp && s.a === userTeam)))
  return (
    <AppShell crumb={team.name}>
      <div className="grid gap-5 p-6 xl:grid-cols-[minmax(0,1fr)_480px]">
        <div className="space-y-5">
          <Card>
            <div className="flex items-center gap-5"><TeamLogo id={opp} size={84} />
              <div><h2 className="!mb-1 !text-2xl !normal-case !tracking-wide !text-[#f0e6d2]">{team.name}</h2>
                <p className="text-sm text-[#a09b8c]">예상 조합 성향 (주력 챔피언 기준): <b className="text-[#0ac8b9]">{COMP_LABEL[comp.type]}</b> · AP 비중 {Math.round(comp.ap * 100)}%</p></div></div>
          </Card>
          <Card title="선수와 주력 챔피언">
            <PlayerTable players={players} mode="champs" selected={sel} onSelect={(p) => setSel(p.id === sel ? null : p.id)} />
          </Card>
          <div className="grid gap-5 md:grid-cols-2">
            <Card title="최근 결과">
              {recent.length === 0 && <p className="text-sm text-[#a09b8c]">아직 경기가 없습니다.</p>}
              <ul>{recent.map((s) => { const [a, b] = seriesScore(s), won = s.winner === opp, o = s.a === opp ? s.b! : s.a!
                return <li key={s.id} className="lol-row text-sm"><span className="flex items-center gap-2"><TeamBadge id={o} size={22} />{s.label}</span><span className="flex items-center gap-2"><span className="text-[#a09b8c]">{s.a === opp ? `${a}:${b}` : `${b}:${a}`}</span><span className={`result-chip ${won ? 'win' : 'loss'}`}>{won ? '승' : '패'}</span></span></li> })}</ul>
            </Card>
            <Card title="이번 시즌 맞대결">
              {h2h.length === 0 && <p className="text-sm text-[#a09b8c]">아직 맞대결이 없습니다.</p>}
              <ul>{h2h.map((s) => { const [a, b] = seriesScore(s)
                return <li key={s.id} className="lol-row text-sm"><span>{s.label}</span><span className="text-[#f0e6d2]">{TEAM_BY_ID[s.a!].short} {a} : {b} {TEAM_BY_ID[s.b!].short}</span></li> })}</ul>
            </Card>
          </div>
        </div>
        <div>{sel ? <PlayerProfile key={sel} playerId={sel} onClose={() => setSel(null)} /> : <Card><p className="text-sm text-[#a09b8c]">선수를 선택하면 상세 프로필이 열립니다.</p></Card>}</div>
      </div>
    </AppShell>
  )
}
