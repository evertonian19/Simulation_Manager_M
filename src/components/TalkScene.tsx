import { useState } from 'react'
import { coachName } from '../engine/coach'
import { REACTION_LABEL, type CoachLine, type Reaction, type TalkOutcome } from '../engine/teamTalk'
import type { Coach } from '../types'
import { CoachPhoto } from './CoachCard'
import { PlayerAvatar } from './Portraits'
import '../styles/talk.css'

export interface SceneCast { id: string; ign: string; role: string }
interface Step { who: 'coach' | string; text: string; mood?: 'up' | 'neutral' | 'down'; badge?: string; dMorale?: number; to?: string }

/** The order of a conversation: the coach's lines first, then every player's answer. */
export function sceneSteps(outcome: TalkOutcome): Step[] {
  return [
    ...(outcome.coachLines ?? []).map((l): Step => ({ who: 'coach', text: l.text, to: l.to })),
    ...outcome.reactions.map((r): Step => ({ who: r.playerId, text: r.text, mood: r.mood, badge: r.kind !== 'none' ? REACTION_LABEL[r.kind] : undefined, dMorale: r.dMorale })),
  ]
}

/** What the coach said, whole and for good: one bubble with every line (an instruction to one player names that player). */
export function CoachBubble({ lines, players }: { lines: CoachLine[]; players: SceneCast[] }) {
  return (
    <div className="ts-bubble coach">
      {lines.map((l, i) => (
        <p key={i}>
          {l.to && <em className="ts-to">→ {players.find((p) => p.id === l.to)?.ign}</em>}
          “{l.text}”
        </p>
      ))}
    </div>
  )
}

/** A player's answer: reaction badge, morale change and the line itself. */
export function ReactionBubble({ r }: { r: Reaction }) {
  return (
    <div className={`ts-bubble ${r.mood}`}>
      <span className="ts-delta">{r.kind !== 'none' && <em className="ts-badge">{REACTION_LABEL[r.kind]}</em>}{r.dMorale >= 0 ? '▲' : '▼'} 사기 {r.dMorale > 0 ? '+' : ''}{r.dMorale.toFixed(1)}</span>
      “{r.text}”
    </div>
  )
}

/**
 * A conversation scene: the coach's face with his bubble (shown whole, it stays), and the players' faces beside him.
 * One click on the button lets all players answer at once; their bubbles stay too. `onDone` fires when they have answered.
 */
export function TalkScene({ coach, players, outcome, compact = false, onDone }: { coach: Coach | undefined; players: SceneCast[]; outcome: TalkOutcome; compact?: boolean; onDone?: () => void }) {
  const [answered, setAnswered] = useState(false)
  const faces = compact ? { coach: 84, player: 56 } : { coach: 120, player: 72 }
  const aimed = new Set((outcome.coachLines ?? []).flatMap((l) => (l.to ? [l.to] : [])))
  const answer = () => { setAnswered(true); onDone?.() }

  return (
    <div className={`ts-scene lol-frame ${compact ? 'compact' : ''}`}>
      <div className="ts-who ts-coach active">
        {coach ? <CoachPhoto coach={coach} size={faces.coach} /> : <div className="ts-nophoto" style={{ width: faces.coach, height: faces.coach }}>?</div>}
        <b>{coach ? coachName(coach) : '감독'}</b><small>감독</small>
        {outcome.coachLines.length > 0 && <CoachBubble lines={outcome.coachLines} players={players} />}
      </div>
      <div className="ts-players">
        {players.map((p) => {
          const r = answered ? outcome.reactions.find((x) => x.playerId === p.id) : undefined
          return (
            <div key={p.id} className={`ts-who ${aimed.has(p.id) && !answered ? 'aimed' : ''} ${answered ? '' : 'dim'}`}>
              <span className="ts-role">{p.role}</span>
              <PlayerAvatar playerId={p.id} size={faces.player} />
              <b>{p.ign}</b>
              {r && <ReactionBubble r={r} />}
            </div>
          )
        })}
      </div>
      {!answered && <button className="ts-answer" onClick={answer}>선수들의 반응 보기 ▶</button>}
    </div>
  )
}
