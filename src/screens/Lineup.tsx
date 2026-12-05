import { useEffect, useMemo, useRef, useState } from 'react'
import { CHAMP_BY_ID, TEAM_BY_ID } from '../data'
import { TalkScene } from '../components/TalkScene'
import { audio } from '../audio/audio'
import { TeamBadge } from '../components/Portraits'
import { coachOf } from '../engine/coach'
import type { DraftState } from '../engine/draft'
import type { MatchResult, PartResult } from '../engine/matchSim'
import { Rng } from '../engine/rng'
import { SPELLS, spellIcon, type SpellId } from '../engine/spells'
import { CONCEPT_NAME, STYLE_DESC, STYLE_NAME, availableStyles, conceptOf, identityOf, type Concept, type Style } from '../engine/tactics'
import { PRE_TALKS, preTalk, type PreTalk, type TalkOutcome } from '../engine/teamTalk'
import { useGame } from '../store/gameStore'
import type { Side } from '../types'
import '../styles/lineup.css'

const art = (id: string) => `https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${id}_0.jpg`
const ROLE_ORDER = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
const SECONDS = 45 // the manager has time to set styles; any edit pauses the clock
const CONCEPTS: Concept[] = ['early', 'objective', 'scale', 'split', 'poke']
const confLabel = (c: number) => (c >= 0.35 ? '높음' : c <= -0.2 ? '낮음' : '보통')
const ID_BARS: [keyof ReturnType<typeof identityOf>, string][] = [['lane', '라인'], ['scaling', '후반'], ['side', '사이드'], ['fight', '한타'], ['pick', '픽'], ['siege', '포킹'], ['obj', '오브젝트']]

function Strip({ p, side, i, style, onStyle }: { p: PartResult; side: Side; i: number; style?: Style; onStyle?: (s: Style) => void }) {
  const c = CHAMP_BY_ID[p.champId]
  const sp = (p.spells ?? ['Flash', 'Ignite']) as SpellId[]
  return (
    <div className={`lu-strip ${side}`} style={{ animationDelay: `${0.15 + i * 0.12}s` }}>
      <img className="lu-art" src={art(p.champId)} alt="" onError={(e) => { const im = e.currentTarget; if (im.src !== c.splash) im.src = c.splash }} />
      <div className="lu-spells">{sp.map((s) => <img key={s} src={spellIcon(s)} alt={SPELLS[s].name} title={SPELLS[s].name} />)}</div>
      <div className="lu-text">
        <span className="lu-champ">{c.name}</span>
        <b className="lu-player">{p.ign}</b>
        {p.quirk && <span className="lu-quirk" title={p.quirk}>🤪 기행 · {p.quirk}</span>}
        {onStyle && (
          <div className="lu-style">
            <div className="lu-ident">{[...ID_BARS].sort((a, b) => identityOf(p.champId)[b[0]] - identityOf(p.champId)[a[0]]).slice(0, 3).map(([k, n]) => <span key={k}>{n} {identityOf(p.champId)[k].toFixed(1)}</span>)}<span title="자신감: 결과에 아주 조금 영향">자신감 {confLabel(p.confidence ?? 0)}</span></div>
            <div className="lu-chips">{availableStyles(p.champId, p.role).map((st) => <button key={st} className={st === style ? 'on' : ''} title={STYLE_DESC[st]} onClick={() => onStyle(st)}>{STYLE_NAME[st]}</button>)}</div>
          </div>
        )}
      </div>
    </div>
  )
}

/** Broadcast-style line-up after the draft: five splash strips per side, spells, bans, and a rotating champion in the middle. */
export function Lineup({ blueId, redId, d, preview, wins, patchId, onStart }: {
  blueId: string; redId: string; d: DraftState; preview: MatchResult; wins: [number, number]; patchId: string; onStart: () => void
}) {
  const { userTeam, preTalk: applyPre, live, setTactics } = useGame()
  const [left, setLeft] = useState(SECONDS)
  const [paused, setPaused] = useState(false)
  const mySide: Side | null = userTeam === blueId ? 'blue' : userTeam === redId ? 'red' : null
  const [styles, setStyles] = useState<Record<string, Style>>(() => ({ ...preview.styles }))
  const [concept, setConcept] = useState<Concept | null>(null)
  const [cur, setCur] = useState(0)
  const [talk, setTalk] = useState<{ kind: PreTalk; o: TalkOutcome } | null>(null)
  const started = useRef(false)
  const [scene, setScene] = useState(false) // the pre-match conversation is open as an overlay
  const pausedByTalk = useRef(false)
  const closeScene = () => { setScene(false); if (pausedByTalk.current) { pausedByTalk.current = false; setPaused(false) } }
  const parts = useMemo(() => {
    const by = (s: Side) => preview.parts.filter((p) => p.side === s).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
    return { blue: by('blue'), red: by('red') }
  }, [preview])
  const rotation = useMemo(() => ROLE_ORDER.flatMap((_, i) => [parts.blue[i], parts.red[i]]).filter(Boolean), [parts])
  const go = () => { if (started.current) return; started.current = true; audio.sfx('lockin'); onStart() }
  useEffect(() => {
    if (paused) return
    const t = setInterval(() => setLeft((l) => l - 1), 1000)
    return () => clearInterval(t)
  }, [paused])
  useEffect(() => { if (left <= 0) go() }, [left]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => setCur((c) => (c + 1) % rotation.length), 3000); return () => clearInterval(t) }, [rotation.length])

  const mine = userTeam === blueId || userTeam === redId
  const doTalk = (kind: PreTalk) => {
    if (talk || !mine) return
    const mySide: Side = userTeam === blueId ? 'blue' : 'red'
    const o = preTalk(parts[mySide].map((p) => ({ id: p.playerId, ign: p.ign })), kind, coachOf(userTeam), new Rng((live?.gameSeed ?? 1) + 99))
    applyPre(o); setTalk({ kind, o }); audio.sfx('click')
    setScene(true); if (!paused) { pausedByTalk.current = true; setPaused(true) } // the countdown waits while the coach talks
  }
  const Team = ({ id, side }: { id: string; side: Side }) => (
    <div className={`lu-team ${side}`} style={{ ['--tc' as string]: TEAM_BY_ID[id].color }}>
      <TeamBadge id={id} size={44} />
      <b>{TEAM_BY_ID[id].short}</b>
      <span className="lu-wins">{wins[side === 'blue' ? 0 : 1]}</span>
    </div>
  )
  const Bans = ({ side }: { side: Side }) => (
    <div className={`lu-bans ${side}`}>
      {d.bans[side].map((id, i) => <span key={i}>{id ? <img src={CHAMP_BY_ID[id].icon} alt={CHAMP_BY_ID[id].name} title={CHAMP_BY_ID[id].name} /> : null}</span>)}
    </div>
  )
  const featured = rotation[cur]
  const edit = (next: Record<string, Style>, c: Concept | null) => {
    setPaused(true); setStyles(next); setConcept(c)
    setTactics(next, mySide && c ? { [mySide]: c } : undefined); audio.sfx('click')
  }
  const myParts = mySide ? parts[mySide] : []
  const plan = mySide ? conceptOf(myParts.map((p) => styles[p.playerId] ?? 'default'), myParts.map((p) => p.champId)) : null
  const foe = mySide ? parts[mySide === 'blue' ? 'red' : 'blue'] : []
  const foeGuess = foe.length ? conceptOf(foe.map(() => 'default' as Style), foe.map((p) => p.champId)) : null

  return (
    <div className="lu">
      {scene && talk && mySide && (
        <div className="lu-scene-back" onClick={(e) => e.target === e.currentTarget && closeScene()}>
          <div className="lu-scene">
            <TalkScene key={talk.kind} coach={coachOf(userTeam)} players={parts[mySide].map((p) => ({ id: p.playerId, ign: p.ign, role: p.role }))} outcome={talk.o} />
            <button className="lu-scene-close" onClick={closeScene}>닫기 ✕</button>
          </div>
        </div>
      )}
      <div className="lu-top">
        <Team id={blueId} side="blue" />
        <div className="lu-clock"><b>{paused ? '정지' : `:${String(Math.max(0, left)).padStart(2, '0')}`}</b><small>PATCH {patchId}</small></div>
        <Team id={redId} side="red" />
      </div>

      <div className="lu-body">
        <div className="lu-col">{parts.blue.map((p, i) => <Strip key={p.idx} p={p} side="blue" i={i} style={styles[p.playerId]} onStyle={mySide === 'blue' ? (st) => edit({ ...styles, [p.playerId]: st }, concept) : undefined} />)}</div>

        <div className="lu-mid">
          <h1>경기 준비</h1>
          <div className="lu-stage">
            {rotation.map((p, i) => (
              <img key={p.idx} className={i === cur ? 'on' : ''} src={art(p.champId)} alt="" onError={(e) => { const im = e.currentTarget; const c = CHAMP_BY_ID[p.champId]; if (im.src !== c.splash) im.src = c.splash }} />
            ))}
            {featured && (
              <div className={`lu-cap ${featured.side}`} key={featured.idx}>
                <small>{CHAMP_BY_ID[featured.champId].name}</small>
                <b>{featured.ign}</b>
              </div>
            )}
          </div>
          {plan && (
            <div className="lu-plan">
              <span>팀 운영 <b>{CONCEPT_NAME[concept ?? plan.concept]}</b> · 일치도 {Math.round(plan.coherence * 100)}%</span>
              <div>{CONCEPTS.map((c) => <button key={c} className={(concept ?? plan.concept) === c ? 'on' : ''} onClick={() => edit(styles, concept === c ? null : c)}>{CONCEPT_NAME[c]}</button>)}</div>
              {foeGuess && <small>상대 예상 운영(챔피언 구성 기준): {CONCEPT_NAME[foeGuess.concept]}</small>}
            </div>
          )}
          {mine && (
            <div className="lu-talk">
              <span>경기 전 한마디</span>
              {PRE_TALKS.map((t) => <button key={t.id} title={t.desc} disabled={!!talk} className={talk?.kind === t.id ? 'on' : ''} onClick={() => doTalk(t.id)}>{t.label}</button>)}
              {talk && <em>{talk.o.summary}</em>}
            </div>
          )}
          <button className="lu-go" onClick={go}>경기 시작 ▶</button>
        </div>

        <div className="lu-col">{parts.red.map((p, i) => <Strip key={p.idx} p={p} side="red" i={i} style={styles[p.playerId]} onStyle={mySide === 'red' ? (st) => edit({ ...styles, [p.playerId]: st }, concept) : undefined} />)}</div>
      </div>

      <div className="lu-foot"><Bans side="blue" /><Bans side="red" /></div>
    </div>
  )
}
