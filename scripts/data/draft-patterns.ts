// What real LCK drafts and games look like (Leaguepedia PicksAndBansS7 joined to ScoreboardGames by GameId, LCK 2025-26).
// Output: src/data/draftPatterns.json — everything the draft AI and the tempo calibration use as "what pros do", measured, never assumed:
//   slotRole      role taken at each of the 10 pick slots (B1 R1 R2 B2 B3 R3 R4 B4 B5 R5; B = first-pick team), overall / per comp type / per team
//   pairs         role pairs taken together (R1+R2, B2+B3)
//   banRole       role of the banned champion per ban slot, second-rotation targeting of roles the enemy has not picked
//   compNorm      mean/sd of every comp style score over real comps (used by analyzeComp)
//   length        game length distribution and how it depends on the winner's gold lead
// Run: npm run sync-draft-patterns
import { writeFileSync } from 'node:fs'
import { cargo } from './util'
import { champNameToId } from './sources'
import { teamId } from './team-draft'
import championsJson from '../../src/data/champions.json'
import { CHAMP_BY_ID } from '../../src/data'
import { compScores, type CompType } from '../../src/engine/compAnalysis'
import type { Traits } from '../../src/types'

const ROLE: Record<string, string> = { Top: 'TOP', Jungle: 'JGL', Mid: 'MID', Bot: 'ADC', Support: 'SUP' }
const ROLES = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
const TYPES: CompType[] = ['teamfight', 'pick', 'split', 'poke', 'snowball', 'scaling']
// draft slot of a team's k-th pick (k = 0..4): Team1 = first-pick team
const PICK_SLOT = { 1: [0, 3, 4, 7, 8], 2: [1, 2, 5, 6, 9] } as const
// ban slot order: B1 R1 B2 R2 B3 R3 (first rotation), then R4 B4 R5 B5
const BAN_SLOT = { 1: [0, 2, 4, 7, 9], 2: [1, 3, 5, 6, 8] } as const
const WHERE = '(OverviewPage LIKE "LCK/2025%" OR OverviewPage LIKE "LCK/2026%")'

const r3 = (n: number) => Math.round(n * 1000) / 1000
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) }
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo) }
type Counts = number[][] // [slot][role]
const zeros = (): Counts => Array.from({ length: 10 }, () => ROLES.map(() => 0))
const norm = (c: Counts) => c.map((row) => { const t = row.reduce((a, b) => a + b, 0) || 1; return row.map((v) => r3(v / t)) })

async function main() {
  const ids = await champNameToId(championsJson.version)
  const f = ['GameId=gid', 'Team1=t1', 'Team2=t2', 'Winner=win', 'SwitchedSides=sw', 'OverviewPage=op',
    ...['Team1', 'Team2'].flatMap((t) => [1, 2, 3, 4, 5].flatMap((k) => [`${t}Pick${k}=${t}P${k}`, `${t}Role${k}=${t}R${k}`, `${t}Ban${k}=${t}B${k}`]))]
  const drafts = await cargo('PicksAndBansS7', f.join(','), WHERE)
  const sgFields = ['GameId=gid', 'Gamelength_Number=min', 'Team1Kills=k1', 'Team2Kills=k2', 'Team1Towers=t1', 'Team2Towers=t2', 'Team1Dragons=d1', 'Team2Dragons=d2',
    'Team1Barons=b1', 'Team2Barons=b2', 'Team1Gold=g1', 'Team2Gold=g2', 'Winner=win']
  const games = await cargo('ScoreboardGames=SG', sgFields.map((x) => `SG.${x}`).join(','), WHERE.replaceAll('OverviewPage', 'SG.OverviewPage'))
  const sg = new Map(games.map((g) => [g.gid, g]))

  // ---- clean drafts ----
  interface Team { id: string | null; won: boolean; picks: { c: string; role: string; slot: number }[]; bans: { c: string; slot: number }[] }
  const clean: { teams: [Team, Team]; gid: string; sw: boolean; year: string; firstWon: boolean }[] = []
  for (const r of drafts) {
    const win = r.win === '1' ? 1 : r.win === '2' ? 2 : 0
    if (!win) continue
    const teams = [1, 2].map((t) => ({
      id: teamId(r[`t${t}`] ?? ''), won: win === t,
      picks: [1, 2, 3, 4, 5].map((k) => ({ c: ids[r[`Team${t}P${k}`]] ?? '', role: ROLE[r[`Team${t}R${k}`]] ?? '', slot: PICK_SLOT[t as 1 | 2][k - 1] })),
      bans: [1, 2, 3, 4, 5].map((k) => ({ c: ids[r[`Team${t}B${k}`]] ?? '', slot: BAN_SLOT[t as 1 | 2][k - 1] })).filter((b) => b.c),
    })) as [Team, Team]
    if (teams.some((t) => t.picks.some((p) => !p.c || !p.role)) || teams.some((t) => new Set(t.picks.map((p) => p.role)).size !== 5)) continue
    clean.push({ teams, gid: r.gid, sw: r.sw === '1', year: /LCK\/2026/.test(r.op ?? '') ? '2026' : '2025', firstWon: win === 1 })
  }
  console.log('clean drafts', clean.length, 'of', drafts.length, '| ScoreboardGames', games.length)

  // champion -> main pro role (for ban targeting)
  const roleCount: Record<string, Record<string, number>> = {}
  for (const d of clean) for (const t of d.teams) for (const p of t.picks) { (roleCount[p.c] ??= {})[p.role] = (roleCount[p.c][p.role] ?? 0) + 1 }
  const mainRole = (c: string) => Object.entries(roleCount[c] ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''

  // ---- recalibrated comp-type norms ----
  const traitsOf = (cs: string[]): Traits => {
    const keys: (keyof Traits)[] = ['engage', 'peel', 'poke', 'pick', 'splitPush', 'scaling', 'early', 'burst', 'sustain', 'objective']
    const t = Object.fromEntries(keys.map((k) => [k, 0])) as unknown as Traits
    for (const id of cs) { const c = CHAMP_BY_ID[id]; if (c) for (const k of keys) t[k] += c.traits[k] / cs.length }
    return t
  }
  const all = clean.flatMap((d) => d.teams.map((t) => compScores(traitsOf(t.picks.map((p) => p.c)))))
  const compNorm = Object.fromEntries(TYPES.map((k) => [k, { mean: r3(mean(all.map((s) => s[k]))), sd: r3(sd(all.map((s) => s[k]))) }])) as Record<CompType, { mean: number; sd: number }>
  const typeOf = (cs: string[]): CompType => {
    const s = compScores(traitsOf(cs))
    return TYPES.slice().sort((a, b) => (s[b] - compNorm[b].mean) / compNorm[b].sd - (s[a] - compNorm[a].mean) / compNorm[a].sd)[0]
  }

  // ---- role by pick slot ----
  const overall = zeros(), byType: Record<string, Counts> = {}, byTeam: Record<string, Counts> = {}
  const typeShare: Record<string, number> = {}, teamType: Record<string, Record<string, number>> = {}
  // comp type vs comp type: [games, wins of the row type] (both directions), from the real results
  const typeWin: Record<string, Record<string, [number, number]>> = {}
  const pairs: Record<'r1r2' | 'b2b3', Record<string, number>> = { r1r2: {}, b2b3: {} }
  // role of the next pick given the set of roles the team has already taken (first-pick team / second-pick team): the conditional the draft AI samples from
  const seqNext: Record<'first' | 'second', Record<string, number[]>> = { first: {}, second: {} }
  for (const d of clean) {
    for (const [ti, t] of d.teams.entries()) {
      const type = typeOf(t.picks.map((p) => p.c))
      const foeType = typeOf(d.teams[1 - ti].picks.map((p) => p.c))
      const cell = ((typeWin[type] ??= {})[foeType] ??= [0, 0]); cell[0]++; if (t.won) cell[1]++
      typeShare[type] = (typeShare[type] ?? 0) + 1
      if (t.id) (teamType[t.id] ??= {})[type] = (teamType[t.id][type] ?? 0) + 1
      const ct = (byType[type] ??= zeros()), cm = t.id ? (byTeam[t.id] ??= zeros()) : null
      for (const p of t.picks) {
        const ri = ROLES.indexOf(p.role)
        overall[p.slot][ri]++; ct[p.slot][ri]++; if (cm) cm[p.slot][ri]++
      }
      const ordered = [...t.picks].sort((a, b) => a.slot - b.slot).map((p) => p.role)
      for (let k = 0; k < 5; k++) {
        const key = ordered.slice(0, k).sort().join('+')
        const row = ((seqNext[ti === 0 ? 'first' : 'second'][key]) ??= ROLES.map(() => 0))
        row[ROLES.indexOf(ordered[k])]++
      }
      const bySlot = (s: number) => t.picks.find((p) => p.slot === s)!.role
      const key = (a: string, b: string) => [a, b].sort().join('+')
      if (ti === 1) pairs.r1r2[key(bySlot(1), bySlot(2))] = (pairs.r1r2[key(bySlot(1), bySlot(2))] ?? 0) + 1
      else pairs.b2b3[key(bySlot(3), bySlot(4))] = (pairs.b2b3[key(bySlot(3), bySlot(4))] ?? 0) + 1
    }
  }
  const nTeamGames = clean.length * 2
  const share = (m: Record<string, number>, n: number) => Object.fromEntries(Object.entries(m).filter(([, v]) => v >= 5).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, r3(v / n)]))

  // ---- bans ----
  const banRole = zeros(), open = { n: 0, hit: 0, denial: 0 }
  // per role: share of the second-rotation bans spent on it when the enemy has not picked it, split by whether the banning team already has that role
  const whenOpen = { free: ROLES.map(() => ({ opp: 0, ban: 0 })), filled: ROLES.map(() => ({ opp: 0, ban: 0 })) }
  for (const d of clean) {
    for (const [ti, t] of d.teams.entries()) {
      const enemy = d.teams[1 - ti], mine = t
      const seen = (x: Team) => new Set(x.picks.filter((p) => p.slot <= 5).map((p) => p.role)) // the first three picks of each team are known before the second ban rotation
      const enemyPicked = seen(enemy), minePicked = seen(mine)
      for (const b of t.bans) {
        const role = mainRole(b.c), ri = ROLES.indexOf(role)
        if (ri < 0) continue
        banRole[b.slot][ri]++
        if (b.slot >= 6) {
          open.n++
          if (!enemyPicked.has(role)) { open.hit++; if (minePicked.has(role)) open.denial++ }
        }
      }
      // for every role the enemy had left open: how often was a ban spent on it (second rotation, per banned champion)
      const second = t.bans.filter((b) => b.slot >= 6)
      ROLES.forEach((role, ri) => {
        if (enemyPicked.has(role)) return
        const w = whenOpen[minePicked.has(role) ? 'filled' : 'free'][ri]
        w.opp += second.length
        w.ban += second.filter((b) => mainRole(b.c) === role).length
      })
    }
  }

  // ---- champions: how early the pros take them ----
  const champEarly: Record<string, { n: number; early: number }> = {}
  for (const d of clean) for (const t of d.teams) for (const p of t.picks) {
    const v = (champEarly[p.c] ??= { n: 0, early: 0 }); v.n++; if (p.slot <= 2) v.early++
  }


  // ---- series: fearless drift, side / first-pick selection, slot priorities, last pick, duos (all from the same rows) ----
  const seriesOf = (gid: string) => gid.replace(/_\d+$/, ''), gameNo = (gid: string) => +(gid.match(/_(\d+)$/)?.[1] ?? 1)
  const pickCount: Record<string, number> = {}
  for (const d of clean) for (const t of d.teams) for (const p of t.picks) pickCount[p.c] = (pickCount[p.c] ?? 0) + 1
  const rankOf = Object.fromEntries(Object.entries(pickCount).sort((a, b) => b[1] - a[1]).map(([c], i) => [c, i + 1]))
  const top20 = new Set(Object.keys(rankOf).filter((c) => rankOf[c] <= 20))
  const fearlessByGame = [1, 2, 3, 4, 5].map((n) => {
    const ds = clean.filter((d) => gameNo(d.gid) === n)
    const picks = ds.flatMap((d) => d.teams.flatMap((t) => t.picks))
    const b1 = ROLES.map((r) => ds.filter((d) => d.teams[0].picks.find((p) => p.slot === 0)!.role === r).length / (ds.length || 1))
    const bans1 = ROLES.map((r) => ds.filter((d) => { const b = d.teams[0].bans.find((x) => x.slot === 0); return b && mainRole(b.c) === r }).length / (ds.length || 1))
    return { game: n, n: ds.length, top20Share: r3(picks.filter((p) => top20.has(p.c)).length / (picks.length || 1)), meanRank: r3(mean(picks.map((p) => rankOf[p.c] ?? 80))), b1Role: b1.map(r3), firstBanRole: bans1.map(r3) }
  })
  // how much a team repeats its own bans inside a series: share of a team's bans in game n (n >= 2) that it also banned in an earlier game of the same series,
  // and the same for the whole ban list of the previous game (average overlap of the two lists)
  const banRepeat = (() => {
    const bySeries = new Map<string, typeof clean>()
    for (const d of clean) { const a = bySeries.get(seriesOf(d.gid)) ?? []; a.push(d); bySeries.set(seriesOf(d.gid), a) }
    let bans = 0, again = 0, lists = 0, overlap = 0, nGames = 0, ge3 = 0
    for (const g of bySeries.values()) {
      g.sort((x, y) => gameNo(x.gid) - gameNo(y.gid))
      for (let i = 1; i < g.length; i++) for (const side of [0, 1] as const) {
        const team = g[i].teams[side], earlier = new Set<string>(), prev = new Set<string>()
        const same = g.slice(0, i).map((e) => e.teams.find((t) => t.id === team.id)).filter(Boolean) as Team[]
        same.forEach((t) => t.bans.forEach((b) => earlier.add(b.c)))
        ;(same[same.length - 1]?.bans ?? []).forEach((b) => prev.add(b.c))
        if (!same.length || !team.bans.length) continue
        nGames++
        for (const b of team.bans) { bans++; if (earlier.has(b.c)) again++ }
        const mine = new Set(team.bans.map((b) => b.c)); if ([...mine].filter((c) => prev.has(c)).length >= 3) ge3++; lists += 1; overlap += [...mine].filter((c) => prev.has(c)).length / Math.max(1, new Set([...mine, ...prev]).size)
      }
    }
    return { n: nGames, share: r3(again / (bans || 1)), listOverlap: r3(overlap / (lists || 1)), ge3: r3(ge3 / (lists || 1)) }
  })()
  // map side and pick order: team1 = first-pick team; sw = the first-pick team played RED. blue side wins = sg Winner 1
  const sideRows = clean.map((d) => ({ d, g: sg.get(d.gid) })).filter((x) => x.g)
  const blueWon = (x: { d: (typeof clean)[number]; g?: Record<string, string> }) => x.g!.win === '1'
  const bySide = (yr: string, n?: number) => {
    const x = sideRows.filter((r) => r.d.year === yr && (n == null || gameNo(r.d.gid) === n))
    return { n: x.length, firstPickRed: r3(x.filter((r) => r.d.sw).length / (x.length || 1)), firstPickWin: r3(x.filter((r) => r.d.firstWon).length / (x.length || 1)), blueWin: r3(x.filter(blueWon).length / (x.length || 1)) }
  }
  const sideSelection: Record<string, unknown> = {}
  for (const yr of ['2025', '2026']) {
    // what the loser of the previous game takes next (first pick or not, blue or red), and how often he then wins
    const by = new Map<string, typeof sideRows>()
    for (const r of sideRows) if (r.d.year === yr) { const a = by.get(seriesOf(r.d.gid)) ?? []; a.push(r); by.set(seriesOf(r.d.gid), a) }
    const a = { n: 0, loserFirstPick: 0, loserBlue: 0, loserFirstPickRed: 0, loserFirstPickBlue: 0, loserSecondPickBlue: 0, loserSecondPickRed: 0, loserWins: 0 }
    for (const gs of by.values()) {
      gs.sort((x, y) => gameNo(x.d.gid) - gameNo(y.d.gid))
      for (let i = 1; i < gs.length; i++) {
        const prev = gs[i - 1], cur = gs[i]
        const prevLoser = prev.d.teams.find((t) => !t.won)?.id
        if (!prevLoser) continue
        const ti = cur.d.teams.findIndex((t) => t.id === prevLoser)
        if (ti < 0) continue
        const first = ti === 0, blue = first ? !cur.d.sw : cur.d.sw
        a.n++; if (first) a.loserFirstPick++; if (blue) a.loserBlue++
        if (first && !blue) a.loserFirstPickRed++; if (first && blue) a.loserFirstPickBlue++
        if (!first && blue) a.loserSecondPickBlue++; if (!first && !blue) a.loserSecondPickRed++
        if (cur.d.teams[ti].won) a.loserWins++
      }
    }
    const f = (v: number) => r3(v / (a.n || 1))
    sideSelection[yr] = {
      all: bySide(yr), byGame: [1, 2, 3, 4, 5].map((n) => ({ game: n, ...bySide(yr, n) })),
      afterLoss: { n: a.n, firstPick: f(a.loserFirstPick), blue: f(a.loserBlue), firstPickRed: f(a.loserFirstPickRed), firstPickBlue: f(a.loserFirstPickBlue), secondPickBlue: f(a.loserSecondPickBlue), secondPickRed: f(a.loserSecondPickRed), winsNext: f(a.loserWins) },
    }
  }
  // champion share per pick slot and ban slot, with the win rate of the slot's champion (top 14)
  const slotChamp = (kind: 'pick' | 'ban') => Array.from({ length: 10 }, (_, slot) => {
    const m: Record<string, { n: number; w: number }> = {}
    let total = 0
    for (const d of clean) for (const t of d.teams) {
      const xs = kind === 'pick' ? t.picks.filter((p) => p.slot === slot) : t.bans.filter((b) => b.slot === slot)
      for (const x of xs) { const e = (m[x.c] ??= { n: 0, w: 0 }); e.n++; if (t.won) e.w++; total++ }
    }
    return Object.entries(m).sort((a, b) => b[1].n - a[1].n).slice(0, 14).map(([c, e]) => ({ c, share: r3(e.n / (total || 1)), n: e.n, win: r3(e.w / e.n) }))
  })
  // last pick (R5) role and win rate; value of picking a role later than the opponent (the counter-pick)
  const r5 = ROLES.map((role) => { const x = clean.filter((d) => d.teams[1].picks.find((p) => p.slot === 9)!.role === role); return { role, share: r3(x.length / clean.length), n: x.length, win: r3(x.filter((d) => d.teams[1].won).length / (x.length || 1)) } })
  const counterValue = ROLES.map((role) => {
    let n = 0, laterWins = 0
    for (const d of clean) {
      const a = d.teams[0].picks.find((p) => p.role === role)!, b = d.teams[1].picks.find((p) => p.role === role)!
      if (a.slot === b.slot) continue
      n++; const later = a.slot > b.slot ? d.teams[0] : d.teams[1]; if (later.won) laterWins++
    }
    return { role, n, laterWin: r3(laterWins / (n || 1)) }
  })
  // duo champion pairs taken together (R1+R2, B2+B3), n >= 8
  const duo = (sa: number, sb: number, ti: number) => {
    const m: Record<string, { n: number; w: number }> = {}
    for (const d of clean) { const t = d.teams[ti], a = t.picks.find((p) => p.slot === sa)!.c, b = t.picks.find((p) => p.slot === sb)!.c; const k = [a, b].sort().join('+'); const e = (m[k] ??= { n: 0, w: 0 }); e.n++; if (t.won) e.w++ }
    return Object.entries(m).filter(([, e]) => e.n >= 8).sort((a, b) => b[1].n - a[1].n).slice(0, 40).map(([k, e]) => ({ pair: k, n: e.n, share: r3(e.n / clean.length), win: r3(e.w / e.n) }))
  }
  const duoPairs = { r1r2: duo(1, 2, 1), b2b3: duo(3, 4, 0) }
  // how often the team that answers B1 takes the same role with R1/R2
  const answerSame = r3(clean.filter((d) => { const b1 = d.teams[0].picks.find((p) => p.slot === 0)!.role; return d.teams[1].picks.some((p) => p.slot <= 2 && p.role === b1) }).length / clean.length)

  // ---- game length ----
  const joined = clean.map((d) => ({ d, g: sg.get(d.gid) })).filter((x) => x.g && +x.g.min > 10)
  console.log('drafts joined to a game', joined.length)
  const rows = joined.map(({ g }) => {
    const gg = g!, w = gg.win === '1' ? 1 : 2
    const kw = w === 1 ? +gg.k1 : +gg.k2, kl = w === 1 ? +gg.k2 : +gg.k1
    return { min: +gg.min, lead: ((w === 1 ? +gg.g1 : +gg.g2) - (w === 1 ? +gg.g2 : +gg.g1)) / 1000, kills: +gg.k1 + +gg.k2, towers: +gg.t1 + +gg.t2, drakes: +gg.d1 + +gg.d2, barons: +gg.b1 + +gg.b2, kw, kl }
  })
  const mins = rows.map((r) => r.min)
  const leadB: [number, number][] = [[-99, 0], [0, 5], [5, 10], [10, 15], [15, 99]]
  const lenB: [number, number][] = [[0, 25], [25, 30], [30, 35], [35, 40], [40, 99]]
  const length = {
    games: rows.length, mean: r3(mean(mins)), sd: r3(sd(mins)), p10: r3(q(mins, 0.1)), p25: r3(q(mins, 0.25)), p50: r3(q(mins, 0.5)), p75: r3(q(mins, 0.75)), p90: r3(q(mins, 0.9)),
    over40: r3(mins.filter((m) => m > 40).length / mins.length), over45: r3(mins.filter((m) => m > 45).length / mins.length),
    winnerLead: r3(mean(rows.map((r) => r.lead))),
    lengthVsLead: r3(corr(rows.map((r) => r.lead / r.min), mins)),
    byLead: leadB.map(([a, b]) => { const x = rows.filter((r) => r.lead >= a && r.lead < b); return { from: a, to: b, n: x.length, share: r3(x.length / rows.length), minutes: r3(mean(x.map((r) => r.min))) } }),
    byLength: lenB.map(([a, b]) => { const x = rows.filter((r) => r.min >= a && r.min < b); return { from: a, to: b, n: x.length, kills: r3(mean(x.map((r) => r.kills))), killsPerMin: r3(mean(x.map((r) => r.kills / r.min))), towers: r3(mean(x.map((r) => r.towers))), drakes: r3(mean(x.map((r) => r.drakes))), barons: r3(mean(x.map((r) => r.barons))), lead: r3(mean(x.map((r) => r.lead))), winnerKillShare: r3(mean(x.map((r) => r.kw / Math.max(1, r.kw + r.kl)))) } }),
    winnerFewerKills: r3(rows.filter((r) => r.kw < r.kl).length / rows.length),
  }

  const out = {
    source: 'Leaguepedia PicksAndBansS7 + ScoreboardGames, LCK 2025-26', games: clean.length, roles: ROLES,
    slotRole: { overall: norm(overall), byType: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, { n: v.reduce((a, r) => a + r[0] + r[1] + r[2] + r[3] + r[4], 0) / 5, counts: v }])), byTeam: Object.fromEntries(Object.entries(byTeam).map(([k, v]) => [k, v])) },
    seqNext, typeWin,
    typeShare: Object.fromEntries(Object.entries(typeShare).map(([k, v]) => [k, r3(v / nTeamGames)])),
    teamType: Object.fromEntries(Object.entries(teamType).map(([k, v]) => [k, share(v, Object.values(v).reduce((a, b) => a + b, 0))])),
    pairs: { r1r2: share(pairs.r1r2, clean.length), b2b3: share(pairs.b2b3, clean.length) },
    banRole: { bySlot: norm(banRole), secondRotationEnemyOpen: r3(open.hit / open.n), secondRotationDenial: r3(open.denial / open.n), rateWhenOpen: { free: whenOpen.free.map((w) => r3(w.ban / Math.max(1, w.opp))), filled: whenOpen.filled.map((w) => r3(w.ban / Math.max(1, w.opp))) } },
    champEarly: Object.fromEntries(Object.entries(champEarly).filter(([, v]) => v.n >= 5).map(([k, v]) => [k, r3(v.early / v.n)])),
    compNorm, length,
    pickCount, fearlessByGame, banRepeat, sideSelection, slotChamp: { pick: slotChamp('pick'), ban: slotChamp('ban') }, r5, counterValue, duoPairs, answerSameRole: answerSame,
  }
  writeFileSync('src/data/draftPatterns.json', JSON.stringify(out))

  const pct = (n: number) => `${Math.round(n * 100)}`.padStart(3)
  console.log('role by slot (TOP JGL MID ADC SUP):')
  norm(overall).forEach((row, i) => console.log(['B1', 'R1', 'R2', 'B2', 'B3', 'R3', 'R4', 'B4', 'B5', 'R5'][i], row.map(pct).join(' ')))
  console.log('comp type share', JSON.stringify(out.typeShare))
  console.log('second rotation bans on enemy-open roles', out.banRole.secondRotationEnemyOpen, 'denial', out.banRole.secondRotationDenial, 'rate when open', JSON.stringify(out.banRole.rateWhenOpen))
  console.log('length', JSON.stringify({ ...length, byLead: undefined, byLength: undefined }))
  console.log('by lead', JSON.stringify(length.byLead))
  console.log('ban repeat within a series', JSON.stringify(banRepeat))
  console.log('fearless by game', JSON.stringify(fearlessByGame))
  console.log('side selection', JSON.stringify(sideSelection))
  console.log('r5', JSON.stringify(r5), 'counter', JSON.stringify(counterValue), 'answer same role as B1', answerSame)
  console.log('duo r1r2 top', JSON.stringify(duoPairs.r1r2.slice(0, 4)))
}
function corr(a: number[], b: number[]) {
  const ma = mean(a), mb = mean(b)
  return a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0) / Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0))
}
main().catch((e) => { console.error(e); process.exit(1) })
