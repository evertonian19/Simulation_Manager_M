// npm run audit-ratings [-- --old path/to/players.json]
// Validates ratings by prediction, not by self-consistency: ratings built from earlier games must predict later games.
//  - Train: ratings as of 2025-07-01 predict LCK games of 2025 H2 (parameters and the strength->probability slope are chosen here only).
//  - Test:  ratings as of 2026-06-01 predict later 2026 LCK games with the parameters fixed from the train period.
//  - Baseline: 50/50, and (optionally) the previous hand-derived ratings applied to the same test games (they saw the whole season, so they are favoured).
import { readFileSync, writeFileSync } from 'node:fs'
import { leagueGames } from './games'
import { GAME_RATING_PARAMS, keyOf, rate, type PG, type Params, type Rating } from './ratings'

export const TRAIN_FROM = '2025-04-01', TRAIN_END = '2026-01-01', TEST_END = '2027-01-01', STEP_DAYS = 14
const isLck = (g: PG) => g.page.startsWith('LCK/')
const sig = (x: number) => 1 / (1 + Math.exp(-x))
const DAYMS = 86400000

interface Game { date: string; a: PG[]; b: PG[]; aWin: boolean }
function games(pg: PG[], from: string, to: string, filter: (g: PG) => boolean): Game[] {
  const by = new Map<string, PG[]>()
  for (const g of pg) if (g.date >= from && g.date < to && filter(g)) { const a = by.get(g.gameId) ?? []; a.push(g); by.set(g.gameId, a) }
  const out: Game[] = []
  for (const rows of by.values()) {
    const t = [...new Set(rows.map((r) => r.team))]
    if (t.length !== 2) continue
    const a = rows.filter((r) => r.team === t[0]), b = rows.filter((r) => r.team === t[1])
    out.push({ date: rows[0].date, a, b, aWin: a[0].win })
  }
  return out
}
type Strength = (g: PG) => number
const diff = (gm: Game, s: Strength) => gm.a.reduce((x, g) => x + s(g), 0) - gm.b.reduce((x, g) => x + s(g), 0)
function logloss(gs: Game[], s: Strength, beta: number) {
  let ll = 0, ok = 0
  for (const g of gs) { const p = Math.min(0.999, Math.max(0.001, sig(beta * diff(g, s)))); ll -= Math.log(g.aWin ? p : 1 - p); if ((p > 0.5) === g.aWin) ok++ }
  return { ll: ll / gs.length, acc: ok / gs.length }
}
const strengthOf = (r: Map<string, Rating>): Strength => (g) => r.get(keyOf(g.link, g.role))?.z ?? 0

/** A game with the team-strength gap computed from ratings made only from earlier games (refreshed every STEP_DAYS). */
interface Pred { date: string; d: number; aWin: boolean; lck: boolean }
/** Walk-forward: ratings as of each refresh date predict the games of the following STEP_DAYS days. */
export function walkForward(pg: PG[], p: Params, from: string, to: string): Pred[] {
  const out: Pred[] = []
  for (let t = Date.parse(from); t < Date.parse(to); t += STEP_DAYS * DAYMS) {
    const lo = new Date(t).toISOString().slice(0, 10), hi = new Date(t + STEP_DAYS * DAYMS).toISOString().slice(0, 10)
    const gs = games(pg, lo, hi, () => true)
    if (!gs.length) continue
    const s = strengthOf(rate(pg, lo, p))
    for (const g of gs) out.push({ date: g.date, d: diff(g, s), aWin: g.aWin, lck: g.a[0].page.startsWith('LCK/') })
  }
  return out
}
const predLoss = (ps: Pred[], beta: number) => {
  let ll = 0, ok = 0
  for (const g of ps) { const q = Math.min(0.999, Math.max(0.001, sig(beta * g.d))); ll -= Math.log(g.aWin ? q : 1 - q); if ((q > 0.5) === g.aWin) ok++ }
  return { ll: ll / ps.length, acc: ok / ps.length }
}
const fitBetaP = (ps: Pred[]) => { let best = { b: 0.05, ll: Infinity }; for (let b = 0.02; b <= 1.2; b += 0.02) { const { ll } = predLoss(ps, b); if (ll < best.ll) best = { b, ll } } return best.b }

export function tune(pg: PG[]) {
  const grid: { p: Params; ll: number; beta: number; n: number }[] = []
  for (const preset of ['lane', 'balanced', 'impact'] as const) for (const k of [20, 40, 70]) for (const resW of [0, 0.2, 0.4]) for (const halfLifeDays of [250, 450]) {
    const p: Params = { preset, k, resW, halfLifeDays }
    const ps = walkForward(pg, p, TRAIN_FROM, TRAIN_END).filter((x) => x.lck || true)
    const beta = fitBetaP(ps)
    grid.push({ p, beta, ll: predLoss(ps, beta).ll, n: ps.length })
  }
  grid.sort((a, b) => a.ll - b.ll)
  return { grid }
}

const pearson = (x: number[], y: number[]) => { const mx = x.reduce((a, b) => a + b, 0) / x.length, my = y.reduce((a, b) => a + b, 0) / y.length; let s = 0, a = 0, b = 0; x.forEach((v, i) => { s += (v - mx) * (y[i] - my); a += (v - mx) ** 2; b += (y[i] - my) ** 2 }); return s / Math.sqrt(a * b) }
const rank = (xs: number[]) => { const o = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); const r = new Array(xs.length); o.forEach(([, i], k) => { r[i] = k }); return r }
const spearman = (x: number[], y: number[]) => pearson(rank(x), rank(y))

export function audit(pg: PG[], oldPlayers?: { ign: string; role: string; overall: number }[], shipped: Params = GAME_RATING_PARAMS) {
  const lines: string[] = [], fails: string[] = []
  const say = (s: string) => { lines.push(s); console.log(s) }
  const { grid } = tune(pg)
  const best = grid[0]
  const fmt = (p: Params) => `${p.preset}/k${p.k}/res${p.resW}/hl${p.halfLifeDays}`
  say(`# Ratings audit\n\nMethod: walk-forward. Ratings are rebuilt every ${STEP_DAYS} days from games before that date and predict only the next ${STEP_DAYS} days (no game predicts itself).`)
  say(`Tuning period ${TRAIN_FROM}..${TRAIN_END} (all events, ${best.n} games). Grid top 5: ${grid.slice(0, 5).map((g) => `${fmt(g.p)}=${g.ll.toFixed(4)}`).join(', ')}; 50/50 = 0.6931.`)

  // shipped parameters: slope fitted on the tuning period only, then frozen for 2026
  const trainS = walkForward(pg, shipped, TRAIN_FROM, TRAIN_END), beta = fitBetaP(trainS)
  const trainR = predLoss(trainS, beta)
  say(`Shipped params ${fmt(shipped)}: tuning logloss ${trainR.ll.toFixed(4)} acc ${(trainR.acc * 100).toFixed(1)}% (slope ${beta.toFixed(2)} per rating point); best grid ${fmt(best.p)} = ${best.ll.toFixed(4)}`)
  if (trainR.ll > best.ll + 0.005) fails.push(`shipped params (${trainR.ll.toFixed(4)}) are not within 0.005 of the best tuned (${best.ll.toFixed(4)})`)

  const testS = walkForward(pg, shipped, TRAIN_END, TEST_END), testL = testS.filter((x) => x.lck)
  const res = predLoss(testS, beta), resL = predLoss(testL, beta)
  say(`\nTest 2026 (parameters and slope frozen from the tuning period): all events ${testS.length} games: accuracy ${(res.acc * 100).toFixed(1)}%, logloss ${res.ll.toFixed(4)}; LCK only ${testL.length} games: ${(resL.acc * 100).toFixed(1)}% / ${resL.ll.toFixed(4)}`)
  // is the improvement over a coin flip larger than chance? standard error of the mean log-loss difference
  const dl = testS.map((g) => { const q = Math.min(0.999, Math.max(0.001, sig(beta * g.d))); return -Math.log(g.aWin ? q : 1 - q) - Math.log(2) })
  const mdl = dl.reduce((a, b) => a + b, 0) / dl.length, se = Math.sqrt(dl.reduce((a, b) => a + (b - mdl) ** 2, 0) / dl.length / dl.length)
  say(`Gain over 50/50: ${(-mdl).toFixed(4)} nats per game (standard error ${se.toFixed(4)}, ${(-mdl / se).toFixed(1)} sigma)`)
  if (res.ll >= 0.6931 || -mdl < 2 * se) fails.push(`test logloss ${res.ll.toFixed(4)} does not clearly beat 50/50`)
  if (resL.acc < 0.55) fails.push(`LCK test accuracy ${(resL.acc * 100).toFixed(1)}% < 55%`)

  if (oldPlayers) {
    const old = new Map(oldPlayers.map((p) => [`${p.ign.toLowerCase()}|${p.role}`, (p.overall - 70) / 9]))
    const so: Strength = (g) => old.get(`${g.link.toLowerCase()}|${g.role}`) ?? 0
    const tg = games(pg, TRAIN_END, TEST_END, () => true)
    const bo = (() => { let best_ = { b: 0.05, ll: Infinity }; for (let b = 0.02; b <= 1.2; b += 0.02) { const { ll } = logloss(tg, so, b); if (ll < best_.ll) best_ = { b, ll } } return best_.b })()
    const ro = logloss(tg, so, bo)
    say(`Previous ratings on the same ${tg.length} games (static, slope fitted on the test set itself, and they saw these games): accuracy ${(ro.acc * 100).toFixed(1)}%, logloss ${ro.ll.toFixed(4)}`)
    if (res.ll > ro.ll + 0.01) fails.push(`new ratings (logloss ${res.ll.toFixed(4)}) are worse than the previous ones (${ro.ll.toFixed(4)}) even though those saw the test games`)
  }

  // reliability: ratings from odd games vs even games of the same players (LCK + international, all of 2025-2026)
  const recent = pg.filter((g) => g.date >= '2025-01-01')
  const odd = recent.filter((_, i) => Math.floor(i / 10) % 2 === 0), even = recent.filter((_, i) => Math.floor(i / 10) % 2 === 1)
  const fin = { ...shipped, halfLifeDays: 1e9 }
  const ro_ = rate(odd, '2027-01-01', fin), re_ = rate(even, '2027-01-01', fin)
  const keys = [...ro_.keys()].filter((k) => (ro_.get(k)!.games >= 25) && (re_.get(k)?.games ?? 0) >= 25)
  const rel = pearson(keys.map((k) => ro_.get(k)!.z), keys.map((k) => re_.get(k)!.z))
  say(`Split-half reliability of the overall rating (${keys.length} players with >=25 games per half): r = ${rel.toFixed(2)}`)
  if (rel < 0.7) fails.push(`split-half reliability ${rel.toFixed(2)} < 0.7`)

  // rank sanity: team average rating from before the 2026 season (ratings of the players who then played for the team) vs the win rate of all LCK games after that date
  const asOf = TRAIN_END, r = rate(pg, asOf, shipped)
  const lck26 = pg.filter((g) => g.page.startsWith('LCK/2026') && g.date >= asOf)
  const tw = new Map<string, { w: number; n: number; zs: number[] }>()
  for (const g of lck26) { const e = tw.get(g.team) ?? { w: 0, n: 0, zs: [] }; e.n++; e.w += g.win ? 1 : 0; e.zs.push(rate1(r, g)); tw.set(g.team, e) }
  const teams = [...tw.entries()].filter(([, e]) => e.n >= 100)
  const sp = spearman(teams.map(([, e]) => e.zs.reduce((a, b) => a + b, 0) / e.zs.length), teams.map(([, e]) => e.w / e.n))
  say(`Team average rating before the season vs its 2026 LCK win rate (${teams.length} teams, ratings as of ${asOf}, games after it only): Spearman ${sp.toFixed(2)}`)
  if (sp < 0.6) fails.push(`team rating vs win rate Spearman ${sp.toFixed(2)} < 0.6`)
  return { lines, fails, best }
}
const rate1 = (r: Map<string, Rating>, g: PG) => r.get(keyOf(g.link, g.role))?.z ?? 0

/** Checks on the written file (spread, distribution, placeholders). */
export function auditFile(players: { id: string; team: string; role: string; overall: number; attrs: Record<string, number>; placeholder: boolean; noRecord: boolean }[]) {
  const fails: string[] = [], lines: string[] = []
  const real = players.filter((p) => !p.placeholder && !p.noRecord)
  const spread = real.map((p) => { const v = Object.values(p.attrs); const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) })
  const avgSpread = spread.reduce((a, b) => a + b, 0) / spread.length
  const ov = real.map((p) => p.overall), m = ov.reduce((a, b) => a + b, 0) / ov.length, sd = Math.sqrt(ov.reduce((a, b) => a + (b - m) ** 2, 0) / ov.length)
  lines.push(`File: within-player attribute sd ${avgSpread.toFixed(1)}, OVR mean ${m.toFixed(1)} sd ${sd.toFixed(1)}, range ${Math.min(...ov)}-${Math.max(...ov)}`)
  if (avgSpread > 8) fails.push(`attribute spread ${avgSpread.toFixed(1)} > 8`)
  if (m < 64 || m > 78 || sd < 5 || sd > 12) fails.push(`OVR distribution off: mean ${m.toFixed(1)} sd ${sd.toFixed(1)}`)
  const ph = players.filter((p) => p.placeholder)
  const sig_ = new Set(ph.filter((p) => p.team).map((p) => `${p.role}|${p.overall}|${Object.values(p.attrs).join(',')}`))
  const byRole = new Map<string, string[]>()
  for (const p of ph) { const a = byRole.get(p.role) ?? []; a.push(`${p.team}:${p.overall}`); byRole.set(p.role, a) }
  for (const [role, a] of byRole) if (new Set(a.map((x) => x.split(':')[0])).size > 1 && new Set(a.map((x) => x.split(':')[1])).size === 1) fails.push(`placeholders of different teams share one rating (${role})`)
  void sig_
  return { lines, fails }
}

if (process.argv[1]?.endsWith('audit.ts')) {
  const oldIdx = process.argv.indexOf('--old')
  const old = oldIdx > 0 ? (JSON.parse(readFileSync(process.argv[oldIdx + 1], 'utf8')).players as { ign: string; role: string; overall: number }[]) : undefined
  const pg = await leagueGames()
  const a = audit(pg, old)
  const f = auditFile(JSON.parse(readFileSync('src/data/players.json', 'utf8')).players)
  for (const l of f.lines) console.log(l)
  const fails = [...a.fails, ...f.fails]
  writeFileSync('ratings-audit.md', [...a.lines, ...f.lines, '', fails.length ? `## FAILED\n${fails.map((x) => `- ${x}`).join('\n')}` : '## All gates passed'].join('\n') + '\n')
  console.log(fails.length ? `\nFAILED:\n${fails.map((x) => '  - ' + x).join('\n')}` : '\nall gates passed')
  process.exit(fails.length ? 1 : 0)
}
