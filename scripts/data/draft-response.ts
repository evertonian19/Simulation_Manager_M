// How teams answer each other in the draft, measured over the multi-year corpus (scripts/data/draft-corpus.ts, major leagues + internationals 2022-26).
// Output: src/data/draftResponse.json. Run: npm run sync-draft-response
//   banResponse   second-rotation ban Y given the enemy's already shown pick X (lift over the base rate)
//   protectBan    second-rotation ban Y given the team's own first-rotation pick X (banning what counters its own picks)
//   targetBan     chance that a champion is banned by champion-share bucket of the opposing player on it (signature champions), per role
//   blindCounter  per champion: results when picked blind (slot 0-3) versus as a late answer (slot 8-9)
//   flex          how often flex champions are picked early versus single-role champions
//   compOutcome   per comp type: win rate and game shape (length, kills per minute, towers, dragons, barons, heralds)
//   series        how a team's picks and bans carry over into the next game of a series, after a win and after a loss
import { writeFileSync } from 'node:fs'
import { loadCorpus, ROLES, type CGame } from './draft-corpus'
import { compScores, compNorm, type CompType } from '../../src/engine/compAnalysis'
import { CHAMP_BY_ID } from '../../src/data'
import type { Traits } from '../../src/types'

const r3 = (n: number) => Math.round(n * 1000) / 1000
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
const TYPES: CompType[] = ['teamfight', 'pick', 'split', 'poke', 'snowball', 'scaling']
const known = (c: string) => !!CHAMP_BY_ID[c]
/** How much a game counts for behaviour: every season matters, recent ones and the LCK a little more. */
const wt = (g: CGame) => Math.max(0.35, g.w)

const KEYS: (keyof Traits)[] = ['engage', 'peel', 'poke', 'pick', 'splitPush', 'scaling', 'early', 'burst', 'sustain', 'objective']
function typeOf(cs: string[]): CompType {
  const t = Object.fromEntries(KEYS.map((k) => [k, 0])) as unknown as Traits
  for (const id of cs) { const c = CHAMP_BY_ID[id]; if (c) for (const k of KEYS) t[k] += c.traits[k] / cs.length }
  const s = compScores(t)
  return TYPES.slice().sort((a, b) => (s[b] - compNorm[b].mean) / compNorm[b].sd - (s[a] - compNorm[a].mean) / compNorm[a].sd)[0]
}

/** Lift table: for every shown pick X (from `given`), how much more often than usual is champion Y banned in the second rotation. */
function liftTable(games: CGame[], given: (g: CGame, ti: number) => string[]) {
  const nX: Record<string, number> = {}, co: Record<string, Record<string, number>> = {}, base: Record<string, number> = {}
  let total = 0
  for (const g of games) for (const [ti, t] of g.teams.entries()) {
    const w = wt(g), xs = given(g, ti).filter(known), ys = t.bans.filter((b) => b.slot >= 6 && known(b.c)).map((b) => b.c)
    total += w
    for (const y of ys) base[y] = (base[y] ?? 0) + w
    for (const x of xs) { nX[x] = (nX[x] ?? 0) + w; for (const y of ys) (co[x] ??= {})[y] = ((co[x] ??= {})[y] ?? 0) + w }
  }
  const out: Record<string, [string, number][]> = {}
  for (const [x, ys] of Object.entries(co)) {
    const rows: [string, number][] = []
    for (const [y, c] of Object.entries(ys)) {
      const pb = base[y] / total
      if (c < 6 || y === x || pb < 0.004) continue
      const p = (c + 6 * pb) / (nX[x] + 6) // shrunk toward the base rate
      if (p / pb >= 1.5) rows.push([y, r3(p / pb)])
    }
    rows.sort((a, b) => b[1] - a[1])
    if (rows.length) out[x] = rows.slice(0, 6)
  }
  return out
}

async function main() {
  const corpus = await loadCorpus()
  console.log('corpus', corpus.length)

  // ---- 1-2: ban responses ----
  const banResponse = liftTable(corpus, (g, ti) => g.teams[1 - ti].picks.filter((p) => p.slot <= 5).map((p) => p.c))
  const protectBan = liftTable(corpus, (g, ti) => g.teams[ti].picks.filter((p) => p.slot <= 5).map((p) => p.c))

  // ---- 3: target bans on signature champions ----
  const pool = new Map<string, Map<string, number>>() // role|player -> champion -> games
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1)
  for (const g of corpus) for (const t of g.teams) for (const p of t.picks) {
    const who = t.players[p.role]
    if (who) { const k = `${p.role}|${who}`; let m = pool.get(k); if (!m) pool.set(k, (m = new Map())); bump(m, p.c) }
  }
  const EDGE = [0.05, 0.1, 0.2, 0.35]
  const bucket = (s: number) => EDGE.reduce((b, e, i) => (s >= e ? i : b), -1)
  const opp = { all: EDGE.map(() => ({ n: 0, hit: 0 })) } as Record<string, { n: number; hit: number }[]>
  for (const r of ROLES) opp[r] = EDGE.map(() => ({ n: 0, hit: 0 }))
  for (const g of corpus) for (const [ti, t] of g.teams.entries()) {
    const enemy = g.teams[1 - ti], banned = new Set(t.bans.map((b) => b.c))
    for (const r of ROLES) {
      const who = enemy.players[r]; if (!who) continue
      const m = pool.get(`${r}|${who}`); if (!m) continue
      const tot = [...m.values()].reduce((a, b) => a + b, 0)
      if (tot < 12) continue
      for (const [c, n] of m) {
        if (n < 3 || !known(c)) continue
        const b = bucket(n / tot); if (b < 0) continue
        for (const k of ['all', r]) { opp[k][b].n++; if (banned.has(c)) opp[k][b].hit++ }
      }
    }
  }
  const targetBan = { edges: EDGE, ...Object.fromEntries(Object.entries(opp).map(([k, v]) => [k, v.map((x) => r3(x.hit / Math.max(1, x.n)))])) }

  // ---- 4: blind versus counter picks ----
  const bc: Record<string, { b: [number, number]; l: [number, number] }> = {}
  for (const g of corpus) for (const t of g.teams) for (const p of t.picks) {
    if (!known(p.c)) continue
    const e = (bc[p.c] ??= { b: [0, 0], l: [0, 0] }), w = wt(g)
    if (p.slot <= 3) { e.b[0] += w; if (t.won) e.b[1] += w } else if (p.slot >= 8) { e.l[0] += w; if (t.won) e.l[1] += w }
  }
  const blindCounter = Object.fromEntries(Object.entries(bc).filter(([, v]) => v.b[0] + v.l[0] >= 20)
    .map(([c, v]) => [c, { blind: r3(v.b[0] / (v.b[0] + v.l[0])), wb: r3((v.b[1] + 5) / (v.b[0] + 10)), wl: r3((v.l[1] + 5) / (v.l[0] + 10)) }]))

  // ---- 5: flex champions are picked early more often ----
  const roleN: Record<string, Record<string, number>> = {}
  for (const g of corpus) for (const t of g.teams) for (const p of t.picks) ((roleN[p.c] ??= {})[p.role] = (roleN[p.c][p.role] ?? 0) + 1)
  const isFlex = (c: string) => { const v = Object.values(roleN[c] ?? {}), n = v.reduce((a, b) => a + b, 0); return n >= 30 && v.filter((x) => x / n >= 0.2).length >= 2 }
  const early = { flex: [0, 0], single: [0, 0] }
  for (const g of corpus) for (const t of g.teams) for (const p of t.picks) {
    const k = isFlex(p.c) ? early.flex : early.single
    k[0]++; if (p.slot <= 3) k[1]++
  }
  const flex = { flexEarly: r3(early.flex[1] / early.flex[0]), singleEarly: r3(early.single[1] / early.single[0]), flexChamps: Object.keys(roleN).filter(isFlex).length }

  // ---- 6: what each comp type does to the game ----
  const co: Record<string, { n: number; win: number; min: number[]; kpm: number[]; towers: number[]; dragons: number[]; barons: number[]; heralds: number[]; gd: number[] }> = {}
  for (const g of corpus) {
    if (g.min < 12) continue
    for (const [ti, t] of g.teams.entries()) {
      const e = (co[typeOf(t.picks.map((p) => p.c))] ??= { n: 0, win: 0, min: [], kpm: [], towers: [], dragons: [], barons: [], heralds: [], gd: [] })
      e.n++; if (t.won) e.win++
      e.min.push(g.min); e.kpm.push(g.k[ti] / g.min); e.towers.push(g.towers[ti]); e.dragons.push(g.dragons[ti]); e.barons.push(g.barons[ti]); e.heralds.push(g.heralds[ti]); e.gd.push(g.gold[ti] - g.gold[1 - ti])
    }
  }
  const compOutcome = Object.fromEntries(Object.entries(co).map(([k, e]) => [k, {
    n: e.n, win: r3(e.win / e.n), min: r3(mean(e.min)), kpm: r3(mean(e.kpm)), towers: r3(mean(e.towers)), dragons: r3(mean(e.dragons)), barons: r3(mean(e.barons)), heralds: r3(mean(e.heralds)), gd: Math.round(mean(e.gd)),
  }]))

  // ---- 7: series carry-over ----
  const byDay = new Map<string, CGame[]>()
  for (const g of corpus) {
    const key = [g.teams[0].name, g.teams[1].name].sort().join('|') + '|' + g.date.slice(0, 10)
    byDay.set(key, [...(byDay.get(key) ?? []), g])
  }
  const sr = { win: { n: 0, ban: 0, pick: 0 }, loss: { n: 0, ban: 0, pick: 0 } }
  for (const games of byDay.values()) {
    games.sort((a, b) => a.date.localeCompare(b.date))
    for (let i = 1; i < games.length; i++) {
      const prev = games[i - 1], cur = games[i]
      for (const t of cur.teams) {
        const p = prev.teams.find((x) => x.name === t.name); if (!p) continue
        const s = p.won ? sr.win : sr.loss
        const pb = new Set(p.bans.map((b) => b.c)), pp = new Set(p.picks.map((x) => x.c))
        s.n++; s.ban += t.bans.filter((b) => pb.has(b.c)).length / Math.max(1, t.bans.length); s.pick += t.picks.filter((x) => pp.has(x.c)).length / 5
      }
    }
  }
  const series = Object.fromEntries(Object.entries(sr).map(([k, v]) => [k, { n: v.n, banRepeat: r3(v.ban / Math.max(1, v.n)), pickRepeat: r3(v.pick / Math.max(1, v.n)) }]))

  // ---- check targets for the AI (scripts/draft-report.ts compares the AI's drafts with these) ----
  const hit = { resp: [0, 0], protect: [0, 0], target: [0, 0] }
  for (const g of corpus) for (const [ti, t] of g.teams.entries()) {
    const enemy = g.teams[1 - ti], shown = enemy.picks.filter((p) => p.slot <= 5).map((p) => p.c), own = t.picks.filter((p) => p.slot <= 5).map((p) => p.c)
    for (const b of t.bans) {
      if (b.slot >= 6) {
        hit.resp[0]++; if (shown.some((x) => banResponse[x]?.some(([y]) => y === b.c))) hit.resp[1]++
        hit.protect[0]++; if (own.some((x) => protectBan[x]?.some(([y]) => y === b.c))) hit.protect[1]++
      }
      hit.target[0]++
      const sig = ROLES.some((r) => { const who = enemy.players[r], m = who ? pool.get(`${r}|${who}`) : undefined; if (!m) return false; const tot = [...m.values()].reduce((x, y) => x + y, 0); return tot >= 12 && (m.get(b.c) ?? 0) >= 3 && (m.get(b.c) ?? 0) / tot >= 0.1 })
      if (sig) hit.target[1]++
    }
  }
  const check = { respBan: r3(hit.resp[1] / hit.resp[0]), protectBan: r3(hit.protect[1] / hit.protect[0]), targetBan: r3(hit.target[1] / hit.target[0]) }
  console.log('check targets', JSON.stringify(check))

  const out = { source: `Leaguepedia PicksAndBansS7 + ScoreboardGames + ScoreboardPlayers, major leagues and internationals 2022-26`, games: corpus.length, banResponse, protectBan, targetBan, blindCounter, flex, compOutcome, series, check }
  writeFileSync('src/data/draftResponse.json', JSON.stringify(out))
  console.log('banResponse', Object.keys(banResponse).length, 'protectBan', Object.keys(protectBan).length, 'targetBan', JSON.stringify(targetBan.all), 'blindCounter', Object.keys(blindCounter).length)
  console.log('flex', JSON.stringify(flex)); console.log('series', JSON.stringify(series)); console.log('compOutcome', JSON.stringify(compOutcome))
}
main()
