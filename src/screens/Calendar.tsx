import { AppShell } from '../components/AppShell'
import { TeamBadge } from '../components/Portraits'
import { activeEvent, type CalEvent, type EventId } from '../engine/calendar'
import { TEAM_BY_ID } from '../data'
import { useGame } from '../store/gameStore'
import '../styles/calendar.css'

/** How each competition is entered, shown on its card. */
export const ENTRY: Record<EventId, string> = {
  cup: 'LCK 10팀 · 2개 조 풀리그(Bo3) → 조별 상위 3팀 6강 플레이오프 (결승 2팀 → 퍼스트 스탠드)',
  firststand: 'LCK컵 결승 2팀 + 해외 팀 · 조별 → 4강 → 결승',
  regular1: 'LCK 10팀 · 9라운드 단일 풀리그(Bo3) — 상위 6팀 Road to MSI, 그 외 Road to EWC',
  roadmsi: '1~2R 상위 6팀 · 결승 1·2시드 → MSI',
  roadewc: '1~2R 순위 EWC 직행팀 제외 상위 4팀 · 결승 2팀 → EWC',
  msi: 'Road to MSI 1·2시드 + 해외 팀 · 조별 → 8강 → 결승',
  ewc: '전년 우승팀 + MSI 1시드 직행 + Road to EWC 2팀 + 해외 상위 팀',
  kespa: 'LCK 10팀 · 1~2R 순위로 시드 (별도 컵대회, 다른 대회와 연동 없음)',
  regular2: '1~2R 순위로 레전드/라이즈 조 편성 · 조별 더블 라운드로빈 (Bo3)',
  playoffs: '1~4R 합산 상위 6팀 · 더블 엘리미네이션 Bo5 (상위 3팀 월즈, MSI를 LCK가 우승하면 4위도)',
  worlds: '플레이오프 상위 3팀(+추가 시드) + 해외 팀 · 조별 → 8강 → 결승',
  stove: '한 해를 마무리하고 신인을 영입합니다',
}
const STATUS = { pending: '예정', active: '진행 중', done: '종료' } as const

export function CalendarScreen() {
  const { season, userTeam, go, setViewEvent } = useGame()
  if (!season || !userTeam) return null
  const cal = season.cal, cur = activeEvent(cal)
  const open = (e: CalEvent) => { if (e.series.length) { setViewEvent(e.id); go('competition') } }
  const mineIn = (e: CalEvent) => (e.status === 'pending' ? '미정' : e.teams.includes(userTeam) ? '참가' : '불참')
  return (
    <AppShell crumb={`${cal.year + 1}년차`}>
      <div className="cal">
        <p className="cal-sub">{'LCK컵 → 퍼스트 스탠드 → 정규 1~2R → Road to MSI/EWC → MSI → EWC → KeSPA컵 → 정규 3~4R → 플레이오프 → 월즈 → 스토브리그'}</p>
        <ol className="cal-list">
          {cal.events.map((e) => {
            const r = e.result, part = mineIn(e)
            return (
              <li key={e.id} className={`cal-ev ${e.status} ${e.id === cur.id ? 'now' : ''} ${part === '참가' ? 'in' : ''}`} onClick={() => open(e)}>
                <span className="cal-months">{e.months}</span>
                <span className="cal-dot" />
                <div className="cal-body">
                  <div className="cal-head"><h3>{e.name}</h3><span className={`cal-chip ${e.status}`}>{STATUS[e.status]}</span>{e.kind !== 'rest' && <span className={`cal-chip part ${part}`}>{part === '참가' ? '우리 팀 참가' : part === '불참' ? '불참' : '진출 미정'}</span>}</div>
                  <p className="cal-rule">{ENTRY[e.id]}</p>
                  {r && <p className="cal-res"><b><TeamBadge id={r.champion} size={18} /> {TEAM_BY_ID[r.champion].name}</b> 우승{r.runnerUp && <> · 준우승 {TEAM_BY_ID[r.runnerUp].name}</>}{r.champion === userTeam && <em> 🏆</em>}</p>}
                  {!r && e.teams.length > 0 && e.kind !== 'rest' && <p className="cal-teams">{e.teams.map((t) => <TeamBadge key={t} id={t} size={20} />)}</p>}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </AppShell>
  )
}
