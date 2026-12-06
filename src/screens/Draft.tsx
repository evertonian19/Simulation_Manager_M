import { allSeries } from '../engine/calendar'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { audio, banLayers, pickLayers } from '../audio/audio'
import { laneEdge, synergy } from '../ai/draftBrain'
import { fillMissingPicks } from '../ai/draftAI'
import { CHAMPIONS, CHAMP_BY_ID, TEAM_BY_ID } from '../data'
import { ChampIcon, TeamLogo, TierBadge } from '../components/Portraits'
import { orderOf, firstOf, applyAction, arrangeBest, currentStep, isDone, ownerPlayers, skipAction, slotPlayers, swapAction, unavailable, type DraftState } from '../engine/draft'
import { readinessMap } from '../engine/condition'
import { simulateMatch } from '../engine/matchSim'
import { TIER_SCORE, tierOf } from '../engine/meta'
import { coachOf } from '../engine/coach'
import { pickCard } from '../engine/pickStats'
import { RoleIcon } from '../components/RoleIcon'
import { Rng } from '../engine/rng'
import { aiTurnSafe, rosterOf, setupFromDraft } from '../engine/series'
import { currentPatch, useGame } from '../store/gameStore'
import type { Pos, Side } from '../types'
import { Lineup } from './Lineup'
import '../styles/draft.css'
import '../styles/cs.css'
import '../styles/bc.css'

const TABS: (Pos | 'ALL')[] = ['ALL', 'TOP', 'JGL', 'MID', 'ADC', 'SUP']
const ROLE_KO: Record<Pos, string> = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서폿' }

const draftSeconds = () => {
  const q = Number(new URLSearchParams(window.location.search).get('draftTime'))
  return q > 0 ? q : 30
}

interface Fx { key: number; kind: 'ban' | 'pick'; side: Side; slot: number; champId: string }

/** 1280x720 champion-centred art: fits the wide pick cards without cropping the face (falls back to the loading art). */
const centeredArt = (id: string) => `https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${id}_0.jpg`

function BanRow({ side, d, fx, active }: { side: Side; d: DraftState; fx: Fx | null; active: boolean }) {
  const nextBan = d.bans[side].length
  return (
    <div className="bc-banrow">
      {[0, 1, 2, 3, 4].map((i) => {
        const id = d.bans[side][i]
        const just = fx?.kind === 'ban' && fx.side === side && fx.slot === i
        return (
          <div key={i} data-ban-slot={`${side}-${i}`} className={`ban-slot ${id ? 'filled' : id === '' ? 'skipped' : ''} ${just ? 'just' : ''} ${active && i === nextBan ? 'active' : ''}`}>
            {id ? <img src={CHAMP_BY_ID[id].icon} alt="" /> : null}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Client-style ban reveal: the champion's art appears large, drains to greyscale, gets stamped with the ban sign,
 * then shrinks and flies into its ban slot (the slot itself appears when the art lands).
 */
/** Length of the ban effect; the AI waits at least this long (plus a breather) before its next action. */
const BAN_FX_MS = 2300
/** the effect waits for the splash to load (up to 600 ms), so the screen clears and the AI waits that much longer */
const BAN_HOLD_MS = BAN_FX_MS + 600
/**
 * Champion-select ban effect in the LCK client style: the champion's splash takes over the whole screen, locks with a flash and a shake, drains to a
 * red-tinted grey under a slash and the ban sign, the name is stamped as banned, and a chip of the art flies into the ban slot.
 */
function BanReveal({ fx }: { fx: Fx }) {
  const ref = useRef<HTMLDivElement>(null)
  const c = CHAMP_BY_ID[fx.champId]
  const [ready, setReady] = useState(false) // the animation starts once the splash is on screen
  useEffect(() => { const t = setTimeout(() => setReady(true), 600); return () => clearTimeout(t) }, [])
  useLayoutEffect(() => {
    const el = ref.current, slot = document.querySelector(`[data-ban-slot="${fx.side}-${fx.slot}"]`)
    if (!el || !slot) return
    const r = slot.getBoundingClientRect()
    el.style.setProperty('--dx', `${r.left + r.width / 2 - window.innerWidth / 2}px`)
    el.style.setProperty('--dy', `${r.top + r.height / 2 - window.innerHeight * 0.5}px`)
    el.style.setProperty('--s', `${Math.max(0.1, r.width / 180)}`)
  }, [fx.key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return null
  const fallback = (e: React.SyntheticEvent<HTMLImageElement>) => { const im = e.currentTarget; if (im.src !== c.splash) im.src = c.splash }
  return (
    <div className={`ban-reveal ${fx.side} ${ready ? '' : 'pending'}`} ref={ref} aria-hidden>
      <div className="br-stage">
        <div className="br-art"><img src={centeredArt(c.id)} alt="" onLoad={() => setReady(true)} onError={fallback} /></div>
        <div className="br-tint" />
        <div className="br-vignette" />
        <div className="br-slash" />
        <svg className="br-sign" viewBox="0 0 200 200"><circle cx="100" cy="100" r="78" /><line x1="45" y1="155" x2="155" y2="45" /></svg>
        <div className="br-text"><small>{fx.side === 'blue' ? 'BLUE' : 'RED'} TEAM</small><b>{c.name}</b><span>BANNED · 금지</span></div>
      </div>
      <div className="br-chip"><img src={centeredArt(c.id)} alt="" onError={fallback} /><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="38" /><line x1="23" y1="77" x2="77" y2="23" /></svg></div>
    </div>
  )
}

/** Five broadcast tiles of one side: slot tag top-left, player name bottom-left, role bottom-right; an empty slot shows only those. */
function PickTiles({ side, d, show, active, preview, roster, canSwap, hideOff, swapFrom, swapped, onSwap }: {
  side: Side; d: DraftState; show: { side: Side; slot: number; key: number } | null; active: boolean; preview: string | null; roster: ReturnType<typeof rosterOf>
  canSwap: boolean; hideOff: boolean; swapFrom: number | null; swapped: number[]; onSwap: (i: number) => void
}) {
  const picks = d.picks[side]
  // pick i sits on the i-th plate for both teams, as in the real draft; the swap window at the end moves champions between the plates
  const who = ownerPlayers(picks, roster, d.assign?.[side])
  const nextSlot = picks.length
  // the freshly locked pick widens (the others squeeze) to show its stat card; two seconds later everything slides back
  const open = show && show.side === side ? show.slot : -1
  const cols = Array.from({ length: 5 }, (_, i) => {
    if (open < 0) return '1fr'
    const pi = who.findIndex((p) => p.id === roster[i].id)
    return pi === open ? '2.75fr' : '1fr'
  }).join(' ')
  return (
    <div className={`bc-tiles ${side} ${open >= 0 ? 'opened' : ''}`} style={{ gridTemplateColumns: cols }}>
      {Array.from({ length: 5 }, (_, i) => {
        // the plate (player name and role) stays in its slot; a swap moves the champions between the plates
        const pi = who.findIndex((p) => p.id === roster[i].id) // pick index owned by this slot's player (-1: no pick yet)
        const id = pi >= 0 ? picks[pi] : undefined
        const isNext = active && i === nextSlot
        const showPreview = isNext && !!preview
        const champ = id ? CHAMP_BY_ID[id] : showPreview ? CHAMP_BY_ID[preview!] : null
        const just = open >= 0 && pi === open
        const player = roster[i]
        const offRole = !!id && !!player && !CHAMP_BY_ID[id].positions.includes(player.role)
        return (
          <div
            key={`${i}-${id ?? ''}`}
            className={`bc-tile ${side} ${champ ? 'has' : 'empty'} ${showPreview ? 'preview' : ''} ${isNext ? 'active' : ''} ${just ? 'just' : ''} ${swapped.includes(pi) ? 'swapped' : ''} ${swapFrom === pi ? 'swap-from' : ''}`}
          >
            {champ && <img className="art" src={centeredArt(champ.id)} alt="" onError={(e) => { const im = e.currentTarget; if (im.src !== champ.splash) im.src = champ.splash }} />}
            {just && <span className="ring" />}
            <span className="tag">{side === 'blue' ? 'B' : 'R'}{i + 1}</span>
            {canSwap && id && <button className="swap-btn" title={swapFrom === null ? '챔피언 교체' : swapFrom === pi ? '취소' : '여기와 교체'} aria-label="챔피언 교체" onClick={() => onSwap(pi)}>⇄</button>}
            {just && id && (() => { const c = pickCard(player, id); return (
              <div className="bc-pickcard" key={show!.key}>
                <div className="big"><b>{c.fearless}</b><small>FEARLESS PB%</small></div>
                <div><b>{c.pickRate}</b><small>PICK</small></div>
                <div className={`rec ${c.hasRecord ? '' : 'none'}`}><b>{c.record}</b></div>
              </div>) })()}
            <b className="name">{(player?.ign ?? '').toUpperCase()}</b>
            {player && <RoleIcon role={player.role} />}
            {offRole && !hideOff && <span className="off-role" title="이 라인에서 거의 쓰이지 않는 챔피언입니다">⚠</span>}
          </div>
        )
      })}
    </div>
  )
}

export function DraftScreen() {
  const { live, season, userTeam, condition, growth, setDraft, finishDraft } = useGame()
  const [sel, setSel] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [lastPick, setLastPick] = useState<string | null>(null)
  const [tab, setTab] = useState<Pos | 'ALL'>('ALL')
  const [q, setQ] = useState('')
  const [fx, setFx] = useState<Fx | null>(null)
  const [show, setShow] = useState<{ side: Side; slot: number; key: number } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [swapFrom, setSwapFrom] = useState<number | null>(null)
  const [swapped, setSwapped] = useState<number[]>([])
  const [aiSwapped, setAiSwapped] = useState<number[]>([]) // picks the AI moved to another player in the swap window
  const DURATION = useMemo(draftSeconds, [])
  const [left, setLeft] = useState(DURATION)
  const rng = useRef(new Rng(live?.gameSeed ?? 1))
  const prev = useRef<DraftState>(live!.draft)
  const deadline = useRef(Date.now() + DURATION * 1000)
  const lastTick = useRef(-1)
  useEffect(() => { rng.current = new Rng(live?.gameSeed ?? 1) }, [live?.gameSeed])

  const d = live!.draft
  const patch = season!.patches.find((p) => p.id === live!.patchId) ?? currentPatch(season!)
  const step = currentStep(d)
  const userSide: Side = live!.blue === userTeam ? 'blue' : 'red'
  const myTurn = !!step && step.side === userSide
  const taken = unavailable(d)
  const done = isDone(d)
  const rosters = useMemo(() => ({ blue: rosterOf(live!.blue), red: rosterOf(live!.red) }), [live!.blue, live!.red]) // eslint-disable-line react-hooks/exhaustive-deps
  const mine = rosters[userSide]

  // effects and sounds for every ban/pick, whether made by the user or the AI
  useEffect(() => {
    const p = prev.current
    if (d.step > p.step) {
      const s = orderOf(d)[p.step]
      const bans = d.bans[s.side], picks = d.picks[s.side]
      const gained = s.kind === 'ban' ? bans.length > p.bans[s.side].length && !!bans[bans.length - 1] : picks.length > p.picks[s.side].length
      if (gained) {
        const champId = s.kind === 'ban' ? bans[bans.length - 1] : picks[picks.length - 1]
        setFx({ key: d.step, kind: s.kind, side: s.side, slot: (s.kind === 'ban' ? bans.length : picks.length) - 1, champId })
        if (s.kind === 'pick') { setLastPick(champId); setShow({ side: s.side, slot: picks.length - 1, key: d.step }) }
        const ally = s.side === userSide
        if (s.kind === 'ban') { audio.sfx(ally ? 'banAlly' : 'banEnemy'); audio.champ('ban', champId) }
        else {
          // the client's left side is your team: first pick / double pick / single pick; the enemy side has one sound
          const before = orderOf(d).slice(0, p.step)
          const first = !before.some((x) => x.kind === 'pick')
          const dbl = before.length > 0 && before[before.length - 1].kind === 'pick' && before[before.length - 1].side === s.side
          audio.sfx(!ally ? 'pickRight' : first ? 'pickLeftFirst' : dbl ? 'pickLeftDouble' : 'pickLeft')
          audio.champ('sfx', champId); audio.champ('choose', champId)
        }
      } else {
        setFx(null)
        if (s.side === userSide) setToast('시간 초과 — 선택하지 못하고 넘어갑니다')
      }
      setSel(null)
    }
    prev.current = d
  }, [d, userSide])
  useEffect(() => {
    if (!fx) return
    const t = setTimeout(() => setFx(null), fx.kind === 'ban' ? BAN_HOLD_MS : 1100)
    return () => clearTimeout(t)
  }, [fx])
  useEffect(() => { if (!show) return; const t = setTimeout(() => setShow(null), 2000); return () => clearTimeout(t) }, [show])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2000); return () => clearTimeout(t) }, [toast])

  // music and phase sounds follow the client: planning track -> ban layers -> pick layers -> finalization
  const musicInit = useRef(false)
  useEffect(() => {
    const before = orderOf(d).slice(0, d.step)
    const bansDone = before.filter((x) => x.kind === 'ban').length, picksDone = before.filter((x) => x.kind === 'pick').length
    const cur = orderOf(d)[d.step]
    const prevKind = d.step > 0 ? orderOf(d)[d.step - 1].kind : null
    if (!musicInit.current) { musicInit.current = true; audio.sfx('toBanTrans') }
    if (isDone(d)) { audio.sfx('toPickTrans'); audio.playFinalization(); return }
    if (cur.kind === 'ban') {
      audio.setMusic(`ban:${bansDone}`, banLayers(bansDone))
      if (prevKind !== 'ban') audio.sfx('banIntro')
    } else {
      audio.setMusic(`pick:${picksDone}`, pickLayers(picksDone))
      if (picksDone === 0) audio.sfx('toPickTrans')
      if (prevKind !== 'pick') audio.sfx('pickIntro')
    }
  }, [d.step]) // eslint-disable-line react-hooks/exhaustive-deps

  // timer: resets on every step; the user's timeout skips the step
  useEffect(() => {
    if (done) return
    deadline.current = Date.now() + DURATION * 1000
    lastTick.current = -1
    setLeft(DURATION)
    if (myTurn) audio.sfx(step!.kind === 'ban' ? 'yourBan' : 'yourPick')
    const id = setInterval(() => {
      const rem = Math.max(0, (deadline.current - Date.now()) / 1000)
      setLeft(rem)
      const whole = Math.ceil(rem)
      if (myTurn && whole <= 5 && whole > 0 && whole !== lastTick.current) { lastTick.current = whole; audio.sfx('tick') }
      if (rem <= 0 && myTurn) { clearInterval(id); setDraft(skipAction(d)) }
    }, 200)
    return () => clearInterval(id)
  }, [d.step, myTurn, done]) // eslint-disable-line react-hooks/exhaustive-deps

  // the AI's turn: it never acts before the last ban/pick animation is over plus a short breather, then thinks for a varied time (snap call,
  // normal turn, long think, now and then a lock near the end of the timer; heavier in the second ban phase and the last picks).
  // Own random source, so the choices themselves (rng.current) are unaffected.
  useEffect(() => {
    if (done || myTurn) return
    const lastKind = d.step > 0 ? orderOf(d)[d.step - 1].kind : null
    const animMs = lastKind === 'ban' ? BAN_HOLD_MS : lastKind === 'pick' ? 1100 : 0
    const r = Math.random(), heavy = d.step >= 12 ? 0.12 : 0
    const secs = r < 0.2 - heavy / 2 ? 1.8 + Math.random() * 0.8 // snap
      : r < 0.6 ? 2.6 + Math.random() * 1.9 // normal
      : r < 0.88 + heavy / 2 ? 4.5 + Math.random() * 3.5 // thinking
      : 9 + Math.random() * Math.max(2, DURATION * 0.6 - 9) // last-second tension
    const t0 = Date.now(), actAt = t0 + Math.min(Math.max(animMs + 1200, secs * 1000), DURATION * 880), hard = t0 + DURATION * 1000, stepNo = d.step
    // a watchdog instead of a single timeout: it re-reads the live state every tick and a hard deadline (like the user's timer) guarantees progress
    const id = setInterval(() => {
      const cur = useGame.getState().live?.draft
      if (!cur || cur.step !== stepNo) { clearInterval(id); return }
      if (Date.now() < actAt && Date.now() < hard) return
      clearInterval(id)
      setDraft(aiTurnSafe(cur, live!.blue, live!.red, patch, rng.current))
    }, 250)
    return () => clearInterval(id)
  }, [d.step, myTurn, done]) // eslint-disable-line react-hooks/exhaustive-deps

  // after the last step: fill picks that were skipped on a timeout
  useEffect(() => {
    if (done && (d.picks.blue.length < 5 || d.picks.red.length < 5)) setDraft(fillMissingPicks(d, patch, rng.current, rosters))
  }, [done]) // eslint-disable-line react-hooks/exhaustive-deps

  // swap window: after the last pick both teams get 15 s to trade champions between players; the AI arranges itself a few seconds in
  const FINAL_SECS = 15
  const full = done && d.picks.blue.length === 5 && d.picks.red.length === 5
  const finalizing = full && !d.final
  const [finalLeft, setFinalLeft] = useState(FINAL_SECS)
  const finalEnd = useRef(0)
  const finish = useRef<() => void>(() => {})
  finish.current = () => {
    const cur = useGame.getState().live!.draft
    if (cur.final) return
    let nd = cur
    for (const sd of ['blue', 'red'] as Side[]) {
      if (sd === userSide) nd = { ...nd, assign: { ...nd.assign, [sd]: ownerPlayers(nd.picks[sd], rosters[sd], nd.assign?.[sd]).map((p) => p.id) } }
      else if (nd.assign?.[sd]?.length !== 5) nd = arrangeBest(nd, sd, rosters[sd])
    }
    setDraft({ ...nd, final: true })
  }
  useEffect(() => {
    if (!finalizing) return
    finalEnd.current = Date.now() + FINAL_SECS * 1000
    let arranged = false, lastWhole = -1
    const id = setInterval(() => {
      const rem = Math.max(0, (finalEnd.current - Date.now()) / 1000)
      setFinalLeft(rem)
      if (!arranged && rem <= FINAL_SECS - 4) {
        arranged = true
        const cur = useGame.getState().live!.draft
        const ai: Side = userSide === 'blue' ? 'red' : 'blue'
        const nd = arrangeBest(cur, ai, rosters[ai])
        if (nd !== cur) {
          const was = ownerPlayers(cur.picks[ai], rosters[ai], cur.assign?.[ai]), now = ownerPlayers(nd.picks[ai], rosters[ai], nd.assign?.[ai])
          setAiSwapped(was.flatMap((p, i) => (p.id !== now[i].id ? [i] : [])))
          setTimeout(() => setAiSwapped([]), 1200)
          audio.sfx('swapOk'); setDraft(nd)
        }
      }
      const whole = Math.ceil(rem)
      if (whole <= 5 && whole > 0 && whole !== lastWhole) { lastWhole = whole; audio.sfx('tick') }
      if (rem <= 0) { clearInterval(id); finish.current() }
    }, 200)
    return () => clearInterval(id)
  }, [finalizing]) // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => CHAMPIONS
    .filter((c) => (tab === 'ALL' || c.positions.includes(tab)) && (!q || c.name.includes(q) || c.id.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => TIER_SCORE[tierOf(patch, b.id)] - TIER_SCORE[tierOf(patch, a.id)] || a.name.localeCompare(b.name, 'ko')), [tab, q, patch])

  const onSwap = (i: number) => {
    if (swapFrom === null) { audio.sfx('click'); setSwapFrom(i); return }
    if (swapFrom !== i) {
      audio.sfx('swap')
      setDraft(swapAction(d, userSide, swapFrom, i, mine))
      setSwapped([swapFrom, i]); setTimeout(() => setSwapped([]), 700)
    }
    setSwapFrom(null)
  }
  useEffect(() => {
    if (swapFrom === null) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setSwapFrom(null)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [swapFrom])
  const confirm = () => {
    if (!sel || !myTurn) return
    audio.sfx(step?.kind === 'ban' ? 'banClick' : 'lockin')
    setDraft(applyAction(d, sel))
  }
  const ready = full && !!d.final
  const build = (cond: typeof condition) => simulateMatch(setupFromDraft(live!.blue, live!.red, d, patch, live!.gameSeed, {
    condition: readinessMap(cond, [live!.blue, live!.red]), focus: live!.focus, tactics: useGame.getState().live?.tactics, concept: useGame.getState().live?.concept, growth,
  }))
  // the line-up screen shows spells / quirks (they do not depend on condition); the real game uses the condition after the pre-match word
  const preview = useMemo(() => (ready ? build(condition) : null), [ready]) // eslint-disable-line react-hooks/exhaustive-deps
  const start = () => finishDraft(build(useGame.getState().condition))
  const best = sel ? mine.map((p) => ({ p, m: p.pool[sel] ?? 0 })).sort((a, b) => b.m - a.m)[0] : null
  const banPhase = step?.kind === 'ban'
  // pro-stat hints for the champion being considered: lane matchup vs the revealed enemy laner, duo synergy with allies
  const enemySide: Side = userSide === 'blue' ? 'red' : 'blue'
  const hints: string[] = []
  if (sel && !banPhase && best) {
    const foes = slotPlayers(d.picks[enemySide], rosters[enemySide])
    const i = foes.findIndex((p) => p.role === best.p.role)
    if (i >= 0) {
      const e = laneEdge(sel, d.picks[enemySide][i], best.p.role)
      if (Math.abs(e) >= 0.01) hints.push(`라인전 vs ${CHAMP_BY_ID[d.picks[enemySide][i]].name} ${e > 0 ? '+' : ''}${(e * 100).toFixed(1)}%`)
    }
    for (const m of d.picks[userSide]) {
      const sy = synergy(sel, m)
      if (Math.abs(sy) >= 0.02) hints.push(`${CHAMP_BY_ID[m].name} 시너지 ${sy > 0 ? '+' : ''}${(sy * 100).toFixed(1)}%`)
    }
  }

  // "블루 팀 픽 3": which side acts and which of its bans/picks this is
  const stepNo = step ? orderOf(d).slice(0, d.step).filter((s) => s.side === step.side && s.kind === step.kind).length + 1 : 0
  const stepLabel = finalizing ? '최종 확인' : done || !step ? '밴픽 완료' : `${step.side === 'blue' ? '블루' : '레드'} 팀 ${banPhase ? '밴' : '픽'} ${stepNo}${step.side === firstOf(d) ? ' · 선픽 팀' : ''}`
  const caption = swapFrom !== null ? '교체할 챔피언을 선택하세요 (Esc: 취소)' : finalizing ? `${Math.ceil(finalLeft)}초 안에 선수와 챔피언을 서로 교체하세요 (⇄)` : done ? '경기 준비 완료'
    : myTurn ? (banPhase ? '밴할 챔피언을 선택하세요' : '챔피언을 선택하세요')
    : `${TEAM_BY_ID[step!.side === 'blue' ? live!.blue : live!.red].short}가 ${banPhase ? '밴' : '픽'}하는 중...`
  // the button says what it will do right now (ban vs lock-in) and who has the turn
  const confirmLabel = !myTurn ? '상대 차례'
    : banPhase ? (sel ? '챔피언 금지' : '금지할 챔피언을 선택')
    : (sel ? '선택 확정' : '챔피언을 선택')
  const frac = Math.max(0, Math.min(1, finalizing ? finalLeft / FINAL_SECS : left / DURATION))

  if (ready && preview) {
    const wins = (t: string) => live!.games.filter((g) => g.winner === t).length
    return <div className="lol"><Lineup blueId={live!.blue} redId={live!.red} d={d} preview={preview} wins={[wins(live!.blue), wins(live!.red)]} patchId={patch.id} onStart={start} /></div>
  }
  const bgChamp = sel ?? hover ?? fx?.champId ?? lastPick
  const series = allSeries(season!.cal).find((x) => x.id === live!.seriesId)
  const wins = (t: string) => live!.games.filter((g) => g.winner === t).length
  const need = Math.ceil((series?.bestOf ?? 3) / 2)
  const pickerOpen = !done && swapFrom === null && !finalizing // stays up on the opponent's turns too (tiles disabled), so the screen is never empty

  return (
    <div className="lol cs bc">
      <div className="bc-bg">{bgChamp ? <img key={bgChamp} src={centeredArt(bgChamp)} alt="" onError={(e) => { const im = e.currentTarget; const c = CHAMP_BY_ID[bgChamp]; if (c && im.src !== c.splash) im.src = c.splash }} /> : null}</div>
      {fx?.kind === 'pick' && <div key={`f${fx.key}`} className="fx-flash" />}
      {fx?.kind === 'ban' && (<><div key={`b${fx.key}`} className="fx-flash ban" /><BanReveal key={`r${fx.key}`} fx={fx} /></>)}
      {toast && <div className="toast">{toast}</div>}

      {/* champion picker: only on the user's turn, over the backdrop */}
      <div className={`bc-picker ${pickerOpen ? 'open' : ''} ${pickerOpen && !myTurn ? 'waiting' : ''}`} aria-hidden={!pickerOpen}>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {TABS.map((t) => (
            <button key={t} onClick={() => { audio.sfx('click'); setTab(t) }} className={`cs-tab ${tab === t ? 'on' : ''}`}>{t === 'ALL' ? '전체' : ROLE_KO[t]}</button>
          ))}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="챔피언 검색" className="cs-search ml-auto" />
        </div>
        <div className="cs-grid grid max-h-[36vh] grid-cols-[repeat(auto-fill,minmax(62px,1fr))] gap-2 overflow-y-auto p-1">
          {list.map((c) => {
            const off = taken.has(c.id)
            const mm = banPhase ? 0 : mine.reduce((m, p) => Math.max(m, p.pool[c.id] ?? 0), 0)
            return (
              <button key={c.id} disabled={off || !myTurn} onMouseEnter={() => { if (!off && myTurn) audio.sfx('hover'); setHover(c.id) }} onMouseLeave={() => setHover(null)} title={mm ? `${c.name} · 내 선수 최고 숙련도 ${mm}` : c.name} onClick={() => { audio.sfx('click'); setSel(c.id) }} className={`champ-tile ${sel === c.id ? 'sel' : ''} ${off ? 'taken' : ''}`}>
                <ChampIcon id={c.id} size={52} />
                <span className="absolute right-1 top-1"><TierBadge tier={tierOf(patch, c.id)} /></span>
                {mm > 0 && <span className={`mastery ${mm >= 85 ? 'hi' : mm >= 70 ? 'mid' : 'lo'}`} />}
                {d.locked.includes(c.id) && <span className="lock">🔒</span>}
                <span className="block w-full truncate text-center text-[10px] text-[#a09b8c]">{c.name}</span>
              </button>
            )
          })}
        </div>
        <div className="bc-pickfoot">
          <div className="min-w-0 text-sm">
            {sel ? (
              <>
                <b className="text-[#f0e6d2]">{CHAMP_BY_ID[sel].name}</b> <span className="text-[#c8aa6e]">{CHAMP_BY_ID[sel].title}</span>
                <span className="ml-2 text-xs text-[#d7cfbd]"><TierBadge tier={tierOf(patch, sel)} /> {CHAMP_BY_ID[sel].positions.map((p) => ROLE_KO[p]).join('/')} · {CHAMP_BY_ID[sel].dmg === 'AP' ? '마법' : CHAMP_BY_ID[sel].dmg === 'AD' ? '물리' : '혼합'}{best && !banPhase ? ` · 숙련 ${best.p.ign} ${best.m || '풀 밖'}` : ''}</span>
                {hints.length > 0 && <div className="text-xs text-[#0ac8b9]">{hints.join(' · ')}</div>}
              </>
            ) : myTurn ? <span className="text-[#a09b8c]">{banPhase ? '금지할 챔피언을 선택하세요' : '챔피언을 선택하세요'}</span>
              : <span className="think text-[#a09b8c]">{step ? `${TEAM_BY_ID[step.side === 'blue' ? live!.blue : live!.red].short} 팀이 ${banPhase ? '밴' : '픽'}할 챔피언을 고민하는 중` : ''}<i className="dots" /></span>}
          </div>
          <button className={`cs-lock ${banPhase ? 'ban' : ''} ${myTurn && sel ? 'ready' : ''}`} disabled={!sel || !myTurn} onClick={confirm}>{confirmLabel}{myTurn && sel && !banPhase ? ' 🔒' : ''}</button>
        </div>
      </div>

      <div className="bc-bottom">
        <div className="bc-pill-wrap"><div className={`bc-banner ${step?.side ?? ''}`}><b>{stepLabel}</b><small>{caption}</small></div>{finalizing && <button className="cs-lock ready final-ok" onClick={() => { audio.sfx('lockin'); finish.current() }}>준비 완료 🔒</button>}</div>
        <div className="bc-row">
          <div className="bc-banbox left">
            <span className="lab">COACH: {(coachOf(live!.blue)?.ign ?? '-').toUpperCase()}</span>
            <BanRow side="blue" d={d} fx={fx} active={!!step && step.side === 'blue' && banPhase} />
          </div>
          <div className="bc-banbox mid">
            <span className="lab">SERIES BAN</span>
            <div className="bc-series">{live!.locked.length ? live!.locked.slice(-10).map((id) => <img key={id} src={CHAMP_BY_ID[id].icon} alt={CHAMP_BY_ID[id].name} title={CHAMP_BY_ID[id].name} />) : <em>-</em>}</div>
          </div>
          <div className="bc-banbox right">
            <span className="lab">COACH: {(coachOf(live!.red)?.ign ?? '-').toUpperCase()}</span>
            <BanRow side="red" d={d} fx={fx} active={!!step && step.side === 'red' && banPhase} />
          </div>
        </div>
        <div className={`bc-timer ${(finalizing ? finalLeft : left) <= 5 && (finalizing || !done) ? 'low' : ''}`}><i style={{ width: `${((done && !finalizing) ? 0 : frac) * 100}%` }} /></div>
        <div className="bc-bar">
          <PickTiles side="blue" d={d} show={show} active={!!step && step.side === 'blue' && !banPhase} preview={userSide === 'blue' && myTurn && !banPhase ? sel : null} roster={rosters.blue} canSwap={userSide === 'blue' && finalizing} hideOff={userSide !== 'blue' && !full} swapFrom={userSide === 'blue' ? swapFrom : null} swapped={userSide === 'blue' ? swapped : aiSwapped} onSwap={onSwap} />
          <div className="bc-center">
            <div className="bc-pips"><span>{Array.from({ length: need }, (_, i) => <i key={i} className={i < wins(live!.blue) ? 'on' : ''} />)}</span><span>{Array.from({ length: need }, (_, i) => <i key={i} className={i < wins(live!.red) ? 'on' : ''} />)}</span></div>
            <div className="bc-logos">
              <div><TeamLogo id={live!.blue} size={54} /><b>{TEAM_BY_ID[live!.blue].short}</b></div>
              <div><TeamLogo id={live!.red} size={54} /><b>{TEAM_BY_ID[live!.red].short}</b></div>
            </div>
            <small>{live!.games.length + 1}세트 · {TEAM_BY_ID[firstOf(d) === 'blue' ? live!.blue : live!.red].short} 선픽</small>
            <small>PATCH {patch.id}</small>
          </div>
          <PickTiles side="red" d={d} show={show} active={!!step && step.side === 'red' && !banPhase} preview={userSide === 'red' && myTurn && !banPhase ? sel : null} roster={rosters.red} canSwap={userSide === 'red' && finalizing} hideOff={userSide !== 'red' && !full} swapFrom={userSide === 'red' ? swapFrom : null} swapped={userSide === 'red' ? swapped : aiSwapped} onSwap={onSwap} />
        </div>
      </div>
    </div>
  )
}
