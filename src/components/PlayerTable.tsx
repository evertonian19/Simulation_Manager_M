import { PLAYER_BY_ID, TEAM_BY_ID, proName } from '../data'
import { ATTR_LABEL, playerTags, signature } from '../engine/playerInsight'
import { condOf, readiness } from '../engine/condition'
import { effectiveAttrs, effectiveOverall } from '../engine/development'
import { useGame } from '../store/gameStore'
import { CondMeter } from './Condition'
import { DataTable, type Col } from './ui'
import { ChampIcon, PlayerAvatar, TeamBadge } from './Portraits'
import type { Player, PlayerAttrs } from '../types'
import { CHAMP_BY_ID } from '../data'

const ROLE_KO: Record<string, string> = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서폿' }
const ROLE_ORDER = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
const ATTRS = Object.keys(ATTR_LABEL) as (keyof PlayerAttrs)[]
const attrCls = (v: number) => (v >= 85 ? 'text-[#0ac8b9] font-bold' : v >= 70 ? 'text-[#f0e6d2]' : v < 55 ? 'text-[#ff8a8a]' : 'text-[#a09b8c]')

/** FM-style player table. `mode` picks the column set: attributes (squad/scouting) or signature champions (opposition). */
export function PlayerTable({ players, selected, onSelect, mode = 'attrs', showTeam = false }: {
  players: Player[]; selected?: string | null; onSelect?: (p: Player) => void; mode?: 'attrs' | 'champs'; showTeam?: boolean
}) {
  const condition = useGame((s) => s.condition)
  const growth = useGame((s) => s.growth)
  players = players.map((p) => (growth[p.id] ? { ...p, attrs: effectiveAttrs(p, growth), overall: effectiveOverall(p, growth) } : p))
  const cols: Col<Player>[] = [
    { key: 'role', label: '포지션', value: (p) => ROLE_ORDER.indexOf(p.role), render: (p) => ROLE_KO[p.role] },
    { key: 'name', label: '선수', value: (p) => p.ign, render: (p) => <span className="flex items-center gap-2"><PlayerAvatar playerId={p.id} size={28} /><b className="text-[#f0e6d2]">{showTeam ? proName(p) : p.ign}</b>{p.placeholder && <span className="text-[10px] text-amber-400">미정</span>}</span> },
    ...(showTeam ? [{ key: 'team', label: '팀', value: (p: Player) => TEAM_BY_ID[p.team].short, render: (p: Player) => <TeamBadge id={p.team} size={22} /> } as Col<Player>] : []),
    { key: 'ovr', label: 'OVR', align: 'center', value: (p) => p.overall, render: (p) => <b className="text-[#0ac8b9]">{p.overall}</b> },
    { key: 'cond', label: '컨디션', value: (p) => readiness(condOf(condition, p.id)), render: (p) => <CondMeter cond={condOf(condition, p.id)} showMorale /> },
  ]
  if (mode === 'attrs') {
    for (const k of ATTRS) cols.push({ key: k, label: ATTR_LABEL[k], align: 'center', value: (p) => p.attrs[k], render: (p) => <span className={attrCls(p.attrs[k])}>{p.attrs[k]}</span> })
    cols.push({ key: 'tags', label: '특징', render: (p) => <span className="text-xs text-[#c8aa6e]">{playerTags(p).slice(0, 2).map((t) => t.text).join(' · ')}</span> })
  } else {
    cols.push({ key: 'sig', label: '주력 챔피언', render: (p) => <span className="flex gap-1.5">{signature(p, 3).map((s) => <span key={s.champId} className="flex items-center gap-1" title={`${CHAMP_BY_ID[s.champId]?.name} · ${s.games}게임 · 승률 ${s.winRate}%`}><ChampIcon id={s.champId} size={26} /><span className="text-[10px] text-[#a09b8c]">{s.games || ''}</span></span>)}</span> })
    cols.push({ key: 'tags', label: '특징', render: (p) => <span className="text-xs text-[#c8aa6e]">{playerTags(p).slice(0, 2).map((t) => t.text).join(' · ')}</span> })
  }
  return <DataTable rows={players} cols={cols} rowKey={(p) => p.id} selected={selected} onSelect={onSelect} defaultSort="role" desc={false} />
}
export { PLAYER_BY_ID }
