import { CHAMP_BY_ID, PROFILES, SEASON, TEAM_BY_ID } from '../data'
import { coachOf } from '../engine/coach'
import { ageOf, effectiveAttrs, effectiveOverall, growthOf, potentialOf, stars, ATTR_KO } from '../engine/development'
import { eccentricityOf } from '../engine/rookies'
import { useGame } from '../store/gameStore'
import { usePlayer } from '../store/usePlayer'
import { playerTags, signature, statLines, ATTR_LABEL } from '../engine/playerInsight'
import { useState } from 'react'
import { ChampIcon, PlayerAvatar, TeamBadge } from './Portraits'
import { AttrRadar } from './RadarChart'
import type { PlayerAttrs } from '../types'

const ROLE_KO: Record<string, string> = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서폿' }
const TAG_STYLE = { strength: 'border-[#0ac8b9] text-[#0ac8b9]', weakness: 'border-[#c1444a] text-[#ff8a8a]', info: 'border-[#785a28] text-[#c8aa6e]' }

const Fact = ({ label, value }: { label: string; value: string | number | null | undefined }) => (
  <div><p className="text-[10px] uppercase tracking-wider text-[#a09b8c]">{label}</p><p className="text-sm font-semibold text-[#f0e6d2]">{value ?? '-'}</p></div>
)

export function PlayerProfile({ playerId, compact = false, onClose }: { playerId: string; compact?: boolean; onClose?: () => void }) {
  const base = usePlayer(playerId)
  const growth = useGame((s) => s.growth), year = useGame((s) => s.year), userTeam = useGame((s) => s.userTeam)
  if (!base) return null
  const p = { ...base, attrs: effectiveAttrs(base, growth), overall: effectiveOverall(base, growth) }
  const team = TEAM_BY_ID[p.team]
  const info = PROFILES[p.id] ?? PROFILES[p.ign] ?? {}
  const tags = playerTags(p)
  const sig = signature(p, 3)
  const lines = statLines(p)
  const season = p.statsSeason ? `20${p.statsSeason.slice(1) === '16' ? '26' : p.statsSeason.slice(1) === '15' ? '25' : '24'}` : null
  const pool = Object.entries(p.pool).sort((a, b) => (p.poolStats?.[b[0]]?.games ?? 0) - (p.poolStats?.[a[0]]?.games ?? 0) || b[1] - a[1])
  const age = base.age != null ? ageOf(base, year) : info.birthYear ? SEASON - info.birthYear + year : null
  const mine = base.team === userTeam
  const dev = coachOf(userTeam)?.attrs.development ?? 55
  const pot = potentialOf(base, year), blur = mine && dev < 60 ? Math.round((60 - dev) / 6) : 0
  const gains = Object.entries(growthOf(growth, base.id)).filter(([, v]) => v)
  const ecc = eccentricityOf({ ign: base.ign, eccentricity: base.eccentricity, attrs: p.attrs })

  return (
    <div className="lol-frame relative p-4 text-[#f0e6d2]">
      {onClose && <button onClick={onClose} aria-label="닫기" className="absolute right-3 top-3 text-[#a09b8c] hover:text-[#f0e6d2]">✕</button>}
      <div className="flex items-center gap-4">
        {compact ? <PlayerAvatar playerId={p.id} size={64} /> : <ProfilePhoto ign={p.ign} fallback={<PlayerAvatar playerId={p.id} size={84} />} />}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2"><TeamBadge id={team.id} size={20} /><span className="text-xs text-[#a09b8c]">{team.name}</span></div>
          <h3 className="text-2xl font-black">{p.ign} <span className="text-sm font-normal text-[#c8aa6e]">{ROLE_KO[p.role]}</span></h3>
          {p.placeholder && <span className="text-[11px] text-amber-400">공식 발표된 선수 없음 · 추정치</span>}
          {p.noRecord && <span className="text-[11px] text-amber-400">프로 경기 기록 없음 · 능력치는 추정치</span>}
          {!p.placeholder && !p.confirmed && <span className="text-[11px] text-amber-400">로스터 미확정</span>}
          {season && season !== '2026' && <span className="text-[11px] text-amber-400">2026 기록 없음 · {season} 시즌 기록 기준</span>}
          {p.clShare >= 0.3 && <span className="ml-2 text-[11px] text-amber-400">2군(CL) 기록 {Math.round(p.clShare * 100)}% · 능력치 하향 보정</span>}
          {p.stats && p.sampleSize < 30 && <span className="ml-2 text-[11px] text-amber-400">표본 적음 ({p.sampleSize}경기)</span>}
        </div>
        <div className={`text-right ${onClose ? "mr-7" : ""}`}><p className="text-[10px] tracking-widest text-[#a09b8c]">OVR</p><p className="text-5xl font-black leading-none text-[#c8aa6e]">{p.overall}</p></div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-3 border-y border-[#3c3c41] py-2">
        <Fact label="본명" value={info.realName ?? base.realName} />
        <Fact label="나이" value={age !== null ? `${age}세 (${info.birthYear}년생)` : null} />
        <Fact label="국적" value={info.nationality} />
      </div>

      <div className={`mt-3 grid gap-3 ${compact ? '' : 'md:grid-cols-2'}`}>
        <div>
          <AttrRadar attrs={p.attrs} height={compact ? 190 : 230} color={team.color} />
          <div className="mb-2 flex items-center justify-between rounded-md bg-white/5 px-3 py-1.5 text-xs">
            <span className="text-[#a09b8c]">잠재력</span>
            <span className="font-bold text-[#c8aa6e]" title={blur ? '육성 능력치가 낮은 감독은 유망주의 잠재력을 정확히 보지 못합니다' : undefined}>
              {'★'.repeat(Math.floor(stars(pot)))}{stars(pot) % 1 ? '½' : ''} <span className="font-normal text-[#a09b8c]">{blur ? `(${pot - blur}~${pot + blur})` : pot}</span>
            </span>
            <span className="text-[#a09b8c]">기행</span>
            <span className="font-bold text-fuchsia-300">{ecc}</span>
          </div>
          {gains.length > 0 && <p className="mb-2 text-[11px] text-[#0ac8b9]">훈련 성과: {gains.map(([k, v]) => `${ATTR_KO[k as keyof PlayerAttrs]} ${(v as number) > 0 ? '+' : ''}${v}`).join(' · ')}</p>}
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            {(Object.keys(ATTR_LABEL) as (keyof PlayerAttrs)[]).map((k) => (
              <div key={k} className="flex items-center gap-2 text-xs"><span className="w-12 text-[#a09b8c]">{ATTR_LABEL[k]}</span>
                <div className="h-1.5 flex-1 bg-[#1e2328]"><div className="h-1.5" style={{ width: `${p.attrs[k]}%`, background: team.color }} /></div><span className="w-6 text-right">{p.attrs[k]}</span></div>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div>
            <p className="mb-1 text-[10px] uppercase tracking-wider text-[#a09b8c]">강점 / 약점</p>
            <div className="flex flex-wrap gap-1.5">{tags.map((t) => <span key={t.text} className={`border px-2 py-0.5 text-xs ${TAG_STYLE[t.kind]}`}>{t.text}</span>)}</div>
          </div>
          {p.stats && <div>
            <p className="mb-1 text-[10px] uppercase tracking-wider text-[#a09b8c]">시그니처 챔피언</p>
            <div className="flex gap-3">
              {sig.map((s) => (
                <div key={s.champId} className="text-center"><ChampIcon id={s.champId} size={52} ring="#c8aa6e" />
                  <p className="mt-1 text-[11px]">{CHAMP_BY_ID[s.champId]?.name}</p><p className="text-[11px] font-bold text-[#c8aa6e]">{s.mastery}</p>
                  {s.games > 0 && <p className="text-[10px] text-[#a09b8c]">{s.games}게임 {s.winRate}%</p>}</div>
              ))}
            </div>
          </div>}
          <div>
            <p className="mb-1 text-[10px] uppercase tracking-wider text-[#a09b8c]">{ROLE_KO[p.role]} {season ?? ''} 시즌 기록</p>
            {lines.length ? (
              <div className="grid grid-cols-4 gap-1.5 text-center">
                {lines.map((l) => (
                  <div key={l.label} className="border border-[#3c3c41] py-1" title={l.hint}><p className="text-[10px] text-[#a09b8c]">{l.label}</p><p className="text-sm font-bold">{l.value}</p></div>
                ))}
              </div>
            ) : <p className="text-xs text-[#a09b8c]">기록 없음</p>}
          </div>
        </div>
      </div>

      {!compact && (
        <div className="mt-3">
          <p className="mb-1 text-[10px] uppercase tracking-wider text-[#a09b8c]">{p.stats ? `챔피언 풀 (${pool.length}개 · 많이 한 순, 숫자는 숙련도)` : '추정 챔피언 풀 (같은 포지션 선수들의 평균 선택)'}</p>
          <div className="flex flex-wrap gap-1.5">
            {pool.map(([cid, m]) => {
              const e = p.poolStats?.[cid]
              return (
                <div key={cid} className="relative" title={e ? `${CHAMP_BY_ID[cid]?.name} · ${e.games}게임 ${Math.round((e.wins / e.games) * 100)}% · KDA ${e.kda}` : CHAMP_BY_ID[cid]?.name}>
                  <ChampIcon id={cid} size={36} /><span className="absolute -bottom-1 right-0 bg-black/80 px-0.5 text-[9px] text-[#c8aa6e]">{m}</span>
                  {e && <span className="absolute -top-1 left-0 bg-black/80 px-0.5 text-[9px] text-[#a09b8c]">{e.games}</span>}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

/** Original-ratio photo (public/photos/original/<ign>.jpg); falls back to the round avatar when it is missing. */
function ProfilePhoto({ ign, fallback }: { ign: string; fallback: React.ReactNode }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <>{fallback}</>
  return (
    <img src={`/photos/original/${encodeURIComponent(ign.toLowerCase())}.jpg`} alt={ign} onError={() => setFailed(true)}
      className="h-28 w-24 rounded-md border border-[#785a28] object-cover" style={{ objectPosition: 'center 20%' }} />
  )
}
