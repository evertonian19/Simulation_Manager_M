// Prints the simulator's pacing next to real LCK numbers. Run: npm run calibrate-sim [-- 300]
import bench from '../src/data/proBenchmarks.json'
import { measure } from './sim-stats'

const n = +(process.argv[2] ?? 300) || 300
const s = measure(n), r = bench.lck
import patterns0 from '../src/data/draftPatterns.json'
const SS = (patterns0 as unknown as { sideSelection: Record<string, { all: { n: number; blueWin: number } }> }).sideSelection
const realBlue = (Object.values(SS).reduce((a, y) => a + y.all.n * y.all.blueWin, 0) / Object.values(SS).reduce((a, y) => a + y.all.n, 0))
const row = (name: string, sim: number, real: number | string) => console.log(`${name.padEnd(26)} sim ${sim.toFixed(2).padStart(7)}   real ${String(typeof real === 'number' ? real.toFixed(2) : real).padStart(7)}`)
console.log(`${n} simulated games vs ${r.games} real LCK games (2025-26)`)
for (const k of ['mean', 'p10', 'p25', 'p50', 'p75', 'p90'] as const) row(`length ${k} (min)`, s.minutes[k], r.minutes[k])
row('under 25 min', s.under25, r.under25); row('over 40 min', s.over40, r.over40)
row('kills / game', s.kills, r.kills); row('kills / min', s.killsPerMin, r.killsPerMin)
row('towers', s.towers, r.towers); row('dragons', s.dragons, r.dragons); row('barons', s.barons, r.barons)
row('plates / team (to 14:00)', s.plates, '3.6'); row('inhibitors', s.inhibitors, r.inhibitors); row('heralds', s.heralds, r.heralds); row('winner with fewer kills', s.winnerFewerKills, r.winnerFewerKills)
row('first tower (min)', s.firstTower, '11-14'); row('first dragon (min)', s.firstDragon, '6-8'); row('first baron (min)', s.firstBaron, '~25'); row('games with a baron', s.baronGames, '-'); row('blue win rate', s.blueWin, realBlue)

// the real relation between how big the winner's gold lead is and how long the game runs (draftPatterns.json, LCK 2025-26)
import patterns from '../src/data/draftPatterns.json'
const L = (patterns as unknown as { length: { over45: number; winnerLead: number; lengthVsLead: number; byLead: { from: number; to: number; share: number; minutes: number }[] } }).length
row('over 45 min', s.over45, L.over45); row('winner gold lead (k)', s.winnerLead, L.winnerLead); row('corr(lead/min, length)', s.lengthVsLead, L.lengthVsLead)
console.log('winner lead bucket     share sim/real   minutes sim/real')
s.byLead.forEach((b, i) => console.log(`${String(b.from).padStart(4)}..${String(b.to).padEnd(3)}k`.padEnd(22), `${b.share.toFixed(2)}/${L.byLead[i].share.toFixed(2)}`.padEnd(15), `${b.minutes.toFixed(1)}/${L.byLead[i].minutes.toFixed(1)}`))

// comp style effects: each style's team result against the league mean, simulated vs. 17k real games (draftResponse.json compOutcome; ratios, so the sim's overall offsets do not hide the style effect)
import resp from '../src/data/draftResponse.json'
import { measureByType } from './sim-stats'
if (process.argv.includes('--comp') || n >= 400) {
  const real = (resp as unknown as { compOutcome: Record<string, { n: number; win: number; min: number; kpm: number; towers: number; dragons: number; barons: number }> }).compOutcome
  const sim = measureByType(Math.max(300, n))
  const avg = (o: Record<string, { n: number } & Record<string, number>>, k: string) => { let t = 0, w = 0; for (const v of Object.values(o)) { t += v[k] * v.n; w += v.n } return t / w }
  console.log('\ncomp style (ratio to league mean, sim | real)   kills/min   towers   dragons   barons   minutes   win rate')
  for (const t of ['teamfight', 'poke', 'split', 'scaling', 'pick', 'snowball']) {
    const a = sim[t], b = real[t]; if (!a || !b) continue
    const f = (k: 'kpm' | 'towers' | 'dragons' | 'barons' | 'min') => `${(a[k] / avg(sim, k)).toFixed(2)}|${(b[k] / avg(real, k)).toFixed(2)}`.padEnd(10)
    console.log(`${t.padEnd(10)} n${String(a.n).padStart(4)} (${(a.n / (2 * Math.max(300, n)) * 100).toFixed(0)}% | ${(b.n / Object.values(real).reduce((x, y) => x + y.n, 0) * 100).toFixed(0)}%)`.padEnd(40), f('kpm'), f('towers'), f('dragons'), f('barons'), f('min'), `${a.win.toFixed(2)}|${b.win.toFixed(2)}`)
  }
}
