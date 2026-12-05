import { PLAYER_BY_ID } from '../data'
import { condOf, type CondMap } from './condition'
import type { Coach } from '../types'
import type { PartResult } from './matchSim'
import { personalityOf } from './psyche'
import type { Rng } from './rng'

export type Tone = 'praise' | 'calm' | 'motivate' | 'criticize' | 'angry' | 'expect'
export type PickKind = 'praise' | 'criticize' | 'angry' | 'trust' | 'lane' | 'objective'
/** How a player took the words: the FM-style "it depends on the person" outcome. */
export type ReactionKind = 'spur' | 'accept' | 'crush' | 'backlash' | 'complacent' | 'pressure' | 'none'
export const REACTION_LABEL: Record<ReactionKind, string> = { spur: '자극받음', accept: '수긍', crush: '기죽음', backlash: '반발', complacent: '안일해짐', pressure: '부담', none: '' }
export interface Pick { playerId: string; kind: PickKind }
export interface TalkInput {
  parts: PartResult[]          // the manager's five from the game that just ended
  won: boolean
  score: [number, number]      // series score after that game: [mine, theirs]
  bestOf: number
  /** The manager. Leadership scales how far praise/encouragement goes, discipline cushions harsh words, motivation decides whether the words land at all. */
  coach?: Coach
  cond?: CondMap
}
export interface Reaction { playerId: string; ign: string; text: string; mood: 'up' | 'neutral' | 'down'; dMorale: number; dValue: number; kind: ReactionKind }
/** What the coach says out loud (`to` = the one player it is aimed at, otherwise the whole team). */
export interface CoachLine { text: string; to?: string }
export interface TalkOutcome { reactions: Reaction[]; focus: Record<string, 'lane' | 'objective'>; summary: string; coachLines: CoachLine[] }

export const TONES: { id: Tone; label: string; desc: string }[] = [
  { id: 'praise', label: '칭찬', desc: '잘한 점을 짚어 자신감을 심어준다. 졌을 땐 효과가 작다.' },
  { id: 'calm', label: '진정', desc: '차분히 정리한다. 패배 후 피로와 동요를 가라앉힌다.' },
  { id: 'motivate', label: '격려', desc: '반전을 이야기하며 의욕을 끌어올린다. 멘탈 높은 선수에게 잘 먹힌다.' },
  { id: 'criticize', label: '질책', desc: '실수를 정면으로 지적한다. 자극받는 선수도, 기죽거나 반발하는 선수도 있다.' },
  { id: 'angry', label: '분노', desc: '테이블을 내려치며 화를 낸다. 효과는 크지만 기죽거나 반발할 위험도 크다.' },
  { id: 'expect', label: '기대 표명', desc: '"이길 거라 믿는다" 승부욕 있는 선수는 올라가지만 부담을 느끼는 선수도 있다.' },
]
export const PICKS: { id: PickKind; label: string; desc: string }[] = [
  { id: 'praise', label: '칭찬', desc: '이 선수만 따로 칭찬' },
  { id: 'criticize', label: '질책', desc: '이 선수의 플레이를 지적' },
  { id: 'angry', label: '분노', desc: '이 선수에게 크게 화를 낸다 (고위험)' },
  { id: 'trust', label: '신뢰 표현', desc: '"너를 믿는다" 위축·불만 상태에 효과적' },
  { id: 'lane', label: '라인전 집중', desc: '다음 세트 라인전 +5%' },
  { id: 'objective', label: '오브젝트 우선', desc: '다음 세트 운영·오브젝트 판단 +6%, 라인전 -2%' },
]

const BASE: Record<Tone, { w: number; l: number; value: number }> = {
  praise: { w: 0.8, l: 0.2, value: 0 },
  calm: { w: 0.1, l: 0.5, value: 4 },
  motivate: { w: 0.3, l: 0.6, value: 0 },
  criticize: { w: -0.6, l: 0.1, value: 0 },
  angry: { w: -0.8, l: -0.3, value: 0 },
  expect: { w: 0.5, l: 0.2, value: 0 },
}
const MENTAL_K: Record<Tone, number> = { praise: 0.3, calm: 0.2, motivate: 1.0, criticize: 1.2, angry: 1.2, expect: 0.6 }

const LINES = {
  up: ['네, 다음 세트는 제대로 보여드리겠습니다.', '좋아요! 흐름 가져옵시다.', '믿어주셔서 감사합니다. 해보겠습니다!', '다들 힘내자. 아직 충분히 이길 수 있어.'],
  neutral: ['알겠습니다.', '네, 다음 세트 준비하겠습니다.', '(고개를 끄덕인다)'],
  down: ['…네.', '솔직히 좀 억울하네요.', '알겠어요. 그런데 부담되네요.', '(말없이 고개를 숙인다)'],
}
const PICK_LINES: Record<PickKind, { up: string[]; down: string[] }> = {
  praise: { up: ['감독님 말씀 들으니 자신감이 생겨요.', '더 잘해서 보답할게요.'], down: ['…칭찬은 감사한데, 제 플레이엔 만족이 안 돼요.'] },
  criticize: { up: ['맞는 말씀이에요. 더 집중하겠습니다.', '제가 놓친 부분 인정합니다. 고치겠습니다.'], down: ['제 탓이라는 건 아는데… 그래도 좀 아프네요.', '알겠습니다. (표정이 굳는다)'] },
  angry: { up: ['…네. 정신 차리겠습니다.'], down: ['…(입술을 깨문다)'] },
  trust: { up: ['믿어주셔서 감사합니다. 실망시키지 않겠습니다.'], down: ['…감사합니다.'] },
  lane: { up: ['라인전부터 확실히 눌러볼게요.'], down: ['라인전… 부담이 크네요.'] },
  objective: { up: ['오브젝트 타이밍 맞춰서 움직일게요.'], down: ['저도 하고 싶은데, 라인이 걱정돼요.'] },
}

// What the coach says for each tone (after a won / lost set). Drawn after all player reactions, so the reactions of a seed never change.
const COACH_LINES: Record<Tone, { win: string[]; loss: string[] }> = {
  praise: { win: ['좋았어, 다들 잘했다. 이 흐름 그대로 가자.', '오늘 호흡 좋다. 자신감 가져도 된다.'], loss: ['졌지만 잘한 부분도 많았다. 고개 들어.', '내용은 나쁘지 않았다. 한 끗 차이야.'] },
  calm: { win: ['들뜨지 말고 차분하게, 다음 세트도 똑같이 하자.', '이겼다고 풀어지지 마. 하던 대로만 하면 된다.'], loss: ['괜찮아, 숨 한번 고르자. 아직 안 끝났다.', '진 건 잊고 다음 세트만 생각하자.'] },
  motivate: { win: ['이 기세로 끝내자. 한 세트만 더!', '지금 분위기면 충분히 가져온다.'], loss: ['아직 안 졌다. 한 세트씩 뒤집으면 돼!', '여기서부터가 진짜다. 반전 보여주자.'] },
  criticize: { win: ['이겼지만 실수가 많았다. 그건 짚고 넘어가자.', '결과는 좋은데 내용은 아쉬웠어. 고쳐야 할 게 있다.'], loss: ['오늘 판단이 너무 안일했다. 뭐가 문제였는지 생각해 봐.', '같은 실수를 반복하고 있어. 정신 차리자.'] },
  angry: { win: ['이기고도 이런 플레이가 나오냐! 다들 똑바로 해!', '운 좋게 이긴 거야. 이대로면 다음엔 못 이겨!'], loss: ['이게 지금 LCK 경기야? 다들 정신 차려!', '대체 뭘 하자는 거야! 준비한 게 하나도 안 보여!'] },
  expect: { win: ['난 너희가 이길 거라 믿는다. 그대로 보여줘.', '우승 후보답게, 끝까지 간다.'], loss: ['그래도 난 너희를 믿는다. 이 팀은 이 정도가 아니야.', '이길 수 있는 팀이다. 기대하고 있어.'] },
}
const PICK_COACH_LINES: Record<PickKind, string[]> = {
  praise: ['{ign}, 오늘 네 플레이 좋았다. 잘했어.', '{ign}, 방금 그 판단 아주 좋았다.'],
  criticize: ['{ign}, 아까 그 플레이는 아쉬웠다. 짚고 가자.', '{ign}, 그 타이밍엔 그러면 안 됐어.'],
  angry: ['{ign}! 너 지금 뭐 하는 거야!', '{ign}, 이게 최선이었다고 말할 수 있어?'],
  trust: ['{ign}, 난 너 믿는다. 네 플레이만 해.', '{ign}, 위축될 필요 없어. 내가 널 믿는다.'],
  lane: ['{ign}, 다음 세트는 라인전부터 확실히 눌러줘.', '{ign}, 초반부터 주도권 잡자.'],
  objective: ['{ign}, 다음 세트는 오브젝트 타이밍 먼저 보자.', '{ign}, 운영 쪽 콜 네가 잘 챙겨줘.'],
}
// Lines only one coach says (key = the coach's ign in lower case); they replace the generic line for that tone / instruction, win or lose.
const COACH_SPECIAL: Record<string, Partial<Record<Tone | PickKind, string[]>>> = {
  cvmax: { angry: ['왜 달리기를 하는데 거꾸로 뛰어??', '통나무를 왜 안 들으려고 해??', '끝낼 수 있어도 끝내지 마! 상대가 못하길 바라지 말라고!'] },
}
const PRE_COACH_LINES: Record<PreTalk, string[]> = {
  motivate: ['준비한 대로만 하자. 오늘 보여주는 거다!', '다들 연습한 만큼만 하면 된다. 가자!'],
  calm: ['긴장하지 마. 평소처럼, 차분하게.', '숨 크게 쉬고, 하던 대로 하자.'],
  joke: ['야, 너무 굳었다. 웃으면서 하자, 웃으면서.', '오늘 지면 내가 저녁 쏜다. 이기면? 그것도 내가 쏜다.'],
}

const REACT_LINES: Record<ReactionKind, string[]> = {
  spur: ['그 말, 가슴에 박혔습니다. 보여드리겠습니다.', '맞아요, 더 독하게 해볼게요.', '이를 악물었다. 눈빛이 달라졌다.'],
  accept: ['…알겠습니다.', '네, 받아들이겠습니다.', '(담담히 고개를 끄덕인다)'],
  crush: ['…죄송합니다. (고개를 푹 숙인다)', '제가 이렇게 못하나 싶네요…', '(말없이 시선을 피한다)'],
  backlash: ['저도 최선을 다했는데, 그렇게까지 말씀하셔야 합니까?', '(헤드셋을 벗고 자리를 뜬다)', '솔직히 납득이 안 갑니다.'],
  complacent: ['이 정도면 괜찮았던 거죠? 다음에도 비슷하게 하면 되겠네요.'],
  pressure: ['…기대가 크시니 부담이 되네요.', '(침을 삼킨다) 잘해야 할 텐데…'],
  none: [],
}
const perfOf = (p: PartResult, avg: number) => (p.score >= avg * 1.12 ? 'good' : p.score <= avg * 0.8 || p.deaths >= 6 ? 'poor' : 'mid')

export function holdTalk(input: TalkInput, tone: Tone | null, pick: Pick | null, rng: Rng): TalkOutcome {
  const need = Math.ceil(input.bestOf / 2)
  const avg = input.parts.reduce((a, p) => a + p.score, 0) / Math.max(1, input.parts.length)
  const matchPointAgainst = input.score[1] === need - 1 && input.score[0] < need - 1
  const reactions: Reaction[] = []
  const focus: TalkOutcome['focus'] = {}

  for (const p of input.parts) {
    const mental = PLAYER_BY_ID[p.playerId]?.attrs.mental ?? 70
    const perf = perfOf(p, avg)
    let dM = 0, dV = 0
    if (tone) {
      const b = BASE[tone]
      dM = input.won ? b.w : b.l
      dV = b.value
      if (tone === 'praise') dM += perf === 'good' ? 0.4 : perf === 'poor' ? (mental >= 70 ? -0.6 : -0.3) : 0
      if (tone === 'calm') dM += perf === 'poor' ? 0.3 : 0
      if (tone === 'motivate') dM += perf === 'good' ? 0.2 : 0.1
      if (tone === 'criticize') dM += perf === 'good' ? -0.9 : perf === 'poor' ? (mental >= 65 ? 0.3 : -0.6) : 0
      dM += ((mental - 70) / 100) * MENTAL_K[tone]
      if (matchPointAgainst && (tone === 'motivate' || tone === 'calm')) dM += 0.2
    }
    let landed = true
    if (input.coach && (tone || (pick && pick.playerId === p.playerId))) {
      const { leadership, motivation, discipline } = input.coach.attrs
      dM *= dM > 0 ? 0.7 + (leadership / 100) * 0.6 : 1.3 - (discipline / 100) * 0.6
      const cv = input.cond ? condOf(input.cond, p.playerId).value : 60
      if (cv < 35) dM += tone === 'calm' ? 0.3 : tone === 'criticize' ? -0.4 : 0
      if (input.score[1] >= 2 && input.score[0] === 0 && tone === 'motivate') dM += 0.25 * (leadership / 100)
      if (input.won && tone === 'praise' && perf !== 'good') dM -= 0.15
      if (rng.chance(Math.max(0, 0.55 - motivation / 100) * 0.8)) { dM *= 0.3; landed = false }
    }
    let line: string | null = null
    if (pick && pick.playerId === p.playerId) {
      if (pick.kind === 'praise') {
        dM += 1.0 + (perf === 'good' ? 0.4 : perf === 'poor' ? (mental >= 70 ? -0.6 : 0.3) : 0)
      } else if (pick.kind === 'criticize') {
        dM += perf === 'poor' ? (mental >= 65 ? 0.5 : -0.8) : -1.0
      } else if (pick.kind === 'lane' || pick.kind === 'objective') {
        dM += 0.3
        focus[p.playerId] = pick.kind
      }
    }
    // --- who the player is decides how the words land (Football-Manager style) ---
    const ps = PLAYER_BY_ID[p.playerId]
    const pers = ps ? personalityOf(ps) : { temper: 50, resilience: 50, ambition: 55, ego: 50, label: '' }
    const mine = pick && pick.playerId === p.playerId ? pick.kind : null
    const angry = tone === 'angry' || mine === 'angry'
    const harsh = angry || tone === 'criticize' || mine === 'criticize'
    const grudge = (input.cond ? condOf(input.cond, p.playerId).upset ?? 0 : 0) > 0
    let kind: ReactionKind = 'none'
    if (harsh && landed) {
      const w: [ReactionKind, number][] = [
        ['spur', 0.5 + pers.ambition / 60 + pers.resilience / 80 + (perf === 'poor' ? 0.8 : perf === 'good' ? -0.6 : 0)],
        ['accept', 1.1],
        ['crush', Math.max(0.05, (60 - pers.resilience) / 25) + (angry ? 0.6 : 0) + (perf === 'good' ? 0.5 : 0) + (input.won ? 0 : 0.2)],
        ['backlash', Math.max(0.05, (pers.ego + pers.temper) / 110 - 0.4 + (perf === 'good' ? 0.9 : 0) + (angry ? 0.5 : 0) + (grudge ? 0.7 : 0))],
      ].map(([k, v]) => [k, Math.max(0.02, v as number)] as [ReactionKind, number])
      let r = rng.range(0, w.reduce((a, x) => a + x[1], 0))
      kind = w[w.length - 1][0]
      for (const [k, v] of w) { r -= v; if (r <= 0) { kind = k; break } }
      const mag = (angry ? 1.3 : 1) + (tone && mine && (tone === 'criticize' || tone === 'angry') ? 0.3 : 0)
      const effect = kind === 'spur' ? 0.9 * mag : kind === 'accept' ? 0.1 : kind === 'crush' ? -1.1 * mag : -0.7 * mag
      dM = input.coach ? effect * (effect > 0 ? 0.7 + (input.coach.attrs.leadership / 100) * 0.6 : 1.3 - (input.coach.attrs.discipline / 100) * 0.6) : effect
      dV = kind === 'crush' ? -3 : 0
    } else if (landed && (tone === 'praise' || mine === 'praise') && perf === 'poor' && pers.ambition < 45 && rng.chance(0.5)) {
      kind = 'complacent'; dM = 0.3; dV = -4
    } else if (landed && tone === 'expect') {
      if (pers.resilience < 45 && rng.chance(0.5)) { kind = 'pressure'; dM = -0.4 } else dM += 0.2 + (pers.ambition - 50) / 120
    }
    if (landed && mine === 'trust') dM += (perf === 'good' ? 0.5 : 1.1) + (grudge ? 0.4 : 0)
    if (grudge && dM > 0 && kind !== 'spur') dM *= 0.6
    const mood: Reaction['mood'] = dM >= 0.4 ? 'up' : dM <= -0.3 ? 'down' : 'neutral'
    if (kind !== 'none') line = rng.pick(REACT_LINES[kind])
    else if (pick && pick.playerId === p.playerId && mood !== 'neutral' && PICK_LINES[pick.kind]) line = rng.pick(PICK_LINES[pick.kind][mood])
    reactions.push({ playerId: p.playerId, ign: p.ign, text: !landed ? '(감독님의 말이 와닿지 않는 눈치다)' : (line ?? rng.pick(LINES[mood])), mood, dMorale: +dM.toFixed(2), dValue: dV, kind })
  }
  const avgM = reactions.reduce((a, r) => a + r.dMorale, 0) / Math.max(1, reactions.length)
  const summary = !tone && !pick ? '대화 없이 다음 세트를 준비한다.' : avgM >= 0.5 ? '선수들의 눈빛이 달라졌다. 분위기가 살아난다.' : avgM >= 0 ? '선수들은 담담하게 받아들였다.' : '라커룸 분위기가 무겁다. 말이 지나쳤을지도 모른다.'
  const coachLines: CoachLine[] = []
  const special = COACH_SPECIAL[input.coach?.ign.toLowerCase() ?? '']
  if (tone) coachLines.push({ text: rng.pick(special?.[tone] ?? COACH_LINES[tone][input.won ? 'win' : 'loss']) })
  if (pick) { const ign = input.parts.find((x) => x.playerId === pick.playerId)?.ign ?? ''; coachLines.push({ text: special?.[pick.kind] ? `${ign}, ${rng.pick(special[pick.kind]!)}` : rng.pick(PICK_COACH_LINES[pick.kind]).replace('{ign}', ign), to: pick.playerId }) }
  return { reactions, focus, summary, coachLines }
}

/** Applies the reactions to the persistent condition map. */
export function applyTalk(map: CondMap, outcome: TalkOutcome): CondMap {
  const next = { ...map }
  for (const r of outcome.reactions) {
    const c = condOf(map, r.playerId)
    const upset = r.kind === 'backlash' ? 2 : r.dMorale >= 0.4 ? Math.max(0, (c.upset ?? 0) - 1) : (c.upset ?? 0)
    next[r.playerId] = { ...c, value: Math.max(0, Math.min(100, c.value + r.dValue)), morale: Math.max(-3, Math.min(3, c.morale + r.dMorale)), upset }
  }
  return next
}

// ---- pre-match word (lineup screen) ----
export type PreTalk = 'motivate' | 'calm' | 'joke'
export const PRE_TALKS: { id: PreTalk; label: string; desc: string }[] = [
  { id: 'motivate', label: '격려', desc: '자신감을 끌어올린다. 멘탈이 높은 선수에게 잘 먹힌다.' },
  { id: 'calm', label: '침착', desc: '긴장을 풀고 컨디션을 조금 회복한다.' },
  { id: 'joke', label: '농담', desc: '분위기를 푼다. 효과가 들쭉날쭉하다.' },
]
const PRE_LINES: Record<PreTalk, { up: string[]; down: string[] }> = {
  motivate: { up: ['오늘 해봅시다!', '믿고 따라가겠습니다.'], down: ['…네. (조금 부담스러운 표정)'] },
  calm: { up: ['숨 돌렸어요. 차분히 할게요.', '긴장이 좀 풀리네요.'], down: ['네, 알겠습니다.'] },
  joke: { up: ['하하, 덕분에 긴장 풀렸어요.', '감독님 농담 오랜만에 웃기네요.'], down: ['…(썰렁한 분위기)', '네? 아… 네.'] },
}
/** A short word before the game: small morale change scaled by the coach's leadership; motivation decides whether it lands. */
export function preTalk(players: { id: string; ign: string }[], kind: PreTalk, coach: Coach | undefined, rng: Rng): TalkOutcome {
  const lead = (coach?.attrs.leadership ?? 60) / 100, mot = (coach?.attrs.motivation ?? 60) / 100
  const reactions: Reaction[] = players.map((pl) => {
    const mental = PLAYER_BY_ID[pl.id]?.attrs.mental ?? 65
    let dM = kind === 'motivate' ? 0.35 + (mental - 65) / 120 : kind === 'calm' ? 0.2 : rng.range(-0.3, 0.6)
    dM *= 0.7 + lead * 0.6
    if (rng.chance(Math.max(0, 0.5 - mot) * 0.8)) dM *= 0.2
    const dV = kind === 'calm' ? 3 : 0
    const mood: Reaction['mood'] = dM >= 0.25 ? 'up' : dM <= -0.1 ? 'down' : 'neutral'
    return { playerId: pl.id, ign: pl.ign, text: mood === 'neutral' ? '(고개를 끄덕인다)' : rng.pick(PRE_LINES[kind][mood]), mood, dMorale: +dM.toFixed(2), dValue: dV, kind: 'none' }
  })
  const avg = reactions.reduce((a, r) => a + r.dMorale, 0) / Math.max(1, reactions.length)
  return { reactions, focus: {}, coachLines: [{ text: rng.pick(PRE_COACH_LINES[kind]) }], summary: avg >= 0.3 ? '선수들의 표정이 한결 밝아졌다.' : avg >= 0.1 ? '선수들은 차분히 받아들였다.' : '말이 크게 와닿지 않은 것 같다.' }
}
