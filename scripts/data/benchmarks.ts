// Real pro-game benchmarks (Leaguepedia ScoreboardGames, LCK 2025-26 + international events) the match simulator is calibrated against.
// Output: src/data/proBenchmarks.json. Run: npm run sync-benchmarks
import { writeFileSync } from 'node:fs'
import { cargo } from './util'

const PAGES = ['LCK/2025%', 'LCK/2026%']
const INTL = ['%World Championship%', '%Mid-Season Invitational%', '%First Stand%', '%Asia Masters%']
const like = (ps: string[]) => `(${ps.map((p) => `SG.OverviewPage LIKE "${p}"`).join(' OR ')}) AND (SG.DateTime_UTC >= "2025-01-01")`
const F = ['Gamelength_Number=min', 'Team1Kills=k1', 'Team2Kills=k2', 'Team1Towers=t1', 'Team2Towers=t2', 'Team1Dragons=d1', 'Team2Dragons=d2', 'Team1Barons=b1', 'Team2Barons=b2',
  'Team1Inhibitors=i1', 'Team2Inhibitors=i2', 'Team1RiftHeralds=h1', 'Team2RiftHeralds=h2', 'Team1Gold=g1', 'Team2Gold=g2', 'Winner=win'].map((f) => `SG.${f}`).join(',')

const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo) }
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
const r2 = (n: number) => Math.round(n * 100) / 100

function summarize(rows: Record<string, string>[]) {
  const g = rows.map((r) => ({ min: +r.min, k: +r.k1 + +r.k2, t: +r.t1 + +r.t2, d: +r.d1 + +r.d2, b: +r.b1 + +r.b2, i: +r.i1 + +r.i2, h: +r.h1 + +r.h2,
    gap: Math.abs(+r.g1 - +r.g2), fewer: (r.win === '1' && +r.k1 < +r.k2) || (r.win === '2' && +r.k2 < +r.k1) })).filter((x) => x.min > 10 && x.k > 0 && !Number.isNaN(x.t))
  const m = g.map((x) => x.min)
  return {
    games: g.length, minutes: { mean: r2(mean(m)), p10: r2(q(m, 0.1)), p25: r2(q(m, 0.25)), p50: r2(q(m, 0.5)), p75: r2(q(m, 0.75)), p90: r2(q(m, 0.9)) },
    under25: r2(m.filter((x) => x < 25).length / g.length), over40: r2(m.filter((x) => x > 40).length / g.length),
    kills: r2(mean(g.map((x) => x.k))), killsPerMin: r2(mean(g.map((x) => x.k / x.min))), towers: r2(mean(g.map((x) => x.t))), dragons: r2(mean(g.map((x) => x.d))),
    barons: r2(mean(g.map((x) => x.b))), inhibitors: r2(mean(g.map((x) => x.i))), heralds: r2(mean(g.map((x) => x.h))), goldGap: Math.round(mean(g.map((x) => x.gap))),
    winnerFewerKills: r2(g.filter((x) => x.fewer).length / g.length),
  }
}

async function main() {
  const lck = await cargo('ScoreboardGames=SG', F, like(PAGES))
  const intl = await cargo('ScoreboardGames=SG', F, like(INTL))
  const out = { source: 'Leaguepedia ScoreboardGames', lck: summarize(lck), intl: summarize(intl) }
  writeFileSync('src/data/proBenchmarks.json', JSON.stringify(out, null, 1))
  console.log(JSON.stringify(out, null, 1))
}
main().catch((e) => { console.error(e); process.exit(1) })
