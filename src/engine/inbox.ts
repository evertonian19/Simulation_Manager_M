import { CHAMP_BY_ID, TEAM_BY_ID } from '../data'
import type { Season, Screen } from '../store/gameStore'
import { coachOf } from './coach'
import { EVENT_NAME, activeEvent, allSeries, dayOrder, isStove, playableToday } from './calendar'
import { seriesScore } from './league'

export type MsgCat = 'result' | 'next' | 'patch' | 'league' | 'academy'
export interface Message { id: string; time: number; cat: MsgCat; title: string; body: string[]; link?: { label: string; screen: Screen } }
export const CAT_LABEL: Record<MsgCat, string> = { result: '경기 결과', next: '다음 상대', patch: '패치', league: '리그', academy: '육성' }

const NOW = 100000
const fmt = (s: number) => `${Math.floor(s / 60)}분`

/** The inbox is derived from the season state, so it can never disagree with it. Newest first. */
export function buildInbox(season: Season, userTeam: string, devLog: { id: string; round: number; year: number; lines: string[] }[] = [], year = 0): Message[] {
  const team = TEAM_BY_ID[userTeam]
  const hc = coachOf(userTeam)
  const out: Message[] = [{
    id: 'welcome', time: 0, cat: 'league', title: `${team.name} 감독 부임을 환영합니다`,
    body: ['LCK컵 → 퍼스트 스탠드 → 정규 1~2R → MSI/EWC → KeSPA컵 → 정규 3~4R → 플레이오프 → 월즈 순으로 한 해가 진행됩니다.', '밴픽은 피어리스 방식입니다. 오른쪽 위 "계속" 버튼으로 일정을 진행하세요.',
           ...(hc && !hc.placeholder ? [`${hc.ign} ${hc.title === 'Head Coach' ? '감독' : '감독 대행'}이 코치진을 이끕니다. 선수 육성은 "육성" 메뉴에서 훈련을 지정하세요.`] : ['감독이 아직 정해지지 않았습니다. 코치진은 능력치가 평범합니다.'])],
    link: { label: '선수단 보기', screen: 'squad' },
  }]

  const days = dayOrder(season.cal)
  const mineSeries = allSeries(season.cal).filter((s) => s.a === userTeam || s.b === userTeam)
  mineSeries.forEach((s) => {
    const time = days.get(s.id)! * 10 + 1
    if (s.winner) {
      const [a, b] = seriesScore(s)
      const mine = s.a === userTeam ? a : b, theirs = s.a === userTeam ? b : a
      const opp = s.a === userTeam ? s.b! : s.a!
      const won = s.winner === userTeam
      out.push({
        id: `result:${s.id}`, time, cat: 'result', title: `${EVENT_NAME[s.event as keyof typeof EVENT_NAME] ?? ''} ${s.label} ${TEAM_BY_ID[opp].short}전 ${mine}:${theirs} ${won ? '승리' : '패배'}`,
        body: [`${team.short} ${mine} : ${theirs} ${TEAM_BY_ID[opp].short}`, ...s.games.map((g, n) => `${n + 1}세트 ${TEAM_BY_ID[g.winner].short} 승 · ${fmt(g.duration)} · 킬 ${g.kills[0]}:${g.kills[1]}`)],
        link: { label: '순위 보기', screen: 'competition' },
      })
    }
  })

  const pending = isStove(season.cal) ? undefined : playableToday(season.cal).find((s) => s.a === userTeam || s.b === userTeam)
  if (pending) {
    const opp = pending.a === userTeam ? pending.b! : pending.a!
    out.push({
      id: `next:${pending.id}`, time: NOW, cat: 'next', title: `다음 경기: ${TEAM_BY_ID[opp].name}`,
      body: [`${pending.label} · Bo${pending.bestOf} 피어리스`, '상대 분석 화면에서 선수와 주력 챔피언을 확인하세요.'],
      link: { label: '상대 분석', screen: 'opposition' },
    })
  }

  season.patches.slice(1).forEach((p, k) => {
    const ch = (p.changes ?? []).filter((c) => CHAMP_BY_ID[c.champId])
    const nerf = ch.filter((c) => 'DCBAS'.indexOf(c.to) < 'DCBAS'.indexOf(c.from)).slice(0, 6).map((c) => `${CHAMP_BY_ID[c.champId].name} ${c.from}→${c.to}`)
    const buff = ch.filter((c) => 'DCBAS'.indexOf(c.to) > 'DCBAS'.indexOf(c.from)).slice(0, 6).map((c) => `${CHAMP_BY_ID[c.champId].name} ${c.from}→${c.to}`)
    out.push({
      id: `patch:${p.id}`, time: 3 * (k + 1) * 10 - 5, cat: 'patch', title: `패치 ${p.id} 적용`,
      body: [p.note, buff.length ? `상향: ${buff.join(', ')}` : '', nerf.length ? `하향: ${nerf.join(', ')}` : ''].filter(Boolean),
      link: { label: '메타/티어', screen: 'meta' },
    })
  })

  // one message per finished competition: how it ended and what it qualified for
  for (const e of season.cal.events) {
    if (!e.result) continue
    const r = e.result, mine = e.teams.includes(userTeam)
    const rank = r.placements.indexOf(userTeam)
    const last = e.series.length ? Math.max(...e.series.map((s) => days.get(s.id) ?? 0)) : 0
    out.push({
      id: `event:${e.id}`, time: last * 10 + 5, cat: 'league',
      title: `${e.name} 종료 — ${TEAM_BY_ID[r.champion].name} 우승${r.champion === userTeam ? ' (우리 팀!)' : ''}`,
      body: [`우승 ${TEAM_BY_ID[r.champion].name}${r.runnerUp ? ` · 준우승 ${TEAM_BY_ID[r.runnerUp].name}` : ''}`, mine ? (rank >= 0 && rank < 4 ? `우리 팀은 ${rank + 1}위로 마쳤습니다.` : '우리 팀은 4강 이내에 들지 못했습니다.') : '우리 팀은 이 대회에 참가하지 않았습니다.'],
      link: { label: '대회', screen: 'competition' },
    })
  }
  const act = activeEvent(season.cal)
  if (!isStove(season.cal) && act.status === 'active' && act.teams.length) {
    const mine = act.teams.includes(userTeam)
    out.push({ id: `start:${act.id}`, time: NOW - 2, cat: 'league', title: `${act.name} 시작`, body: [mine ? '우리 팀이 참가합니다.' : '우리 팀은 이 대회에 참가하지 않습니다. 경기는 자동으로 진행됩니다.'], link: { label: '캘린더', screen: 'competition' } })
  }
  if (season.champion) {
    out.push({
      id: 'champion', time: NOW - 1, cat: 'league', title: `월즈 우승 — ${TEAM_BY_ID[season.champion].name}`,
      body: [season.champion === userTeam ? '우승을 축하합니다!' : `${TEAM_BY_ID[season.champion].name}이(가) 시즌 우승을 차지했습니다.`],
      link: { label: '대회', screen: 'competition' },
    })
  }
  for (const d of devLog.filter((x) => x.year === year)) {
    out.push({ id: d.id, time: (d.round - 1) * 10 + 2, cat: 'academy', title: `훈련 리포트 — ${d.round}일차`, body: d.lines.slice(0, 8), link: { label: '육성 화면', screen: 'academy' } })
  }
  return out.sort((a, b) => b.time - a.time)
}

export const unreadCount = (msgs: Message[], read: string[]) => msgs.filter((m) => !read.includes(m.id)).length
