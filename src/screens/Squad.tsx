import { useState } from 'react'
import { PLAYER_BY_ID, TEAM_BY_ID } from '../data'
import { AppShell } from '../components/AppShell'
import { PlayerProfile } from '../components/PlayerProfile'
import { PlayerTable } from '../components/PlayerTable'
import { Card } from '../components/ui'
import { useGame } from '../store/gameStore'

export function Squad() {
  const userTeam = useGame((s) => s.userTeam)
  const [sel, setSel] = useState<string | null>(null)
  if (!userTeam) return null
  const team = TEAM_BY_ID[userTeam]
  const players = team.roster.map((id) => PLAYER_BY_ID[id])
  return (
    <AppShell crumb={sel ? PLAYER_BY_ID[sel].ign : undefined}>
      <div className="grid gap-5 p-6 xl:grid-cols-[minmax(0,1fr)_480px]">
        <Card title={`${team.name} 선수단`}>
          <PlayerTable players={players} selected={sel} onSelect={(p) => setSel(p.id === sel ? null : p.id)} />
          <p className="mt-3 text-xs text-[#785a28]">헤더를 눌러 정렬하고, 선수를 선택하면 상세 프로필이 열립니다.</p>
        </Card>
        <div>{sel ? <PlayerProfile key={sel} playerId={sel} onClose={() => setSel(null)} /> : <Card><p className="text-sm text-[#a09b8c]">선수를 선택하세요.</p></Card>}</div>
      </div>
    </AppShell>
  )
}
