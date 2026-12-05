import { useMemo, useState } from 'react'
import { TEAM_BY_ID } from '../data'
import { AppShell } from '../components/AppShell'
import { CoachCard } from '../components/CoachCard'
import { CondMeter } from '../components/Condition'
import { PlayerProfile } from '../components/PlayerProfile'
import { PlayerAvatar } from '../components/Portraits'
import { Card } from '../components/ui'
import { coachOf } from '../engine/coach'
import { condOf } from '../engine/condition'
import { FOCUS, ageOf, effectiveOverall, growthOf, potentialOf, stars, type TrainFocus } from '../engine/development'
import { clubPlayers, useGame } from '../store/gameStore'

const ROLE_KO: Record<string, string> = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서폿' }
const ORDER = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']

/** Development: weekly training focus for first-team and academy players, growth report, prospect scouting by potential. */
export function Academy() {
  const { userTeam, rookies, growth, training, setTraining, condition, year } = useGame()
  const [sel, setSel] = useState<string | null>(null)
  const squad = useMemo(() => (userTeam ? clubPlayers(userTeam, rookies) : []), [userTeam, rookies])
  if (!userTeam) return null
  const coach = coachOf(userTeam)
  const main = squad.filter((p) => p.squad !== 'academy').sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role))
  const acad = squad.filter((p) => p.squad === 'academy').sort((a, b) => potentialOf(b, year) - potentialOf(a, year))

  const Row = ({ p }: { p: (typeof squad)[number] }) => {
    const g = growthOf(growth, p.id), gain = Object.values(g).reduce((a, v) => a + (v ?? 0), 0)
    const pot = potentialOf(p, year)
    return (
      <tr className={`cursor-pointer ${sel === p.id ? 'sel' : ''}`} onClick={() => setSel(sel === p.id ? null : p.id)}>
        <td>{ROLE_KO[p.role]}</td>
        <td><span className="flex items-center gap-2"><PlayerAvatar playerId={p.id} size={26} /><b className="text-[#f0e6d2]">{p.placeholder ? '미정' : p.ign}</b>{p.virtual && <span className="text-[10px] text-fuchsia-300">신인</span>}</span></td>
        <td className="text-center">{ageOf(p, year)}</td>
        <td className="text-center font-bold text-[#0ac8b9]">{effectiveOverall(p, growth)}</td>
        <td className="text-center text-[#c8aa6e]" title={`잠재력 ${pot}`}>{'★'.repeat(Math.floor(stars(pot)))}{stars(pot) % 1 ? '½' : ''}</td>
        <td className="text-center">{gain ? <span className={gain > 0 ? 'text-[#0ac8b9]' : 'text-[#ff8a8a]'}>{gain > 0 ? '+' : ''}{gain}</span> : <span className="text-[#5b5a56]">-</span>}</td>
        <td><CondMeter cond={condOf(condition, p.id)} /></td>
        <td onClick={(e) => e.stopPropagation()}>
          <select className="rounded-md border border-white/10 bg-[#0a1220] px-2 py-1 text-xs text-[#f0e6d2]" value={training[p.id] ?? 'auto'} onChange={(e) => setTraining(p.id, e.target.value as TrainFocus)}>
            {FOCUS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </td>
      </tr>
    )
  }
  const head = <thead><tr><th>포지션</th><th>선수</th><th className="text-center">나이</th><th className="text-center">OVR</th><th className="text-center">잠재력</th><th className="text-center">성장</th><th>컨디션</th><th>훈련</th></tr></thead>

  return (
    <AppShell crumb={sel ? squad.find((p) => p.id === sel)?.ign : undefined}>
      <div className="grid gap-5 p-6 xl:grid-cols-[minmax(0,1fr)_480px]">
        <div className="space-y-5">
          {coach && <Card title="코치진"><CoachCard coach={coach} /></Card>}
          <Card title={`1군 훈련 — ${TEAM_BY_ID[userTeam].name}`}>
            <div className="overflow-x-auto"><table className="lol-table w-full text-sm">{head}<tbody>{main.map((p) => <Row key={p.id} p={p} />)}</tbody></table></div>
          </Card>
          <Card title={`육성 선수단 (${acad.length}명)`}>
            <div className="overflow-x-auto"><table className="lol-table w-full text-sm">{head}<tbody>{acad.map((p) => <Row key={p.id} p={p} />)}</tbody></table></div>
            <p className="mt-3 text-xs text-[#a09b8c]">훈련을 지정하면 라운드가 끝날 때마다 해당 능력치가 오를 수 있습니다(나이가 어리고 잠재력 여유가 클수록, 육성 능력치가 높은 감독일수록 잘 큽니다). 훈련하면 컨디션이 줄고 휴식은 컨디션을 더 회복합니다. 다른 구단 선수는 성장하지 않습니다.</p>
          </Card>
        </div>
        <div>{sel ? <PlayerProfile key={sel} playerId={sel} onClose={() => setSel(null)} /> : <Card><p className="text-sm text-[#a09b8c]">선수를 선택하면 능력치와 잠재력을 볼 수 있습니다.</p></Card>}</div>
      </div>
    </AppShell>
  )
}
