// Win rate of the better side against the size of the attribute gap. Run: npm run calibrate-skill [-- 400]
import { KEYS, strongWinRate } from './skill-stats'

const n = +(process.argv[2] ?? 400) || 400
console.log(`strong side win rate, ${n} games per row (gap split evenly: +gap/2 for one team, -gap/2 for the other)`)
for (const g of [0, 5, 10, 15, 20]) console.log(`all attributes, gap ${String(g).padStart(2)}: ${(strongWinRate(g, KEYS, n) * 100).toFixed(1)}%`)
console.log('single attribute, gap 20:')
for (const k of KEYS) console.log(`  ${k.padEnd(12)} ${(strongWinRate(20, [k], n) * 100).toFixed(1)}%`)
