import { useMemo, useState } from 'react'
import { PLAYERS, PLAYER_BY_ID, TEAMS } from '../data'
import { AppShell } from '../components/AppShell'
import { PlayerProfile } from '../components/PlayerProfile'
import { PlayerTable } from '../components/PlayerTable'
import { Card } from '../components/ui'

const ROLES = [['', '전체 포지션'], ['TOP', '탑'], ['JGL', '정글'], ['MID', '미드'], ['ADC', '원딜'], ['SUP', '서폿']]

export function Scouting() {
  const [role, setRole] = useState(''), [team, setTeam] = useState(''), [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const rows = useMemo(() => PLAYERS.filter((p) => (!role || p.role === role) && (!team || p.team === team) && (!q || p.ign.toLowerCase().includes(q.toLowerCase()))), [role, team, q])
  const field = 'border border-[#3c3c41] bg-[#010a13] px-2 py-1 text-sm text-[#f0e6d2] outline-none focus:border-[#c8aa6e]'
  return (
    <AppShell crumb={sel ? PLAYER_BY_ID[sel].ign : undefined}>
      <div className="grid gap-5 p-6 xl:grid-cols-[minmax(0,1fr)_480px]">
        <Card title={`리그 선수 (${rows.length})`}>
          <div className="mb-3 flex flex-wrap gap-2">
            <select className={field} value={role} onChange={(e) => setRole(e.target.value)}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <select className={field} value={team} onChange={(e) => setTeam(e.target.value)}><option value="">전체 팀</option>{TEAMS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            <input className={`${field} ml-auto`} placeholder="선수 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <PlayerTable players={rows} showTeam selected={sel} onSelect={(p) => setSel(p.id === sel ? null : p.id)} />
        </Card>
        <div>{sel ? <PlayerProfile key={sel} playerId={sel} onClose={() => setSel(null)} /> : <Card><p className="text-sm text-[#a09b8c]">선수를 선택하면 상세 프로필이 열립니다.</p></Card>}</div>
      </div>
    </AppShell>
  )
}
