// Plays many AI-drafted games and summarizes them in the same terms as src/data/proBenchmarks.json (real pro games).
import { TEAMS } from '../src/data'
import { playGame } from '../tests/helpers'

const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo) }
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
const first = (ev: { t: number; type: string }[], type: string) => ev.find((e) => e.type === type)?.t

export function measure(n: number, seed0 = 9000) {
  const ids = TEAMS.map((t) => t.id)
  const g = Array.from({ length: n }, (_, i) => {
    const a = ids[i % ids.length], b = ids[(i * 7 + 3) % ids.length === i % ids.length ? (i + 1) % ids.length : (i * 7 + 3) % ids.length]
    const r = playGame(a, b, seed0 + i * 13)
    const f = r.frames[r.frames.length - 1]
    const win = r.winner === 'blue' ? 0 : 1
    const ROLES = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'] as const
    const teamDmg = [0, 1].map((sd) => r.parts.filter((_, i) => (i < 5 ? 0 : 1) === sd).reduce((a, p) => a + p.dmgDealt, 0))
    const per = r.parts.map((p, i) => ({ role: ROLES[i % 5], dmg: p.dmgDealt, share: p.dmgDealt / Math.max(1, teamDmg[i < 5 ? 0 : 1]), deaths: p.deaths, assists: p.assists, kills: p.kills }))
    return {
      per, teamDmg,
      min: r.duration / 60, k: f.teamKills[0] + f.teamKills[1], t: f.towers[0] + f.towers[1], d: f.dragons[0] + f.dragons[1], b: f.barons[0] + f.barons[1],
      h: f.heralds[0] + f.heralds[1], pl: ((f.plates?.[0] ?? 0) + (f.plates?.[1] ?? 0)) / 2, inh: r.events.filter((e) => e.type === 'inhib').length, fewer: f.teamKills[win] < f.teamKills[1 - win], blueWin: win === 0,
      lead: (f.teamGold[win] - f.teamGold[1 - win]) / 1000, killShare: f.teamKills[win] / Math.max(1, f.teamKills[0] + f.teamKills[1]),
      ft: first(r.events, 'tower'), fd: first(r.events, 'dragon'), fb: first(r.events, 'baron'),
    }
  })
  const m = g.map((x) => x.min)
  const opt = (k: 'ft' | 'fd' | 'fb') => g.map((x) => x[k]).filter((x): x is number => x !== undefined).map((x) => x / 60)
  const corr = (a: number[], b: number[]) => { const ma = mean(a), mb = mean(b); return a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0) / Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0)) }
  const buckets: [number, number][] = [[-99, 0], [0, 5], [5, 10], [10, 15], [15, 99]]
  const byLead = buckets.map(([a, b]) => { const x = g.filter((r) => r.lead >= a && r.lead < b); return { from: a, to: b, share: x.length / n, minutes: mean(x.map((r) => r.min)) } })
  return {
    over45: m.filter((x) => x > 45).length / n, winnerLead: mean(g.map((x) => x.lead)), winnerKillShare: mean(g.map((x) => x.killShare)), lengthVsLead: corr(g.map((x) => x.lead / x.min), m), byLead,
    roles: Object.fromEntries((['TOP', 'JGL', 'MID', 'ADC', 'SUP'] as const).map((role) => {
      const x = g.flatMap((gm, gi) => gm.per.filter((p) => p.role === role).map((p) => ({ ...p, min: m[gi] })))
      return [role, { dmgMedian: q(x.map((p) => p.dmg), 0.5), dpm: mean(x.map((p) => p.dmg / p.min)), share: mean(x.map((p) => p.share)), deaths: mean(x.map((p) => p.deaths)), kills: mean(x.map((p) => p.kills)), assists: mean(x.map((p) => p.assists)) }]
    })),
    teamDmg: mean(g.flatMap((x) => x.teamDmg)),
    games: n, minutes: { mean: mean(m), p10: q(m, 0.1), p25: q(m, 0.25), p50: q(m, 0.5), p75: q(m, 0.75), p90: q(m, 0.9) },
    under25: m.filter((x) => x < 25).length / n, over40: m.filter((x) => x > 40).length / n,
    kills: mean(g.map((x) => x.k)), killsPerMin: mean(g.map((x) => x.k / x.min)), towers: mean(g.map((x) => x.t)), dragons: mean(g.map((x) => x.d)), barons: mean(g.map((x) => x.b)),
    plates: mean(g.map((x) => x.pl)), inhibitors: mean(g.map((x) => x.inh)), heralds: mean(g.map((x) => x.h)), winnerFewerKills: g.filter((x) => x.fewer).length / n, blueWin: g.filter((x) => x.blueWin).length / n,
    firstTower: mean(opt('ft')), firstDragon: mean(opt('fd')), firstBaron: mean(opt('fb')), baronGames: opt('fb').length / n,
  }
}

/** Team-games grouped by the comp style of the team (scripts/data/draft-response.ts measures the same table over 17k real games). Values are per team and game. */
export function measureByType(n: number, seed0 = 31000) {
  const ids = TEAMS.map((t) => t.id)
  const acc: Record<string, { n: number; win: number; min: number[]; kpm: number[]; towers: number[]; dragons: number[]; barons: number[] }> = {}
  for (let i = 0; i < n; i++) {
    const a = ids[i % ids.length], b = ids[(i * 7 + 3) % ids.length === i % ids.length ? (i + 1) % ids.length : (i * 7 + 3) % ids.length]
    const r = playGame(a, b, seed0 + i * 17), f = r.frames[r.frames.length - 1], min = r.duration / 60
    for (const [k, side] of (['blue', 'red'] as const).entries()) {
      const e = (acc[r.comp[side].type] ??= { n: 0, win: 0, min: [], kpm: [], towers: [], dragons: [], barons: [] })
      e.n++; if (r.winner === side) e.win++
      e.min.push(min); e.kpm.push(f.teamKills[k] / min); e.towers.push(f.towers[k]); e.dragons.push(f.dragons[k]); e.barons.push(f.barons[k])
    }
  }
  return Object.fromEntries(Object.entries(acc).map(([t, e]) => [t, { n: e.n, win: e.win / e.n, min: mean(e.min), kpm: mean(e.kpm), towers: mean(e.towers), dragons: mean(e.dragons), barons: mean(e.barons) }]))
}
