import { useMemo, useState, type ReactNode } from 'react'
import { audio } from '../audio/audio'
import { TEAMS, TEAM_BY_ID } from '../data'
import { eventProgress, isStove, leagueSeries } from '../engine/calendar'
import { buildInbox, unreadCount } from '../engine/inbox'
import { standings } from '../engine/league'
import { nextAction } from '../engine/nextAction'
import { currentPatch, useGame, type Screen } from '../store/gameStore'
import { AudioToggle } from './AudioToggle'
import { TeamBadge } from './Portraits'
import { NavIcon } from './NavIcon'
import '../styles/draft.css'
import '../styles/lobby.css'
import '../styles/soft.css'
import '../styles/home.css'
import '../styles/mobile.css'

interface Item { id: Screen; label: string }
const GROUPS: { title?: string; items: Item[] }[] = [
  { items: [{ id: 'dashboard', label: '홈' }, { id: 'inbox', label: '받은편지함' }] },
  { title: '팀', items: [{ id: 'squad', label: '선수단' }, { id: 'academy', label: '육성' }, { id: 'opposition', label: '상대 분석' }, { id: 'fixtures', label: '일정' }, { id: 'calendar', label: '캘린더' }] },
  { title: '리그', items: [{ id: 'competition', label: '대회' }, { id: 'meta', label: '메타/패치' }, { id: 'scouting', label: '스카우팅' }] },
]
/** Phone bottom bar: four primary screens + a "more" sheet holding every other screen. */
const TABS: Screen[] = ['dashboard', 'inbox', 'squad', 'fixtures']
const TITLE: Partial<Record<Screen, string>> = Object.fromEntries(GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.label])))

/** The state of the big "continue" button, shared by the top bar and the home screen. */
export function useContinue() {
  const { season, userTeam, startNext, simulateRest, nextSeason } = useGame()
  if (!season || !userTeam) return null
  const act = nextAction(season, userTeam)
  const run = () => { audio.sfx('lockin'); if (act.kind === 'match') startNext(); else if (act.kind === 'sim') simulateRest(); else nextSeason() }
  return { act, run }
}

/** Football-Manager-style frame: left sidebar, top bar with history + breadcrumb, and the always-visible continue button. */
export function AppShell({ children, crumb }: { children: ReactNode; crumb?: string }) {
  const { screen, season, userTeam, inboxRead, devLog, year, go, back, forward, history, fwd } = useGame()
  const cont = useContinue()
  const team = userTeam ? TEAM_BY_ID[userTeam] : null
  const unread = useMemo(() => (season && userTeam ? unreadCount(buildInbox(season, userTeam, devLog, year), inboxRead) : 0), [season, userTeam, inboxRead, devLog, year])
  const [more, setMore] = useState(false)
  const rows = useMemo(() => (season ? standings(leagueSeries(season.cal), TEAMS.map((t) => t.id)) : []), [season])
  if (!season || !userTeam || !team || !cont) return <>{children}</>
  const rank = rows.findIndex((r) => r.teamId === userTeam) + 1
  const rec = rows.find((r) => r.teamId === userTeam)
  const { act, run } = cont
  const stage = isStove(season.cal) ? '스토브리그' : (() => { const p = eventProgress(season.cal); return `${p.name} ${Math.min(p.done + 1, p.total)}/${p.total}` })()
  const active = screen
  const label = (id: Screen) => TITLE[id] ?? ''
  const goTo = (id: Screen) => { audio.sfx('click'); setMore(false); go(id) }

  return (
    <div className="lol lol-app-bg lol-shell" style={{ ['--accent' as string]: team.color }}>
      <aside className="lol-side">
        <div className="lol-side-brand"><span>LCK</span><b>MANAGER</b></div>
        <nav>
          {GROUPS.map((g, gi) => (
            <div key={gi} className="lol-side-group">
              {g.title && <p>{g.title}</p>}
              {g.items.map((i) => (
                <button key={i.id} className={`lol-side-item ${active === i.id ? 'on' : ''}`} onClick={() => { audio.sfx('click'); go(i.id) }} title={i.label}>
                  <span className="ico"><NavIcon id={i.id} /></span><span className="lbl">{i.label}</span>
                  {i.id === 'inbox' && unread > 0 && <span className="badge">{unread}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="lol-side-foot">
          <div className="lol-team-card">
            <TeamBadge id={team.id} size={34} />
            <div className="lbl"><b>{team.name}</b><small>{rank}위 · {rec ? `${rec.w}승 ${rec.l}패` : ''}</small></div>
          </div>
          <button className="lol-side-item small" onClick={() => { if (confirm('팀 선택 화면으로 돌아갑니다.')) go('title') }}><span className="ico"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h11l-3-3M16 13H5l3 3" /></svg></span><span className="lbl">팀 변경 / 새 게임</span></button>
          <div className="lol-side-audio"><AudioToggle inline /></div>
        </div>
      </aside>

      <div className="lol-main">
        <header className="lol-top">
          <div className="lol-hist">
            <button aria-label="뒤로" disabled={!history.length} onClick={() => back()}>◀</button>
            <button aria-label="앞으로" disabled={!fwd.length} onClick={() => forward()}>▶</button>
          </div>
          <h1 className="lol-crumb">{TITLE[screen] ?? ''}{crumb ? <> <i>›</i> {crumb}</> : null}</h1>
          <span className="lol-chip">{stage}</span>
          <span className="lol-chip alt">패치 {currentPatch(season).id}</span>
          <button className="lol-continue" onClick={run}>
            <span className="t">{act.label}</span><span className="s">{act.sub}</span><span className="arrow">▶</span>
          </button>
        </header>
        <main className="lol-content">{children}</main>
      </div>

      <nav className="lol-tabbar" aria-label="메뉴">
        {TABS.map((id) => (
          <button key={id} className={`lol-tab-item ${active === id ? 'on' : ''}`} onClick={() => goTo(id)}>
            <span className="ico"><NavIcon id={id} /></span><span className="lbl">{label(id)}</span>
            {id === 'inbox' && unread > 0 && <span className="badge">{unread}</span>}
          </button>
        ))}
        <button className={`lol-tab-item ${more || !TABS.includes(active) ? 'on' : ''}`} onClick={() => setMore((v) => !v)} aria-expanded={more}>
          <span className="ico"><svg viewBox="0 0 20 20" width="22" height="22" fill="currentColor"><circle cx="4.5" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="15.5" cy="10" r="1.6" /></svg></span><span className="lbl">더보기</span>
        </button>
      </nav>
      {more && (
        <div className="lol-sheet-back" onClick={() => setMore(false)}>
          <div className="lol-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="더보기">
            <div className="grab" />
            {GROUPS.slice(1).map((g, gi) => (
              <div key={gi}>
                {g.title && <p>{g.title}</p>}
                <div className="grid">
                  {g.items.filter((i) => !TABS.includes(i.id)).map((i) => (
                    <button key={i.id} className={active === i.id ? 'on' : ''} onClick={() => goTo(i.id)}>
                      <span className="ico"><NavIcon id={i.id} /></span><span>{i.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="foot">
              <AudioToggle inline />
              <button className="lol-sbtn" onClick={() => { if (confirm('팀 선택 화면으로 돌아갑니다.')) { setMore(false); go('title') } }}>팀 변경 / 새 게임</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
