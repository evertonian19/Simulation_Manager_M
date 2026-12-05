// How often every rare situation fires per game, and whether they change the averages. Run: npm run rare-report [-- 300]
import { TEAMS } from '../src/data'
import { playGame } from '../tests/helpers'
import { RARE_LABEL, type RareKind } from '../src/engine/rareCases'

export function rareCounts(n: number, seed0 = 31000) {
  const ids = TEAMS.map((t) => t.id)
  const per: Record<string, number> = {}, mins: number[] = []
  let games = 0
  for (let i = 0; i < n; i++) {
    const a = ids[i % ids.length], b = ids[(i * 7 + 3) % ids.length === i % ids.length ? (i + 1) % ids.length : (i * 7 + 3) % ids.length]
    const r = playGame(a, b, seed0 + i * 13)
    games++; mins.push(r.duration / 60)
    const seen = new Set<string>()
    for (const e of r.events) if (e.rare) { per[e.rare] = (per[e.rare] ?? 0) + 1; seen.add(e.rare) }
    for (const k of seen) per[`game:${k}`] = (per[`game:${k}`] ?? 0) + 1
  }
  return { per, games, meanMin: mins.reduce((a, b) => a + b, 0) / games }
}

if (process.argv[1]?.endsWith('rare-report.ts')) {
  const n = +(process.argv[2] ?? 300) || 300
  const { per, games, meanMin } = rareCounts(n)
  console.log(`${games} games, mean length ${meanMin.toFixed(1)} min. Rare situations: events per game | share of games with at least one`)
  for (const k of Object.keys(RARE_LABEL) as RareKind[]) console.log(`${RARE_LABEL[k].icon} ${RARE_LABEL[k].name}`.padEnd(22), ((per[k] ?? 0) / games).toFixed(3).padStart(7), '|', (((per[`game:${k}`] ?? 0) / games) * 100).toFixed(1).padStart(5) + '%')
}
