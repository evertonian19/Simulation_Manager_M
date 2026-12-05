import type { ReactNode } from 'react'
import { allSeries } from '../engine/calendar'
import { TEAM_BY_ID } from '../data'
import { ChampIcon, TeamLogo } from '../components/Portraits'
import { Btn, Card, fmtDur, k } from '../components/ui'
import { GoldGraph } from '../components/GoldGraph'
import { DRAGON_KEY, MONSTER_ART } from '../components/monsters'
import { matchRating } from '../engine/psyche'
import { KillMap } from '../components/KillMap'
import { useGame } from '../store/gameStore'
import '../styles/postmatch.css'

export function PostMatch() {
  const { result: r, live, finishGame } = useGame()
  if (!r || !live) return null
  const f = r.frames[r.frames.length - 1]
  const winTeam = r.winner === 'blue' ? r.blueTeamId : r.redTeamId
  const games = [...live.games.map((g) => g.winner), winTeam]
  const wins = (id: string) => games.filter((w) => w === id).length
  const series = useGame.getState().season
  const s = (series ? allSeries(series.cal) : []).find((x) => x.id === live.seriesId)
  const need = s ? Math.ceil(s.bestOf / 2) : 2
  const over = wins(live.blue) >= need || wins(live.red) >= need
  const maxDmg = Math.max(...r.parts.map((p) => p.dmgDealt))
  const mvp = r.parts[r.mvp]
  const rating = (i: number) => matchRating(r.parts[i], r.parts, r.mvp)
  // highlights: first blood, triple kills or better, the first three shutdowns and every rare scene, in time order
  let shutdowns = 0, teleports = 0, flashes = 0
  const moments = r.events.filter((e) => {
    if (!e.rare) return false
    if (e.rare === 'shutdown') return ++shutdowns <= 3
    if (e.rare === 'tp') return ++teleports <= 2
    if (e.rare === 'flash') return ++flashes <= 2
    return true
  }).sort((a, b) => a.t - b.t)
  const rc = (v: number) => (v >= 8 ? '#3ee0d1' : v >= 7 ? '#7bd88f' : v >= 6 ? '#e0bf7a' : '#ff8a91')

  const rows = (side: 'blue' | 'red') => r.parts.filter((p) => p.side === side).map((p) => (
    <tr key={p.idx} className={`border-t border-zinc-800 ${p.idx === r.mvp ? 'bg-amber-900/20' : ''}`}>
      <td className="py-1.5"><ChampIcon id={p.champId} size={30} /></td>
      <td className="font-semibold">{p.ign}{p.idx === r.mvp && <span className="ml-1 rounded bg-amber-500 px-1 text-[10px] text-black">MVP</span>}</td>
      <td className="text-center">{p.kills}/{p.deaths}/{p.assists}</td>
      <td className="text-center text-zinc-400">{((p.kills + p.assists) / Math.max(1, p.deaths)).toFixed(1)}</td>
      <td className="text-center">{p.cs}</td><td className="text-center text-amber-300">{k(p.gold)}</td>
      <td className="w-40"><div className="flex items-center gap-1"><div className="h-2 flex-1 rounded bg-zinc-800"><div className="h-2 rounded bg-rose-500" style={{ width: `${(p.dmgDealt / maxDmg) * 100}%` }} /></div><span className="w-10 text-right text-xs">{k(p.dmgDealt)}</span></div></td>
      <td className="text-center text-xs text-zinc-400">{Math.round(p.dmgShare * 100)}%</td>
      <td className="text-center text-xs text-zinc-400">{k(p.dmgTaken)}</td><td className="text-center text-xs">{Math.round(p.killParticipation * 100)}%</td><td className="text-center text-xs">{p.vision}</td>
      <td className="text-center font-bold" style={{ color: rc(rating(p.idx)) }}>{rating(p.idx).toFixed(1)}</td>
    </tr>
  ))
  const head = <thead className="text-xs text-zinc-500"><tr><th /><th className="text-left">선수</th><th>K/D/A</th><th>KDA</th><th>CS</th><th>골드</th><th className="text-left">딜량</th><th>딜비중</th><th>받은피해</th><th>킬관여</th><th>시야</th><th>평점</th></tr></thead>

  // ---- broadcast-style summary (game stats on the left, damage and gold lead on the right) ----
  const sum = (sd: 'blue' | 'red', key: 'kills' | 'deaths' | 'assists') => r.parts.filter((p) => p.side === sd).reduce((a, p) => a + p[key], 0)
  const elders = (sd: 'blue' | 'red') => r.events.filter((e) => e.type === 'elder' && e.side === sd).length
  const Mon = ({ art, n, label }: { art: string[]; n?: number; label: string }) => (
    <span className="pm-mons">{art.length ? art.map((a, i) => <img key={i} src={a} alt={label} title={label} />) : n ? Array.from({ length: n }, (_, i) => <img key={i} src={MONSTER_ART[label]} alt={label} />) : <i>—</i>}</span>
  )
  const stat = (label: string, cell: (sd: 'blue' | 'red', i: number) => ReactNode, cls = '') => (
    <div className={`pm-row ${cls}`}><div className="pm-l">{cell('blue', 0)}</div><span className="pm-k">{label}</span><div className="pm-r">{cell('red', 1)}</div></div>
  )
  const dmg = (sd: 'blue' | 'red') => r.parts.filter((p) => p.side === sd).map((p) => (
    <div key={p.idx} className={`pm-dmg ${sd}`}>
      <ChampIcon id={p.champId} size={40} />
      <div className="pm-dmg-in">
        <b>{p.ign}{p.idx === r.mvp && <em>MVP</em>}</b>
        <span>{k(p.dmgDealt)}</span>
        <i style={{ width: `${(p.dmgDealt / maxDmg) * 100}%` }} />
      </div>
    </div>
  ))
  const resultOf = (sd: 'blue' | 'red') => (r.winner === sd ? 'WIN' : 'LOSS')

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <div className="pm-board">
        <div className="pm-top">
          <div className={`pm-team blue ${r.winner === 'blue' ? 'win' : 'loss'}`}>
            <TeamLogo id={r.blueTeamId} size={52} /><b>{TEAM_BY_ID[r.blueTeamId].short}</b><strong>{wins(r.blueTeamId)}</strong><em>{resultOf('blue')}</em>
          </div>
          <div className="pm-time"><small>GAME TIME</small><b>{fmtDur(r.duration)}</b></div>
          <div className={`pm-team red ${r.winner === 'red' ? 'win' : 'loss'}`}>
            <em>{resultOf('red')}</em><strong>{wins(r.redTeamId)}</strong><b>{TEAM_BY_ID[r.redTeamId].short}</b><TeamLogo id={r.redTeamId} size={52} />
          </div>
        </div>
        <div className="pm-body">
          <div className="pm-stats">
            <h3>GAME STATS</h3>
            {stat('KDA', (sd) => <b>{sum(sd, 'kills')}/{sum(sd, 'deaths')}/{sum(sd, 'assists')}</b>)}
            {stat('GOLD', (_, i) => <b>{k(f.teamGold[i])}</b>)}
            {stat('TOWERS', (_, i) => <b>{f.towers[i]}</b>)}
            {stat('HERALDS', (_, i) => <Mon art={[]} n={f.heralds[i]} label="herald" />)}
            {stat('DRAKES', (sd) => <Mon art={(r.dragonBy?.[sd] ?? []).map((t) => MONSTER_ART[DRAGON_KEY[t]] ?? '')} label="drake" />)}
            {stat('ELDERS', (sd) => <Mon art={[]} n={elders(sd)} label="elder" />)}
            {stat('BARONS', (_, i) => <Mon art={[]} n={f.barons[i]} label="baron" />)}
            {stat('BANS', (sd) => <span className="pm-bans">{live.draft.bans[sd].filter(Boolean).map((id, i) => <ChampIcon key={i} id={id} size={30} />)}</span>, 'bans')}
          </div>
          <div className="pm-right">
            <h3>TOTAL DAMAGE DEALT</h3>
            <div className="pm-dmgs"><div>{dmg('blue')}</div><div>{dmg('red')}</div></div>
            <h3>GOLD DIFFERENCE</h3>
            <GoldGraph result={r} upTo={r.duration} height={170} />
          </div>
        </div>
        <div className="pm-foot"><span>{TEAM_BY_ID[live.blue].short} {wins(live.blue)} : {wins(live.red)} {TEAM_BY_ID[live.red].short}{over ? ' · 시리즈 종료' : ''}</span><span>{live.games.length + 1}세트 · 패치 {r.patchId} · MVP {mvp.ign}</span></div>
      </div>
      {moments.length > 0 && (
        <Card title="하이라이트 · 희귀 장면">
          <ul className="space-y-1 text-sm">
            {moments.map((e, i) => (
              <li key={i} className="flex gap-3"><span className="w-12 shrink-0 text-right text-zinc-500">{fmtDur(e.t)}</span>
                <span className={e.side === 'blue' ? 'text-sky-300' : 'text-red-300'}>{e.rare === 'firstblood' ? `🩸 퍼스트 블러드 - ${e.text}` : e.text}</span></li>
            ))}
          </ul>
        </Card>
      )}
      <Card title={`${TEAM_BY_ID[r.blueTeamId].name} (블루)`}><div className="overflow-x-auto"><table className="w-full text-sm">{head}<tbody>{rows('blue')}</tbody></table></div></Card>
      <Card title={`${TEAM_BY_ID[r.redTeamId].name} (레드)`}><div className="overflow-x-auto"><table className="w-full text-sm">{head}<tbody>{rows('red')}</tbody></table></div></Card>
      <Card title="킬 히트맵"><KillMap result={r} /></Card>
      <div className="text-center"><Btn onClick={finishGame}>{over ? '시리즈 종료 → 선수 평점 · 대화' : '다음 → 선수 평점 · 대화'}</Btn></div>
    </div>
  )
}
