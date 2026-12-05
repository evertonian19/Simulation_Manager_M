// Compares the draft AI with real LCK drafts (src/data/draftPatterns.json): role taken at each pick slot, ban targeting, comp-type mix. Run: npm run draft-report [drafts]
import { PATCHES } from '../src/data'
import { aiChoose, pickWithRole } from '../src/ai/draftAI'
import { DRAFT_ORDER, applyAction, assignRoles, carryOver, currentStep, isDone, lockAfterGame, newDraft, type DraftState } from '../src/engine/draft'
import { RESPONSE_CHECK, SERIES_BAN_REPEAT, banResponseLift, poolShare, protectLift } from '../src/ai/draftBrain'
import { analyzeComp } from '../src/engine/compAnalysis'
import { Rng } from '../src/engine/rng'
import type { Side } from '../src/types'
import { roster } from '../tests/helpers'
import patterns from '../src/data/draftPatterns.json'

const TEAMS = ['T1', 'GEN', 'HLE', 'KT', 'DK', 'NS', 'BNK', 'DNS', 'DRX', 'BRO']
const ROLES = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
const SLOTS = ['B1', 'R1', 'R2', 'B2', 'B3', 'R3', 'R4', 'B4', 'B5', 'R5']

const INTENT = !process.argv.includes('--assigned')
let total = 0, same = 0
export function simulate(n: number) {
  const slot = SLOTS.map(() => ROLES.map(() => 0)), types: Record<string, number> = {}
  const ban = SLOTS.map(() => ROLES.map(() => 0))
  let secondBans = 0, secondOpen = 0
  const drafts: DraftState[] = []
  for (let i = 0; i < n; i++) {
    const a = TEAMS[i % 10], b = TEAMS[(i * 7 + 3) % 10 === i % 10 ? (i + 1) % 10 : (i * 7 + 3) % 10]
    const rng = new Rng(5000 + i * 37)
    let d = newDraft()
    const intent: Record<Side, string[]> = { blue: [], red: [] }
    while (!isDone(d)) {
      const side: Side = DRAFT_ORDER[d.step].side
      const ctx = { d, side, patch: PATCHES[0], rng, mine: roster(side === 'blue' ? a : b), theirs: roster(side === 'blue' ? b : a) }
      if (DRAFT_ORDER[d.step].kind === 'pick') { const r = pickWithRole(ctx); intent[side].push(r.role); d = applyAction(d, r.id) } else d = applyAction(d, aiChoose(ctx))
    }
    drafts.push(d)
    const roles: Record<Side, string[]> = { blue: [], red: [] }
    for (const side of ['blue', 'red'] as Side[]) {
      const team = side === 'blue' ? a : b
      const fits = assignRoles(d.picks[side], roster(team))
      d.picks[side].forEach((c, k) => { const assigned = fits.find((f) => f.champId === c)!.pos; roles[side].push(INTENT ? intent[side][k] : assigned); total++; if (assigned === intent[side][k]) same++ })
      const t = analyzeComp(d.picks[side]).type; types[t] = (types[t] ?? 0) + 1
    }
    // pick slots: blue k-th pick -> B-slots, red -> R-slots (draft order B1 R1 R2 B2 B3 R3 R4 B4 B5 R5)
    const bi = { blue: 0, red: 0 }
    DRAFT_ORDER.filter((s) => s.kind === 'pick').forEach((s, k) => { slot[k][ROLES.indexOf(roles[s.side][bi[s.side]++])]++ })
    void ban; void secondBans; void secondOpen
  }
  return { slot, types, drafts }
}

if (process.argv[1]?.endsWith('draft-report.ts')) {
  const n = Number(process.argv[2] ?? 200)
  const { slot, types } = simulate(n)
  const real = (patterns as unknown as { slotRole: { overall: number[][] }; typeShare: Record<string, number> })
  let worst = 0
  console.log(`role by pick slot over ${n} AI drafts (sim | real), TOP JGL MID ADC SUP`)
  slot.forEach((row, i) => {
    const t = row.reduce((x, y) => x + y, 0), p = row.map((v) => v / t), r = real.slotRole.overall[i]
    const tv = p.reduce((x, v, k) => x + Math.abs(v - r[k]), 0) / 2
    worst = Math.max(worst, tv)
    console.log(SLOTS[i], p.map((v) => String(Math.round(v * 100)).padStart(3)).join(' '), ' | ', r.map((v) => String(Math.round(v * 100)).padStart(3)).join(' '), `  TV ${tv.toFixed(2)}`)
  })
  console.log('worst slot TV', worst.toFixed(2), '| final assignment equals the intended role for', Math.round((same / total) * 100) + '% of picks')
  console.log('comp types sim', JSON.stringify(Object.fromEntries(Object.entries(types).map(([k, v]) => [k, +(v / (2 * n)).toFixed(2)]))), 'real', JSON.stringify(real.typeShare))
}

type RealX = {
  fearlessByGame: { game: number; top20Share: number; meanRank: number }[]
  slotChamp: { pick: { c: string; share: number }[][]; ban: { c: string; share: number }[][] }
  duoPairs: { r1r2: { pair: string; share: number }[]; b2b3: { pair: string; share: number }[] }
}
/** Series-level measurements of the AI's drafts (drift by game number, opening pick / ban concentration, duo pairs). */
export function seriesStats(n: number) {
  const real = patterns as unknown as RealX
  const rankOf = rankByPopularity()
  const byGame = [1, 2, 3, 4].map(() => ({ n: 0, top20: 0, rank: 0 }))
  const b1: Record<string, number> = {}, ban0: Record<string, number> = {}
  let duoHit = 0, duoN = 0, games = 0
  const link = { resp: [0, 0], protect: [0, 0], target: [0, 0] }, rep = { n: 0, share: 0 }
  const duoSet = { r1r2: new Set(real.duoPairs.r1r2.map((x) => x.pair)), b2b3: new Set(real.duoPairs.b2b3.map((x) => x.pair)) }
  for (let i = 0; i < n; i++) {
    const a = TEAMS[i % 10], b = TEAMS[(i * 3 + 1) % 10 === i % 10 ? (i + 2) % 10 : (i * 3 + 1) % 10]
    let locked: string[] = []
    let prevCarry: ReturnType<typeof carryOver> | undefined
    const rng = new Rng(9000 + i * 41)
    const len = 2 + (i % 3) // 2-4 games
    for (let g = 0; g < len; g++) {
      let d = newDraft(locked, 'blue', prevCarry)
      const [x, y] = g % 2 ? [b, a] : [a, b]
      while (!isDone(d)) {
        const side: Side = currentStep(d)!.side
        d = applyAction(d, aiChoose({ d, side, patch: PATCHES[0], rng, mine: roster(side === 'blue' ? x : y), theirs: roster(side === 'blue' ? y : x) }))
      }
      games++
      const picks = [...d.picks.blue, ...d.picks.red]
      byGame[g].n += picks.length
      byGame[g].top20 += picks.filter((c) => (rankOf[c] ?? 99) <= 20).length
      byGame[g].rank += picks.reduce((s, c) => s + (rankOf[c] ?? 99), 0)
      const first = d.picks.blue[0]; b1[first] = (b1[first] ?? 0) + 1
      const fb = d.bans.blue[0]; if (fb) ban0[fb] = (ban0[fb] ?? 0) + 1
      // R1+R2 are the red picks 0,1; B2+B3 the blue picks 1,2
      const key = (u: string, v: string) => [u, v].sort().join('+')
      duoN += 2; if (duoSet.r1r2.has(key(d.picks.red[0], d.picks.red[1]))) duoHit++; if (duoSet.b2b3.has(key(d.picks.blue[1], d.picks.blue[2]))) duoHit++
      // measured links: bans in the second rotation that answer an enemy pick / protect against our own, bans on the enemy's signature champions, bans carried over from the last game
      for (const side of ['blue', 'red'] as Side[]) {
        const other: Side = side === 'blue' ? 'red' : 'blue', team = side === 'blue' ? x : y, foes = roster(other === 'blue' ? x : y)
        const shown = d.picks[other].slice(0, 3), own = d.picks[side].slice(0, 3)
        d.bans[side].forEach((c, k) => {
          if (k >= 3) {
            link.resp[0]++; if (banResponseLift(shown, c) > 1) link.resp[1]++
            link.protect[0]++; if (protectLift(own, c) > 1) link.protect[1]++
          }
          link.target[0]++
          if (foes.some((p) => poolShare(p.pool, c) >= 0.1)) link.target[1]++
        })
        const before = prevCarry?.[team]
        if (before) { rep.n++; rep.share += d.bans[side].filter((c) => before.bans.includes(c)).length / Math.max(1, d.bans[side].length) }
      }
      prevCarry = { [x]: { bans: d.bans.blue, lost: false }, [y]: { bans: d.bans.red, lost: false } }
      locked = lockAfterGame(locked, d.picks.blue, d.picks.red)
    }
  }
  const realDuo = real.duoPairs.r1r2.reduce((s, x) => s + x.share, 0) / 2 + real.duoPairs.b2b3.reduce((s, x) => s + x.share, 0) / 2
  return { games, byGame: byGame.map((x) => ({ top20: x.n ? x.top20 / x.n : 0, rank: x.n ? x.rank / x.n : 0, n: x.n })), b1, ban0, duo: duoHit / duoN, realDuo, real, link, banRepeat: rep.n ? rep.share / rep.n : 0 }
}
/** Run: npm run draft-report -- 300 --series */
export function seriesReport(n: number) {
  const r = seriesStats(n), real = r.real
  console.log(`\nfearless drift over ${r.games} AI games in ${n} series (sim | real): top-20 share of picks, mean popularity rank`)
  r.byGame.forEach((x, i) => { if (!x.n) return; const q = real.fearlessByGame[i]; console.log(`game ${i + 1}  top20 ${x.top20.toFixed(2)} | ${q.top20Share.toFixed(2)}   rank ${x.rank.toFixed(1)} | ${q.meanRank.toFixed(1)}`) })
  const topShare = (m: Record<string, number>) => Object.entries(m).sort((p, q) => q[1] - p[1]).slice(0, 5).map(([c, v]) => `${c} ${(v / r.games * 100).toFixed(0)}%`).join(', ')
  console.log('B1 champions sim:', topShare(r.b1), '| real:', real.slotChamp.pick[0].slice(0, 5).map((x) => `${x.c} ${(x.share * 100).toFixed(0)}%`).join(', '))
  console.log('first ban sim:', topShare(r.ban0), '| real:', real.slotChamp.ban[0].slice(0, 5).map((x) => `${x.c} ${(x.share * 100).toFixed(0)}%`).join(', '))
  const pc = (v: number[]) => ((v[1] / Math.max(1, v[0])) * 100).toFixed(1) + '%'
  console.log(`measured links of the AI's bans (sim | real): second-rotation bans that answer an enemy pick ${pc(r.link.resp)} | ${(RESPONSE_CHECK.respBan * 100).toFixed(1)}%, protect bans ${pc(r.link.protect)} | ${(RESPONSE_CHECK.protectBan * 100).toFixed(1)}%, bans on the enemy's signature champions ${pc(r.link.target)} | ${(RESPONSE_CHECK.targetBan * 100).toFixed(1)}%`)
  console.log(`bans repeated from the previous game of a series: ${(r.banRepeat * 100).toFixed(1)}% | real ${(((SERIES_BAN_REPEAT.win + SERIES_BAN_REPEAT.loss) / 2) * 100).toFixed(1)}%`)
  console.log(`duo pairs (n>=8 in real drafts) among the AI's R1R2/B2B3 pairs: ${(r.duo * 100).toFixed(1)}% | real ${(r.realDuo * 100).toFixed(1)}%`)
}
function rankByPopularity(): Record<string, number> {
  const pc = (patterns as unknown as { pickCount: Record<string, number> }).pickCount
  return Object.fromEntries(Object.entries(pc).sort((a, b) => b[1] - a[1]).map(([k], i) => [k, i + 1]))
}
if (process.argv[1]?.endsWith('draft-report.ts') && process.argv.includes('--series')) seriesReport(Number(process.argv[2] ?? 120))
