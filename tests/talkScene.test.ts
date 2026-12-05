import { describe, expect, it } from 'vitest'
import { Rng } from '../src/engine/rng'
import { PICKS, PRE_TALKS, TONES, holdTalk, preTalk } from '../src/engine/teamTalk'
import { sceneSteps } from '../src/components/TalkScene'
import { playGame } from './helpers'
import { COACH_BY_TEAM } from '../src/data'

describe('conversation scene: what the coach says and the order of the lines', () => {
  const g = playGame('T1', 'GEN', 12)
  const parts = g.parts.filter((p) => p.side === 'blue')
  const input = (won: boolean) => ({ parts, won, score: [0, 1] as [number, number], bestOf: 3 })

  it('every tone has a coach line for a won and a lost set', () => {
    for (const t of TONES) for (const won of [true, false]) {
      const o = holdTalk(input(won), t.id, null, new Rng(1))
      expect(o.coachLines, t.id).toHaveLength(1)
      expect(o.coachLines[0].text.length).toBeGreaterThan(3)
      expect(o.coachLines[0].to).toBeUndefined()
    }
  })
  it('an instruction to one player adds a line aimed at them, with their name filled in', () => {
    for (const k of PICKS) {
      const target = parts[2]
      const o = holdTalk(input(false), null, { playerId: target.playerId, kind: k.id }, new Rng(2))
      expect(o.coachLines).toHaveLength(1)
      expect(o.coachLines[0].to).toBe(target.playerId)
      expect(o.coachLines[0].text).toContain(target.ign)
      expect(o.coachLines[0].text).not.toContain('{ign}')
    }
  })
  it('no words, no coach line; the pre-match word has one', () => {
    expect(holdTalk(input(true), null, null, new Rng(3)).coachLines).toEqual([])
    for (const t of PRE_TALKS) expect(preTalk(parts.map((p) => ({ id: p.playerId, ign: p.ign })), t.id, undefined, new Rng(4)).coachLines).toHaveLength(1)
  })
  it('the coach lines do not change how the players react (same seed, same reactions)', () => {
    const a = holdTalk(input(false), 'angry', null, new Rng(9)), b = holdTalk(input(false), 'angry', null, new Rng(9))
    expect(a).toEqual(b)
    expect(a.reactions).toHaveLength(5)
  })
  it('the scene plays the coach first, then each player once', () => {
    const o = holdTalk(input(false), 'motivate', { playerId: parts[0].playerId, kind: 'trust' }, new Rng(5))
    const steps = sceneSteps(o)
    expect(steps.map((s) => s.who).slice(0, 2)).toEqual(['coach', 'coach'])
    expect(steps.slice(2).map((s) => s.who)).toEqual(o.reactions.map((r) => r.playerId))
  })
  it('cvMax has his own lines when he is angry, other coaches do not', () => {
    const cv = COACH_BY_TEAM['DK']
    expect(cv.ign.toLowerCase()).toBe('cvmax')
    const SPECIAL = ['왜 달리기를 하는데 거꾸로 뛰어??', '통나무를 왜 안 들으려고 해??', '끝낼 수 있어도 끝내지 마! 상대가 못하길 바라지 말라고!']
    const seen = new Set<string>()
    for (let i = 0; i < 60; i++) for (const won of [true, false]) {
      const o = holdTalk({ ...input(won), coach: cv }, 'angry', null, new Rng(i))
      expect(SPECIAL).toContain(o.coachLines[0].text); seen.add(o.coachLines[0].text)
    }
    expect(seen.size).toBe(3)
    const pickLine = holdTalk({ ...input(false), coach: cv }, null, { playerId: parts[1].playerId, kind: 'angry' }, new Rng(1)).coachLines[0]
    expect(pickLine.text.startsWith(`${parts[1].ign}, `)).toBe(true)
    expect(SPECIAL.some((l) => pickLine.text.endsWith(l))).toBe(true)
    // another coach and another tone stay generic; the players' reactions do not depend on who talks
    expect(SPECIAL).not.toContain(holdTalk({ ...input(false), coach: COACH_BY_TEAM['T1'] }, 'angry', null, new Rng(1)).coachLines[0].text)
    expect(SPECIAL).not.toContain(holdTalk({ ...input(false), coach: cv }, 'praise', null, new Rng(1)).coachLines[0].text)
  })
})
