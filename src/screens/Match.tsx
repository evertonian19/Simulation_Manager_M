import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DDRAGON_VERSION, SEASON, TEAM_BY_ID } from '../data'
import { CondMeter } from '../components/Condition'
import { ChampIcon, TeamBadge } from '../components/Portraits'
import { GoldGraph } from '../components/GoldGraph'
import { Minimap } from '../components/Minimap'
import { MatchIntro } from '../components/MatchIntro'
import { DRAGON_KEY, MONSTER_ART } from '../components/monsters'
import { Btn, Card, fmtDur, k } from '../components/ui'
import { itemIcon, itemName } from '../engine/items'
import type { GameEvent, MatchResult } from '../engine/matchSim'
import { activeEvent } from '../engine/calendar'
import { useGame } from '../store/gameStore'
import '../styles/draft.css'
import '../styles/match.css'

const SPEEDS = [1, 2, 4, 8]
type Side = 'blue' | 'red'
interface Banner { key: number; text: string; side: Side; epic: boolean }

const DRAKE_RE = /(화염|대지|바다|바람|마법공학|화학공학)/
const isBanner = (e: GameEvent) => e.big || e.type === 'baron' || e.type === 'elder'

function ItemSlot({ id }: { id?: number }) {
  return id
    ? <img className="mh-item" src={itemIcon(id, DDRAGON_VERSION)} alt="" title={itemName(id)} loading="lazy" />
    : <span className="mh-item empty" />
}

function PlayerRow({ r, f, i, t }: { r: MatchResult; f: MatchResult['frames'][number]; i: number; t: number }) {
  const p = r.parts[i]
  const dead = t >= f.deadFrom[i] && t < f.respawnAt[i]
  const items = f.items[i]
  return (
    <div className={`mh-row ${p.side} ${dead ? 'dead' : ''}`}>
      <div className="mh-portrait">
        <ChampIcon id={p.champId} size={46} />
        <span className="mh-lv">{f.level[i]}</span>
        {dead && <span className="mh-respawn">{Math.max(0, Math.ceil(f.respawnAt[i] - t))}</span>}
      </div>
      <div className="mh-info">
        <div className="mh-name"><b>{p.ign}</b><CondMeter playerId={p.playerId} compact /><span className="mh-kda">{f.kills[i]}/{f.deaths[i]}/{f.assists[i]}</span></div>
        <div className="mh-items">{Array.from({ length: 6 }, (_, s) => <ItemSlot key={s} id={items[s]} />)}</div>
        <div className="mh-econ"><span>CS {f.cs[i]}</span><span className="gold">{k(f.gold[i])}</span><span className="dmg">{k(f.dmg[i])}</span></div>
      </div>
    </div>
  )
}

export function MatchScreen() {
  const { result, go, year, season, live } = useGame()
  const [intro, setIntro] = useState(true)
  const timeRef = useRef(0)
  const evPtr = useRef(0)
  const firstBlood = useRef(false)
  const [, force] = useState(0)
  const [playing, setPlaying] = useState(false) // starts when the opening is over
  const [speed, setSpeed] = useState(1)
  const [banner, setBanner] = useState<Banner | null>(null)
  const r = result!
  const end = r.duration

  useEffect(() => {
    let last = performance.now(), raf = 0, lastUi = 0
    const loop = (now: number) => {
      const dt = (now - last) / 1000; last = now
      if (playing && timeRef.current < end) timeRef.current = Math.min(end, timeRef.current + dt * 10 * speed) // 1x: 1 game minute = 6 real seconds
      // events that just happened: show the latest important one as a banner
      let pick: GameEvent | null = null
      while (evPtr.current < r.events.length && r.events[evPtr.current].t <= timeRef.current) {
        const e = r.events[evPtr.current++]
        if (e.type === 'kill' && !firstBlood.current) { firstBlood.current = true; pick = { ...e, text: `퍼스트 블러드! ${e.text}`, big: true } }
        else if (isBanner(e)) pick = e
      }
      if (pick) {
        setBanner({ key: evPtr.current, text: pick.text, side: pick.side, epic: ['baron', 'elder', 'nexus', 'inhib', 'steal'].includes(pick.type) || ['throw', 'smite', 'laststand', 'outplay', 'multikill'].includes(pick.rare ?? '') })
      }
      if (now - lastUi > 200) { lastUi = now; force((x) => x + 1) }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, end, r])
  useEffect(() => {
    if (!banner) return
    const id = setTimeout(() => setBanner(null), 3200)
    return () => clearTimeout(id)
  }, [banner])

  const endIntro = useCallback(() => { setIntro(false); setPlaying(true) }, [])
  const skip = () => { timeRef.current = end; evPtr.current = r.events.length; setBanner(null) }

  const t = timeRef.current
  const fi = Math.min(r.frames.length - 1, Math.floor(t / 10))
  const f = r.frames[fi]
  const sec = Math.floor(t)
  const feed = useMemo(() => r.events.filter((e) => e.t <= t).slice(-40).reverse(), [r, sec]) // eslint-disable-line react-hooks/exhaustive-deps
  const recentKills = useMemo(() => r.events.filter((e) => e.type === 'kill' && e.t <= t && t - e.t < 40).slice(-5), [r, sec]) // eslint-disable-line react-hooks/exhaustive-deps
  const drakes = useMemo(() => {
    const of = (side: Side) => r.events.filter((e) => e.type === 'dragon' && e.side === side && e.t <= t && e.text.includes('드래곤 처치')).map((e) => DRAGON_KEY[e.text.match(DRAKE_RE)?.[1] ?? ''] ?? 'fire')
    return { blue: of('blue'), red: of('red') }
  }, [r, sec]) // eslint-disable-line react-hooks/exhaustive-deps
  const finished = t >= end
  const lead = f.teamGold[0] - f.teamGold[1]

  const objectives = (side: Side) => {
    const n = side === 'blue' ? 0 : 1
    const drake = drakes[side]
    return (
      <div className={`mh-objs ${side}`}>
        <span className="mh-obj" title="파괴한 타워"><i>🏰</i>{f.towers[n]}</span>
        <span className="mh-obj" title="드래곤">
          {drake.length ? drake.map((d, i) => <img key={i} src={MONSTER_ART[d]} alt="" className="mh-mon" />) : <i className="mh-none">—</i>}
        </span>
        <span className="mh-obj" title="공허 유충"><img src={MONSTER_ART.grub} alt="" className="mh-mon" />{f.grubs[n]}</span>
        <span className="mh-obj" title="전령"><img src={MONSTER_ART.herald} alt="" className="mh-mon" />{f.heralds[n]}</span>
        <span className="mh-obj" title="바론"><img src={MONSTER_ART.baron} alt="" className="mh-mon" />{f.barons[n]}</span>
      </div>
    )
  }

  const stat = (label: string, a: number | string, b: number | string) => (
    <div className="flex items-center gap-3 text-sm"><b className="w-14 text-right text-sky-300">{a}</b><span className="w-20 text-center text-xs text-zinc-500">{label}</span><b className="w-14 text-red-300">{b}</b></div>
  )

  return (
    <div className="lol mh-wrap">
      {intro && <MatchIntro blue={r.blueTeamId} red={r.redTeamId} year={SEASON + year} stage={season ? activeEvent(season.cal).name : 'LCK'} game={(live?.games.length ?? 0) + 1} onDone={endIntro} />}
      <div className="mh-bar lol-frame">
        <div className="mh-team blue">
          <TeamBadge id={r.blueTeamId} size={36} />
          <div><b>{TEAM_BY_ID[r.blueTeamId].name}</b>{objectives('blue')}</div>
          <span className="mh-gold">{k(f.teamGold[0])}{lead > 0 && <em>+{k(lead)}</em>}</span>
        </div>
        <div className="mh-clock">
          <div className="mh-score"><span className="blue">{f.teamKills[0]}</span><i>:</i><span className="red">{f.teamKills[1]}</span></div>
          <div className="mh-time">{fmtDur(t)}</div>
        </div>
        <div className="mh-team red">
          <span className="mh-gold">{k(f.teamGold[1])}{lead < 0 && <em>+{k(-lead)}</em>}</span>
          <div className="right"><b>{TEAM_BY_ID[r.redTeamId].name}</b>{objectives('red')}</div>
          <TeamBadge id={r.redTeamId} size={36} />
        </div>
      </div>

      <div className="mh-controls">
        <Btn kind="ghost" onClick={() => setPlaying((p) => !p)}>{playing ? '⏸ 일시정지' : '▶ 재생'}</Btn>
        {SPEEDS.map((s) => <Btn key={s} kind={speed === s ? 'primary' : 'ghost'} onClick={() => setSpeed(s)}>{s}x</Btn>)}
        <Btn kind="ghost" onClick={skip}>⏭ 스킵</Btn>
        <div className="ml-auto"><Btn disabled={!finished} onClick={() => go('post')}>{finished ? '경기 결과 보기' : '경기 진행 중...'}</Btn></div>
      </div>

      <div className="mh-main">
        <div className="mh-panel">{[0, 1, 2, 3, 4].map((i) => <PlayerRow key={i} r={r} f={f} i={i} t={t} />)}</div>
        <div className="mh-center">
          <Minimap result={r} timeRef={timeRef} size={640} />
          <div className="mh-killfeed">
            {recentKills.map((e) => (
              <div key={`${e.t}-${e.victim}`} className={`mh-kill ${e.side}`}>
                <ChampIcon id={r.parts[e.killer!].champId} size={22} /><span>⚔</span><ChampIcon id={r.parts[e.victim!].champId} size={22} />
              </div>
            ))}
          </div>
          {banner && <div key={banner.key} className={`mh-banner ${banner.side} ${banner.epic ? 'epic' : ''}`}>{banner.text}</div>}
        </div>
        <div className="mh-panel">{[5, 6, 7, 8, 9].map((i) => <PlayerRow key={i} r={r} f={f} i={i} t={t} />)}</div>
      </div>

      <div className="mh-bottom">
        <Card title="글로벌 골드 차이 (블루 − 레드)"><GoldGraph result={r} upTo={t} /></Card>
        <Card title="팀 현황">
          <div className="space-y-1">
            {stat('글로벌 골드', k(f.teamGold[0]), k(f.teamGold[1]))}
            {stat('골드 차', lead >= 0 ? `+${k(lead)}` : '', lead < 0 ? `+${k(-lead)}` : '')}
            {stat('타워', f.towers[0], f.towers[1])}{stat('드래곤', f.dragons[0], f.dragons[1])}{stat('바론', f.barons[0], f.barons[1])}{stat('유충', f.grubs[0], f.grubs[1])}
          </div>
        </Card>
        <Card title="이벤트 로그" className="mh-log">
          <ul className="space-y-1 text-xs">
            {feed.map((e, i) => (
              <li key={i} className={`flex items-center gap-2 ${e.type === 'item' ? 'text-zinc-500' : e.type === 'quirk' ? 'text-fuchsia-300' : e.type === 'tp' ? 'text-violet-300' : e.big ? 'font-bold text-amber-300' : e.side === 'blue' ? 'text-sky-200' : 'text-red-200'}`}>
                <span className="w-10 shrink-0 text-zinc-500">{fmtDur(e.t)}</span>
                {e.killer !== undefined && <ChampIcon id={r.parts[e.killer].champId} size={16} />}<span>{e.text}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <p className="text-center text-[11px] text-zinc-600">패치 {r.patchId} · 시드 {r.seed}</p>
    </div>
  )
}
