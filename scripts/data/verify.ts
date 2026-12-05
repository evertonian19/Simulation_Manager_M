// Independent checks on the generated data. Fails (exit 1) on any hard mismatch.
import { readFileSync, writeFileSync } from 'node:fs'
import { aggregateGames, build, champIdOf, GOL_ROLE, isMajor, ROLES, SEASON_YEAR, type Built, type Raw, type Slot } from './derive'
import { LP_ROLE, LP_TEAM } from './sources'

// Leaguepedia and gol.gg cover slightly different tournament sets (e.g. LP lacks part of Worlds, gol.gg lacks some qualifiers), so game counts
// only need to agree within 20%; win rate and KDA must agree closely, which is what proves both sources describe the same player.
// gol.gg does not track Asia Masters (Vincenzo 2025: Leaguepedia 156 games, 130 without Asia Masters' 28 games = gol.gg's 130), so those games are
// left out of the Leaguepedia side of the cross-check only. The data itself is never filtered this way.
const GOL_UNTRACKED = /Asia Masters/i
const TOL = { gamesRel: 0.2, winRate: 5, kdaRel: 0.08 }

export async function verify(raw: Raw, opts: { write?: boolean; slots?: Slot[] } = {}): Promise<boolean> {
  const errors: string[] = []
  const warns: string[] = []
  const lines: string[] = ['# Data review', '', `Generated ${new Date().toISOString().slice(0, 10)}. Sources: Leaguepedia Cargo (rosters, per-game rows), gol.gg season S16 (advanced stats).`, '']
  const file = JSON.parse(readFileSync('src/data/players.json', 'utf8')).players as Built[]
  const rebuilt = build(raw)
  const profiles = JSON.parse(readFileSync('src/data/profiles.json', 'utf8')) as Record<string, { realName?: string | null; birthYear?: number | null } | null>

  // 1. re-derivation: the written file must equal a fresh derivation from the cached raw data
  const a = JSON.stringify(rebuilt.players), b = JSON.stringify(JSON.parse(JSON.stringify(file)))
  if (a !== b) errors.push('players.json differs from a fresh derivation of the raw data (hand edit or stale file)')

  // 2. structure
  for (const team of Object.keys(LP_TEAM)) {
    const ps = file.filter((p) => p.team === team)
    if (ps.length !== 5 || !ROLES.every((r) => ps.some((p) => p.role === r))) errors.push(`${team}: needs exactly one player per role`)
  }
  if (new Set(file.map((p) => p.id)).size !== file.length) errors.push('duplicate player ids')

  lines.push('| Player | Team-Role | Status | Roster evidence | Season | Games LP/gol | WR LP/gol | KDA LP/gol | Pool games | Notes |', '|---|---|---|---|---|---|---|---|---|---|')
  for (const p of file) {
    const evidence = p.rosterSource.startsWith('http') ? `[official post](${p.rosterSource})` : p.rosterSource
    if (p.placeholder) { lines.push(`| 미정 | ${p.id} | placeholder | ${evidence} | - | - | - | - | - | stats empty, estimated attributes |`); continue }
    const lp = raw.lpPlayers.find((x) => x.page === p.lpPage)
    const notes: string[] = []

    // identity
    if (!lp) { errors.push(`${p.ign}: Leaguepedia page missing`); continue }
    if (lp.id !== p.ign) errors.push(`${p.ign}: name differs from Leaguepedia id ${lp.id}`)
    if (lp.team !== LP_TEAM[p.team]) errors.push(`${p.ign}: Leaguepedia team ${lp.team} != ${p.team}`)
    if (LP_ROLE[lp.role] !== p.role) errors.push(`${p.ign}: Leaguepedia role ${lp.role} != ${p.role}`)
    const prof = profiles[p.ign]
    if (prof?.realName && lp.nativeName && prof.realName !== lp.nativeName) errors.push(`${p.ign}: profile name ${prof.realName} != Leaguepedia ${lp.nativeName}`)
    if (prof?.birthYear && lp.birthdate && prof.birthYear !== +lp.birthdate.slice(0, 4)) errors.push(`${p.ign}: profile birth year ${prof.birthYear} != Leaguepedia ${lp.birthdate.slice(0, 4)}`)
    if (!prof?.realName) warns.push(`${p.ign}: no real name in profiles.json`)
    if (Object.values(p.attrs).some((v) => v < 1 || v > 99) || p.overall < 1 || p.overall > 99) errors.push(`${p.ign}: rating out of range`)
    if (!p.confirmed) notes.push('unconfirmed')

    if (p.noRecord || !p.stats || !p.statsSeason) {
      lines.push(`| ${p.ign} | ${p.id} | ${p.confirmed ? 'confirmed' : 'unconfirmed'} | ${evidence} | - | - | - | - | - | NO PRO RECORD: estimated attributes |`)
      continue
    }
    const gol = (raw.gol[p.statsSeason] ?? []).find((r) => r.id === p.golId && r.pos === GOL_ROLE[p.role])
    if (!gol) { errors.push(`${p.ign}: gol.gg row ${p.golId} not found`); continue }
    const roles: Record<string, number> = {}
    const all = (raw.games[p.lpPage!] ?? []).filter((g) => !GOL_UNTRACKED.test(g.page))
    for (const g of all.filter((g) => isMajor(g.page))) roles[g.role] = (roles[g.role] ?? 0) + 1
    const topRole = Object.entries(roles).sort((x, y) => y[1] - x[1])[0]
    if (topRole && LP_ROLE[topRole[0]] !== p.role) warns.push(`${p.ign}: most-played ${SEASON_YEAR[p.statsSeason]} role is ${topRole[0]}, listed as ${p.role}`)

    // two independent sources must agree on the headline numbers
    const agg = aggregateGames(all)
    const gg = +gol.games, gw = parseFloat(String(gol.winRate)), gk = parseFloat(String(gol.kda))
    const lw = agg.games ? (agg.wins / agg.games) * 100 : 0
    if (agg.games < 10) warns.push(`${p.ign}: Leaguepedia has only ${agg.games} games, so the record rests on gol.gg alone`)
    else {
      if (Math.abs(gg - agg.games) > Math.max(5, TOL.gamesRel * gg)) errors.push(`${p.ign}: games LP ${agg.games} vs gol.gg ${gg}`)
      if (Math.abs(gw - lw) > TOL.winRate) errors.push(`${p.ign}: win rate LP ${lw.toFixed(1)} vs gol.gg ${gw}`)
      if (Math.abs(gk - agg.kda) > TOL.kdaRel * gk) errors.push(`${p.ign}: KDA LP ${agg.kda.toFixed(2)} vs gol.gg ${gk}`)
    }
    if (p.sampleSize < 30) notes.push(`small sample (${p.sampleSize})`)

    // champion pool: only champions actually played, totals consistent with the record, and LP agrees on the main champions
    const poolGames = Object.values(p.poolStats).reduce((a, e) => a + e.games, 0)
    if (Math.abs(poolGames - p.stats.games) > 3) errors.push(`${p.ign}: champion games sum ${poolGames} != record games ${p.stats.games}`)
    const lpChamps: Record<string, number> = {}
    for (const g of all) { const id = champIdOf(g.champ, raw.champId); if (id) lpChamps[id] = (lpChamps[id] ?? 0) + 1 }
    if (agg.games >= 0.7 * gg) for (const [c, e] of Object.entries(p.poolStats)) if (e.games >= 5 && !lpChamps[c]) errors.push(`${p.ign}: ${c} has ${e.games} games on gol.gg but none on Leaguepedia`)
    lines.push(`| ${p.ign} | ${p.id} | ${p.confirmed ? 'confirmed' : 'unconfirmed'} | ${evidence} | ${SEASON_YEAR[p.statsSeason]} | ${agg.games}/${gg} | ${lw.toFixed(1)}/${gw} | ${agg.kda.toFixed(2)}/${gk} | ${poolGames} (${Object.keys(p.poolStats).length} champs) | ${notes.join('; ')} |`)
  }

  for (const n of rebuilt.notes) warns.push(n)
  const alts = (opts.slots ?? rebuilt.slots).filter((s) => s.alternatives.length)
  for (const s of alts) warns.push(`${s.id}: starter ${s.lp?.id}; also listed: ${s.alternatives.join(', ')}`)

  lines.push('', `## Errors (${errors.length})`, ...errors.map((e) => `- ${e}`), '', `## Warnings (${warns.length})`, ...warns.map((w) => `- ${w}`))
  if (opts.write) writeFileSync('data-review.md', lines.join('\n') + '\n')
  console.log(`\nverify: ${errors.length} error(s), ${warns.length} warning(s)`)
  for (const e of errors) console.log('  ERROR', e)
  for (const w of warns.slice(0, 40)) console.log('  warn ', w)
  return errors.length === 0
}

if (process.argv[1]?.endsWith('verify.ts')) {
  const { collect } = await import('./collect')
    const ok = await verify(await collect(), { write: true })
  process.exit(ok ? 0 : 1)
}
