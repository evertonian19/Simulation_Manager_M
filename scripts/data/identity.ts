// Champion identity scores (0-10): how strong a champion is in lane, how much it scales, as a side-laner, in team fights, as a pick/pickoff tool,
// in sieges/poke and for objectives. Blend of the hand-written/heuristic traits (champions.json) and real pro data (Leaguepedia 2025-26):
// win rate in short vs long games (early vs late strength), kill participation, damage share, role mix. Output: src/data/identity.json.
// Run: npm run sync-identity
import { readFileSync, writeFileSync } from 'node:fs'
import { cargo } from './util'
import { champNameToId, LP_ROLE } from './sources'

const PAGES = ['LCK/2025%', 'LCK/2026%', '%World Championship%', '%Mid-Season Invitational%', '%First Stand%', '%Asia Masters%']
const where = (col: string) => `(${PAGES.map((p) => `${col} LIKE "${p}"`).join(' OR ')}) AND ${col.replace('OverviewPage', 'DateTime_UTC')} >= "2025-01-01"`
const SHORT = 29, LONG = 34, K = 20 // minutes; shrinkage games
const clamp = (n: number, lo = 0, hi = 10) => Math.max(lo, Math.min(hi, n))
const r1 = (n: number) => Math.round(n * 10) / 10

interface Ch { id: string; tags: string[]; traits: Record<string, number> }
export interface Identity { lane: number; scaling: number; side: number; fight: number; pick: number; siege: number; obj: number; n: number }

/** Pure scoring from traits + pro aggregates, so it is testable without the network. */
export function score(c: Ch, a: { n: number; sn: number; sw: number; ln: number; lw: number; kp: number; dmg: number; top: number; jgl: number }): Identity {
  const t = c.traits, tag = (x: string) => c.tags.includes(x)
  // early vs late: win-rate lift in short games over long games (shrunk to 0 for rarely played champions)
  const bias = (a.sw + K / 2) / (a.sn + K) - (a.lw + K / 2) / (a.ln + K)
  const have = a.n >= 8
  const kpAdj = have ? (a.kp - 0.65) * 8 : 0
  const dmgAdj = have ? (a.dmg - 0.2) * 8 : 0
  return {
    lane: r1(clamp(0.75 * t.early + 0.25 * 5 + (have ? 12 * bias : 0) + (tag('Fighter') ? 0.4 : 0))),
    scaling: r1(clamp(0.75 * t.scaling + 0.25 * 5 - (have ? 12 * bias : 0))),
    side: r1(clamp(t.splitPush + (tag('Fighter') ? 1 : 0) + (have ? 2 * a.top : 0) - (tag('Support') ? 1.5 : 0))),
    fight: r1(clamp(0.55 * t.engage + 0.35 * t.peel + 0.1 * t.sustain + kpAdj)),
    pick: r1(clamp(0.5 * t.pick + 0.4 * t.burst + (tag('Assassin') ? 1 : 0))),
    siege: r1(clamp(0.85 * t.poke + (tag('Mage') || tag('Marksman') ? 1 : 0) + dmgAdj * 0.5)),
    obj: r1(clamp(t.objective + (have ? 1.5 * a.jgl : 0) + (tag('Tank') ? 0.5 : 0))),
    n: a.n,
  }
}

async function main() {
  const champs = JSON.parse(readFileSync('src/data/champions.json', 'utf8')) as { version: string; champions: Ch[] }
  const ids = await champNameToId(champs.version)
  const sp = await cargo('ScoreboardPlayers=SP', 'SP.GameId=gameId,SP.Champion=champ,SP.Role=role,SP.PlayerWin=win,SP.Kills=k,SP.Assists=a,SP.DamageToChampions=dmg,SP.Team=team', where('SP.OverviewPage'), { orderBy: 'SP.DateTime_UTC,SP.GameId,SP.Role,SP.Team' })
  const sg = await cargo('ScoreboardGames=SG', 'SG.GameId=gameId,SG.Gamelength_Number=min', where('SG.OverviewPage'), { orderBy: 'SG.DateTime_UTC,SG.GameId' })
  const minutes = new Map(sg.map((r) => [r.gameId, +r.min]))
  const teamTot = new Map<string, { k: number; dmg: number }>()
  for (const r of sp) { const key = `${r.gameId}|${r.team}`, t = teamTot.get(key) ?? { k: 0, dmg: 0 }; t.k += +r.k; t.dmg += +r.dmg; teamTot.set(key, t) }
  const agg = new Map<string, { n: number; sn: number; sw: number; ln: number; lw: number; kp: number; dmg: number; top: number; jgl: number }>()
  for (const r of sp) {
    const id = ids[r.champ], min = minutes.get(r.gameId)
    if (!id || !min) continue
    const a = agg.get(id) ?? { n: 0, sn: 0, sw: 0, ln: 0, lw: 0, kp: 0, dmg: 0, top: 0, jgl: 0 }
    const tt = teamTot.get(`${r.gameId}|${r.team}`)!, win = r.win === 'Yes' ? 1 : 0
    a.n++
    if (min < SHORT) { a.sn++; a.sw += win } else if (min > LONG) { a.ln++; a.lw += win }
    a.kp += tt.k ? (+r.k + +r.a) / tt.k : 0; a.dmg += tt.dmg ? +r.dmg / tt.dmg : 0
    if (LP_ROLE[r.role] === 'TOP') a.top++; if (LP_ROLE[r.role] === 'JGL') a.jgl++
    agg.set(id, a)
  }
  const out: Record<string, Identity> = {}
  for (const c of champs.champions) {
    const a = agg.get(c.id) ?? { n: 0, sn: 0, sw: 0, ln: 0, lw: 0, kp: 0, dmg: 0, top: 0, jgl: 0 }
    const n = a.n || 1
    out[c.id] = score(c, { ...a, kp: a.kp / n, dmg: a.dmg / n, top: a.top / n, jgl: a.jgl / n })
  }
  writeFileSync('src/data/identity.json', JSON.stringify({ version: champs.version, champs: out }, null, 1))
  const top = (k: keyof Identity) => Object.entries(out).sort((x, y) => y[1][k] - x[1][k]).slice(0, 8).map(([id, v]) => `${id} ${v[k]}`).join(', ')
  for (const k of ['lane', 'scaling', 'side', 'fight', 'pick', 'siege', 'obj'] as const) console.log(k.padEnd(8), top(k))
  console.log('champions with pro data', [...agg.keys()].length, 'of', champs.champions.length)
}
if (process.argv[1]?.endsWith('identity.ts')) main().catch((e) => { console.error(e); process.exit(1) })
