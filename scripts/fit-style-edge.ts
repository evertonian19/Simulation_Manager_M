// Fits STYLE_EDGE (src/engine/compAnalysis.ts) so each comp style wins about as often as in the real games (draftResponse.json compOutcome.win).
// Run: npx tsx scripts/fit-style-edge.ts [games per round] [rounds]   - prints the edges to paste into compAnalysis.ts; nothing is written.
import resp from '../src/data/draftResponse.json'
import { STYLE_EDGE } from '../src/engine/compAnalysis'
import { measureByType } from './sim-stats'

const real = (resp as unknown as { compOutcome: Record<string, { win: number }> }).compOutcome
const n = Number(process.argv[2] ?? 800), rounds = Number(process.argv[3] ?? 4)
const logit = (p: number) => Math.log(p / (1 - p))
const edge = { ...STYLE_EDGE } as Record<string, number>
for (let r = 0; r < rounds; r++) {
  for (const t of Object.keys(edge)) (STYLE_EDGE as Record<string, number>)[t] = edge[t]
  const sim = measureByType(n, 50000 + r * 977)
  const line: string[] = []
  for (const t of Object.keys(edge)) {
    const w = Math.min(0.9, Math.max(0.1, sim[t]?.win ?? 0.5))
    edge[t] *= Math.exp(-0.06 * (logit(w) - logit(real[t].win)))
    line.push(`${t} ${w.toFixed(2)}|${real[t].win.toFixed(2)} -> ${edge[t].toFixed(3)}`)
  }
  console.log(`round ${r + 1}:`, line.join('  '))
}
console.log('STYLE_EDGE =', JSON.stringify(Object.fromEntries(Object.entries(edge).map(([k, v]) => [k, Math.round(v * 1000) / 1000]))))
