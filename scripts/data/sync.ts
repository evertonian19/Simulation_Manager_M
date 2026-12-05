// npm run sync-data [-- --refresh]
// Fetches 2026 records + 2027 roster changes, derives attributes, writes src/data/players.json and data-review.md, then verifies.
import { readFileSync, writeFileSync } from 'node:fs'
import { build, type Built, type Raw } from './derive'
import { collect } from './collect'
import { verify } from './verify'

/** Fill missing real name / birth year / nationality from Leaguepedia and key profiles by the exact in-game name. Existing values are never overwritten (verify.ts compares them). */
function syncProfiles(players: Built[], raw: Raw) {
  const file = 'src/data/profiles.json'
  const prof = JSON.parse(readFileSync(file, 'utf8')) as Record<string, { realName?: string | null; birthYear?: number | null; nationality?: string | null } | null>
  for (const p of players) {
    const lp = raw.lpPlayers.find((x) => x.page === p.lpPage)
    if (!lp) continue
    const key = Object.keys(prof).find((k) => k.toLowerCase() === p.ign.toLowerCase())
    const entry = { ...(key ? prof[key] : null) }
    if (key && key !== p.ign) delete prof[key]
    entry.realName ??= lp.nativeName || null
    entry.birthYear ??= lp.birthdate ? +lp.birthdate.slice(0, 4) : null
    entry.nationality ??= lp.country === 'South Korea' ? '대한민국' : null
    prof[p.ign] = entry
  }
  writeFileSync(file, JSON.stringify(prof, null, 1) + '\n')
}

if (process.argv[1]?.endsWith('sync.ts')) {
  const raw = await collect()
  const { players, slots, notes } = build(raw)
  const old = JSON.parse(readFileSync('src/data/players.json', 'utf8')).players as { id: string }[]
  writeFileSync('src/data/players.json', JSON.stringify({ players }, null, 1))
  console.log(`\nwrote ${players.length} players (was ${old.length}); ${players.filter((p) => p.placeholder).length} placeholders`)
  for (const n of notes) console.log('  note:', n)
  syncProfiles(players, raw)
  const ok = await verify(raw, { write: true, slots })
  process.exit(ok ? 0 : 1)
}
