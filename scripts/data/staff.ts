// Head coaches (Leaguepedia RosterChanges) and academy/Challengers squads -> src/data/coaches.json, src/data/academy.json.
// Usage: npm run sync-staff
import { writeFileSync, readFileSync } from 'node:fs'
import { cargo } from './util'
import { LP_TEAM } from './sources'
import { estimateCoachAttrs, hashStr, makeRookie, potentialFor } from '../../src/engine/rookies'
import { Rng } from '../../src/engine/rng'
import type { Coach, Player, Pos } from '../../src/types'

const CL_TEAM: Record<string, string> = {
  T1: 'T1 Esports Academy', GEN: 'Gen.G Global Academy', HLE: 'Hanwha Life Esports Challengers', KT: 'KT Rolster Challengers', DK: 'Dplus Kia Challengers',
  NS: 'Nongshim RedForce Academy', BNK: 'BNK FEARX Youth', DNS: 'DN SOOPers Challengers', DRX: 'Kiwoom DRX Challengers', BRO: 'HANJIN BRION Challengers',
}
const POS: Record<string, Pos> = { Top: 'TOP', Jungle: 'JGL', Mid: 'MID', Bot: 'ADC', Support: 'SUP' }
const base = (s: string) => s.replace(/\s*\(.*\)\s*$/, '').trim()
const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`

const players: Player[] = JSON.parse(readFileSync('src/data/players.json', 'utf8')).players
const teamsOfLp = Object.entries(LP_TEAM)

// ---------- coaches ----------
const changes = await cargo('RosterChanges', 'Date_Sort=date,Team=team,Player=player,Direction=direction,Roles=roles', `Date_Sort >= "2025-11-01" AND (${Object.values(LP_TEAM).map((t) => `Team=${q(t)}`).join(' OR ')})`, { orderBy: 'Date_Sort' })
const isHead = (r: string) => /head coach/i.test(r ?? '') && !/assistant/i.test(r ?? '')
const coaches: Coach[] = []
for (const [id, lpTeam] of teamsOfLp) {
  const rows = changes.filter((c) => c.team === lpTeam && isHead(c.roles)).sort((a, b) => String(a.date).localeCompare(String(b.date)))
  const state = new Map<string, { since: string; title: string; on: boolean }>()
  for (const r of rows) {
    const name = base(r.player)
    if (r.direction === 'Join') state.set(name, { since: String(r.date).slice(0, 10), title: /interim/i.test(r.roles) ? 'Interim Head Coach' : 'Head Coach', on: true })
    else if (state.has(name)) state.get(name)!.on = false
    else state.set(name, { since: '', title: '', on: false })
  }
  const cur = [...state.entries()].filter(([, v]) => v.on).sort((a, b) => b[1].since.localeCompare(a[1].since))[0]
  const mains = players.filter((p) => p.team === id && !p.placeholder)
  const strength = mains.reduce((a, p) => a + p.overall, 0) / Math.max(1, mains.length)
  if (!cur) { coaches.push({ id: `COACH-${id}`, ign: '미정', team: id, title: 'Head Coach', since: null, placeholder: true, attrs: estimateCoachAttrs(`COACH-${id}`, strength - 6, 0) }); continue }
  const [ign, v] = cur
  const info = (await cargo('Players', 'ID=id,NativeName=nativeName,Birthdate=birthdate,Country=country', `ID=${q(ign)}`))[0]
  const years = Math.max(0, (Date.parse('2026-12-01') - Date.parse(v.since)) / 3.15e10)
  coaches.push({
    id: `COACH-${id}`, ign, team: id, realName: info?.nativeName || null, birthYear: info?.birthdate ? Number(String(info.birthdate).slice(0, 4)) || null : null,
    nationality: info?.country ? (/korea/i.test(info.country) ? '대한민국' : info.country) : null,
    title: v.title, since: v.since, placeholder: false, attrs: estimateCoachAttrs(`COACH-${id}:${ign}`, strength, years),
  })
}
writeFileSync('src/data/coaches.json', JSON.stringify(coaches, null, 1))
console.log('coaches:', coaches.map((c) => `${c.team}:${c.ign}`).join(' '))

// ---------- academy ----------
const lp = await cargo('Players', 'ID=id,Team=team,Role=role,NativeName=nativeName,Birthdate=birthdate,Country=country', `Team IN (${Object.values(CL_TEAM).map(q).join(',')}) AND IsRetired="0" AND Role IN ("Top","Jungle","Mid","Bot","Support")`)
const academy: Player[] = []
for (const t of teamsOfLp.map(([id]) => id)) {
  const mains = players.filter((p) => p.team === t)
  const real = lp.filter((r) => r.team === CL_TEAM[t])
  const perRole: Record<string, number> = {}
  const seen = new Set<string>()
  for (const r of real) {
    const role = POS[r.role]; if (!role || seen.has(r.id)) continue
    if ((perRole[role] ?? 0) >= 2) continue
    seen.add(r.id); perRole[role] = (perRole[role] ?? 0) + 1
    const i = perRole[role]
    const proto = makeRookie({ seed: hashStr(`${t}:${r.id}`), team: t, role, mains, year: 2027, index: i, ign: r.id })
    const by = r.birthdate ? Number(String(r.birthdate).slice(0, 4)) : 0
    const age = by ? clampAge(2027 - by) : proto.age!
    const rng = new Rng(hashStr(`pot:${t}:${r.id}`))
    academy.push({ ...proto, age, potential: potentialFor(proto.overall, age, rng), virtual: false, rosterSource: 'https://lol.fandom.com', realName: r.nativeName || null })
  }
  // every role needs at least one prospect: fill with generated ones
  for (const role of ['TOP', 'JGL', 'MID', 'ADC', 'SUP'] as Pos[]) {
    if ((perRole[role] ?? 0) > 0) continue
    const rk = makeRookie({ seed: hashStr(`${t}:fill:${role}`), team: t, role, mains, year: 2027, index: 1 })
    academy.push(rk)
  }
}
function clampAge(a: number) { return Math.max(16, Math.min(30, a)) }
writeFileSync('src/data/academy.json', JSON.stringify(academy, null, 1))
console.log('academy players:', academy.length, 'real:', academy.filter((p) => !p.virtual).length)
