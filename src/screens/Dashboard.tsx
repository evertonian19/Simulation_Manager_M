import { PLAYER_BY_ID, TEAMS, TEAM_BY_ID } from '../data'
import { AppShell, useContinue } from '../components/AppShell'
import { CoachCard } from '../components/CoachCard'
import { CondMeter } from '../components/Condition'
import { PlayerAvatar, TeamBadge, TeamLogo } from '../components/Portraits'
import { RoleIcon } from '../components/RoleIcon'
import { Btn } from '../components/ui'
import { coachOf } from '../engine/coach'
import { condOf } from '../engine/condition'
import { effectiveOverall, potentialOf, stars } from '../engine/development'
import { buildInbox } from '../engine/inbox'
import { activeEvent, allSeries, eventProgress, groupTable, isStove, leagueSeries } from '../engine/calendar'
import { seriesScore, standings } from '../engine/league'
import { clubPlayers, useGame } from '../store/gameStore'

const Panel = ({ title, action, children, className = '' }: { title: string; action?: { label: string; to: Parameters<ReturnType<typeof useGame.getState>['go']>[0] }; children: React.ReactNode; className?: string }) => {
  const go = useGame((s) => s.go)
  return (
    <section className={`hm-panel ${className}`}>
      <header><h2>{title}</h2>{action && <button onClick={() => go(action.to)}>{action.label} ›</button>}</header>
      {children}
    </section>
  )
}

export function Dashboard() {
  const { season, userTeam, go, inboxRead, devLog, year, growth, condition, rookies } = useGame()
  const cont = useContinue()
  if (!season || !userTeam || !cont) return null
  const { act, run } = cont
  const team = TEAM_BY_ID[userTeam]
  const coach = coachOf(userTeam)
  const act0 = activeEvent(season.cal)
  const grp = act0.groups && act0.series.some((s) => s.group !== undefined && !s.winner) ? (act0.groups.findIndex((g) => g.includes(userTeam)) + 1 || 1) - 1 : -1
  const table = grp >= 0
    ? groupTable(act0.series.filter((s) => s.group === grp), act0.groups![grp])
    : standings(leagueSeries(season.cal), TEAMS.map((t) => t.id))
  const tableTitle = grp >= 0 ? `${act0.name} ${act0.groups!.length > 1 ? `${String.fromCharCode(65 + grp)}조` : '조별'}` : '정규시즌 순위'
  const rank = table.findIndex((r) => r.teamId === userTeam) + 1
  const rec = table[rank - 1]
  const all = allSeries(season.cal)
  const mine = all.filter((s) => s.a === userTeam || s.b === userTeam)
  const upcoming = mine.filter((s) => !s.winner && s.a && s.b).slice(0, 4)
  const recent = mine.filter((s) => s.winner).slice(-5).reverse()
  const msgs = buildInbox(season, userTeam, devLog, year).slice(0, 4)
  const unread = msgs.filter((m) => !inboxRead.includes(m.id)).length
  const prospects = clubPlayers(userTeam, rookies).filter((p) => p.squad === 'academy').sort((a, b) => potentialOf(b, year) - potentialOf(a, year)).slice(0, 3)
  const ep = eventProgress(season.cal), stove = isStove(season.cal)
  const stageLabel = stove ? '스토브리그' : `${ep.name} ${Math.min(ep.done + 1, ep.total)}/${ep.total}`
  const prog = stove ? 1 : ep.total ? ep.done / ep.total : 0
  const formOf = (id: string) => all.filter((s) => s.winner && (s.a === id || s.b === id)).slice(-5).map((s) => s.winner === id)
  const opp = act.kind === 'match' ? act.opponent : undefined
  const myForm = formOf(userTeam)
  const hot = { ['--ha' as string]: team.color + '66', ['--hb' as string]: (opp ? TEAM_BY_ID[opp].color : '#6b7280') + '66' }
  const Form = ({ f }: { f: boolean[] }) => <span className="hm-form">{f.length ? f.map((w, i) => <i key={i} className={w ? 'w' : 'l'}>{w ? 'W' : 'L'}</i>) : <em>기록 없음</em>}</span>

  return (
    <AppShell>
      <div className="hm">
        {act.kind === 'newSeason' ? (
          <section className="hm-hero hm-end">
            <div className="trophy">🏆</div>
            <p className="eyebrow">월즈 우승</p>
            <h1>{TEAM_BY_ID[season.champion!].name}</h1>
            {season.champion === userTeam && <p className="good">축하합니다! 우승했습니다</p>}
            <button className="hm-cta" onClick={run}>새 시즌 시작</button>
          </section>
        ) : act.kind === 'match' && opp ? (
          <section className="hm-hero" style={hot}>
            <p className="eyebrow">다음 경기 · {stageLabel} · {act.sub}</p>
            <div className="duel">
              <div className="club"><TeamLogo id={userTeam} size={120} /><h1>{team.name}</h1><Form f={myForm} /></div>
              <div className="mid"><span>VS</span><button className="hm-cta" onClick={run}>경기 시작</button><Btn kind="ghost" onClick={() => go('opposition')}>상대 분석</Btn></div>
              <div className="club"><TeamLogo id={opp} size={120} /><h1>{TEAM_BY_ID[opp].name}</h1><Form f={formOf(opp)} /></div>
            </div>
          </section>
        ) : (
          <section className="hm-hero hm-end">
            <p className="eyebrow">{stageLabel}</p>
            <h1 className="sm">{act.sub}</h1>
            <button className="hm-cta" onClick={run}>{act.label}</button>
          </section>
        )}

        <div className="hm-kpis">
          <div><small>순위</small><b>{rank || "–"}<em>{rank ? "위" : ""}</em></b></div>
          <div><small>전적</small><b>{rec?.w ?? 0}<em>승</em> {rec?.l ?? 0}<em>패</em></b></div>
          <div><small>세트 득실</small><b className={(rec?.diff ?? 0) >= 0 ? 'up' : 'down'}>{(rec?.diff ?? 0) > 0 ? '+' : ''}{rec?.diff ?? 0}</b></div>
          <div><small>{stageLabel}</small><div className="bar"><i style={{ width: `${Math.round(prog * 100)}%` }} /></div><span className="pct">{Math.round(prog * 100)}%</span></div>
        </div>

        <Panel title="선발 로스터" action={{ label: '선수단', to: 'squad' }}>
          <div className="hm-squad">
            {team.roster.map((id) => PLAYER_BY_ID[id]).map((p) => (
              <button key={p.id} className="card" onClick={() => go('squad')}>
                <span className="role"><RoleIcon role={p.role} />{p.role}</span>
                <PlayerAvatar playerId={p.id} size={64} />
                <b>{p.ign}</b>
                <strong>{effectiveOverall(p, growth)}</strong>
                <CondMeter cond={condOf(condition, p.id)} showMorale />
              </button>
            ))}
          </div>
        </Panel>

        <div className="hm-grid">
          <Panel title={tableTitle} action={{ label: '대회', to: 'competition' }} className="tall">
            <ol className="hm-table">
              {table.map((r, i) => (
                <li key={r.teamId} className={`${r.teamId === userTeam ? 'me' : ''} ${grp < 0 && i === 5 ? 'cut' : ''}`}>
                  <span className="n">{i + 1}</span><TeamBadge id={r.teamId} size={22} /><span className="nm">{TEAM_BY_ID[r.teamId].name}</span>
                  <span className="rec">{r.w}-{r.l}</span><span className={`df ${r.diff >= 0 ? 'up' : 'down'}`}>{r.diff > 0 ? `+${r.diff}` : r.diff}</span>
                </li>
              ))}
            </ol>
          </Panel>
          <div className="hm-stack">
            <Panel title="다가오는 경기" action={{ label: '일정', to: 'fixtures' }}>
              {upcoming.length === 0 && <p className="hm-empty">예정된 경기가 없습니다.</p>}
              <ul className="hm-list">
                {upcoming.map((s, i) => {
                  const o = s.a === userTeam ? s.b! : s.a!
                  return <li key={s.id} className={i === 0 ? 'first' : ''}><TeamBadge id={o} size={26} /><span className="nm">{TEAM_BY_ID[o].name}</span><span className="sub">{s.label}</span></li>
                })}
              </ul>
            </Panel>
            <Panel title="최근 결과">
              {recent.length === 0 && <p className="hm-empty">아직 경기가 없습니다.</p>}
              <ul className="hm-list">
                {recent.map((s) => {
                  const [a, b] = seriesScore(s), won = s.winner === userTeam
                  return <li key={s.id}><TeamBadge id={s.a === userTeam ? s.b! : s.a!} size={26} /><span className="nm">{s.label}</span><span className="sub">{s.a === userTeam ? `${a}:${b}` : `${b}:${a}`}</span><span className={`chip ${won ? 'w' : 'l'}`}>{won ? '승' : '패'}</span></li>
                })}
              </ul>
            </Panel>
          </div>
          <div className="hm-stack">
            <Panel title={unread ? `받은편지함 · 새 소식 ${unread}` : '받은편지함'} action={{ label: '전체', to: 'inbox' }}>
              <ul className="hm-list">
                {msgs.map((m) => <li key={m.id} className="msg" onClick={() => go('inbox')}>{!inboxRead.includes(m.id) && <i className="dot" />}<span className="nm">{m.title}</span></li>)}
              </ul>
            </Panel>
            {coach && <Panel title="감독" action={{ label: '육성', to: 'academy' }}><CoachCard coach={coach} /></Panel>}
            <Panel title="육성 유망주" action={{ label: '관리', to: 'academy' }}>
              <ul className="hm-list">
                {prospects.map((p) => (
                  <li key={p.id} onClick={() => go('academy')}><PlayerAvatar playerId={p.id} size={30} /><span className="nm">{p.ign}</span><span className="sub">{'★'.repeat(Math.floor(stars(potentialOf(p, year))))}</span><span className="ovr">{effectiveOverall(p, growth)}</span></li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      </div>
    </AppShell>
  )
}
