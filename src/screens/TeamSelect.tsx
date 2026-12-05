import { useEffect, useMemo, useState } from 'react'
import { audio } from '../audio/audio'
import { PLAYER_BY_ID, TEAMS } from '../data'
import { PlayerAvatar, TeamLogo } from '../components/Portraits'
import { PlayerProfile } from '../components/PlayerProfile'
import { useGame } from '../store/gameStore'
import '../styles/draft.css'

const ROLE_KO: Record<string, string> = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서폿' }

export function TeamSelect() {
  const newGame = useGame((s) => s.newGame)
  const season = useGame((s) => s.season)
  const go = useGame((s) => s.go)
  const [idx, setIdx] = useState(0)
  const [locking, setLocking] = useState(false)
  const [profile, setProfile] = useState<string | null>(null)
  const team = TEAMS[idx]
  const players = useMemo(() => team.roster.map((id) => PLAYER_BY_ID[id]), [team])
  const ovr = Math.round(players.reduce((a, p) => a + p.overall, 0) / players.length)
  const unsure = players.some((p) => !p.confirmed)

  const pick = (i: number) => { if (locking) return; audio.sfx('click'); setIdx(i); setProfile(null) }
  const lockIn = () => {
    if (locking) return
    if (season && !confirm('새 게임을 시작하면 기존 저장이 지워집니다. 계속할까요?')) return
    setLocking(true)
    audio.unlock(); audio.sfx('lockin')
    setTimeout(() => newGame(team.id), 900)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') pick((idx + 1) % TEAMS.length)
      else if (e.key === 'ArrowLeft') pick((idx - 1 + TEAMS.length) % TEAMS.length)
      else if (e.key === 'Enter') lockIn()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="lol" style={{ ['--tc' as string]: team.color + 'aa' }}>
      {locking && <div className="fx-flash" />}
      <div className="mx-auto flex max-w-6xl flex-col px-4 py-6">
        <div className="mb-4 text-center">
          <p className="lol-title text-xs">LCK 2027</p>
          <h1 className="lol-title text-3xl font-black text-[#f0e6d2]">팀을 선택하세요</h1>
        </div>

        {/* stage: the selected team */}
        <div key={team.id} className="stage stage-in p-6">
          <div className="watermark"><TeamLogo id={team.id} size={340} /></div>
          <div className="relative flex flex-wrap items-center gap-6">
            <TeamLogo id={team.id} size={150} />
            <div className="min-w-[220px] flex-1">
              <h2 className="text-3xl font-black text-[#f0e6d2]">{team.name}</h2>
              <p className="lol-title mt-1 text-sm">{team.short}</p>
              <div className="mt-3 flex items-end gap-2"><span className="text-5xl font-black text-[#c8aa6e]">{ovr}</span><span className="pb-1 text-xs text-[#a09b8c]">팀 OVR</span></div>
              {unsure && <p className="mt-2 text-xs text-amber-400">* 일부 선수는 미확정/루머 로스터입니다 (src/data/players.json)</p>}
            </div>
          </div>
          <div className="relative mt-5 grid grid-cols-5 gap-3">
            {players.map((p) => (
              <button key={p.id} onClick={() => { audio.sfx('click'); setProfile(profile === p.id ? null : p.id) }} className={`player-card px-2 pb-3 pt-3 ${profile === p.id ? 'sel' : ''}`}>
                <div className="flex justify-center"><PlayerAvatar playerId={p.id} size={64} /></div>
                <p className="mt-2 truncate text-base font-bold text-[#f0e6d2]">{p.ign}</p>
                <p className="text-[11px] text-[#a09b8c]">{ROLE_KO[p.role]}{!p.confirmed ? ' · 미확정' : ''}</p>
                <p className="mt-1 text-2xl font-black text-[#0ac8b9]">{p.overall}</p>
              </button>
            ))}
          </div>
        </div>

        {profile && <div className="stage-in mt-3"><PlayerProfile playerId={profile} onClose={() => setProfile(null)} /></div>}

        {/* strip of teams */}
        <div className="mt-8 flex flex-wrap justify-center gap-2 px-2 pb-6 pt-4">
          {TEAMS.map((t, i) => (
            <button key={t.id} onClick={() => pick(i)} className={`team-card ${i === idx ? 'sel' : ''}`} style={{ ['--tc' as string]: t.color }} aria-label={t.name}>
              <TeamLogo id={t.id} size={64} />
              <span className="lol-title text-sm font-bold text-[#f0e6d2]">{t.short}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col items-center gap-3">
          <button className="lol-btn" onClick={lockIn} disabled={locking}>{locking ? '...' : '팀 선택'}</button>
          {season && <button className="text-sm text-[#a09b8c] underline hover:text-[#f0e6d2]" onClick={() => go('dashboard')}>저장된 게임 이어하기</button>}
          <p className="text-[11px] text-[#5b5a56]">← → 키로 팀 이동, Enter로 선택</p>
        </div>
      </div>
    </div>
  )
}
