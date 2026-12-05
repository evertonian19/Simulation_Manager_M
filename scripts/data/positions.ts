// Derives each champion's playable positions from real pro games (draftStats.json) + lol.ps main lane (builds.json) and writes them into champions.json.
// Run: npm run sync-positions (also chained after npm run sync-draft). Reproducible: same inputs -> same file.
import { readFileSync, writeFileSync } from 'node:fs'

type Pos = 'TOP' | 'JGL' | 'MID' | 'ADC' | 'SUP'
const ORDER: Pos[] = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']
/** Sensible secondary roles the sim should keep even when pros rarely play them. */
export const KEEP: Record<string, Pos[]> = { Akali: ['TOP'], Jax: ['JGL'] }

export interface Stat { games: number; rgames?: number; roles: Record<string, number> }

/** `cur` = current hand-written list, `lane` = lol.ps main lane. */
export function derive(st: Stat | undefined, cur: Pos[], lane: Pos | undefined, keep: Pos[] = []): Pos[] {
  const fallback = [...new Set<Pos>([...(lane ? [lane] : []), ...cur])]
  let out: Pos[]
  const games = st ? (st.rgames ?? st.games) : 0 // role shares come from the current seasons, so are the games
  if (!st || games < 10) out = fallback
  else {
    const sorted = (Object.entries(st.roles) as [Pos, number][]).sort((a, b) => b[1] - a[1])
    out = sorted.filter(([, s], i) => i === 0 || s >= 0.1 || (s * games >= 15 && s >= 0.03)).map(([r]) => r) // a role pros play in under 3% of picks is not a position
    if (games < 20 && lane && !out.includes(lane)) out.push(lane)
  }
  for (const k of keep) if (!out.includes(k)) out.push(k)
  return out.filter((r) => ORDER.includes(r)).slice(0, 3)
}

function main() {
  const champsPath = 'src/data/champions.json'
  const cj = JSON.parse(readFileSync(champsPath, 'utf8')) as { champions: { id: string; positions: Pos[] }[] }
  const ds = JSON.parse(readFileSync('src/data/draftStats.json', 'utf8')).champs as Record<string, Stat>
  const builds = JSON.parse(readFileSync('src/data/builds.json', 'utf8')).champions as Record<string, { lane: Pos }>
  let changed = 0
  for (const c of cj.champions) {
    const next = derive(ds[c.id], c.positions, builds[c.id]?.lane, KEEP[c.id])
    if (next.join() !== c.positions.join()) { changed++; console.log(`${c.id.padEnd(14)} ${c.positions.join('/')} -> ${next.join('/')}`) }
    c.positions = next
  }
  writeFileSync(champsPath, JSON.stringify(cj, null, 1))
  console.log(`positions updated for ${changed} champions`)
}
if (process.argv[1]?.endsWith('positions.ts')) main()
