import type { GameSummary } from './series'
import { Rng } from './rng'

export type Ref = { seed: number } | { winner: string } | { loser: string }
export interface Series {
  id: string; stage: 'regular' | 'playoff'; round: number; label: string
  a: string | null; b: string | null; bestOf: 1 | 3 | 5; games: GameSummary[]; winner?: string; slots?: [Ref, Ref]
  /** Competition this series belongs to (see engine/calendar.ts); absent in old saves = the LCK regular season / playoffs. */
  event?: string
  /** Group index inside a group stage. */
  group?: number
}

export const seriesScore = (s: Series): [number, number] => [
  s.games.filter((g) => g.winner === s.a).length, s.games.filter((g) => g.winner === s.b).length,
]
export const loserOf = (s: Series) => (s.winner === s.a ? s.b : s.a)

/** Double round robin: 18 rounds x 5 series (circle method), second half mirrored. */
export function buildRegularSchedule(teamIds: string[], seed: number): Series[] {
  const rng = new Rng(seed)
  const ids = [...teamIds].sort(() => rng.next() - 0.5)
  const n = ids.length, rounds: [string, string][][] = []
  const arr = [...ids]
  for (let r = 0; r < n - 1; r++) {
    const pairs: [string, string][] = []
    for (let i = 0; i < n / 2; i++) pairs.push(r % 2 ? [arr[n - 1 - i], arr[i]] : [arr[i], arr[n - 1 - i]])
    rounds.push(pairs)
    arr.splice(1, 0, arr.pop()!)
  }
  const all = [...rounds, ...rounds.map((rd) => rd.map(([x, y]) => [y, x] as [string, string]))]
  return all.flatMap((pairs, r) =>
    pairs.map(([a, b], i) => ({
      id: `R${r + 1}-${i + 1}`, stage: 'regular' as const, round: r + 1, label: `${r + 1}라운드`,
      a, b, bestOf: 3 as const, games: [],
    })),
  )
}

export interface Row { teamId: string; w: number; l: number; gw: number; gl: number; diff: number }
export function standings(series: Series[], teamIds: string[]): Row[] {
  const rows: Record<string, Row> = Object.fromEntries(teamIds.map((t) => [t, { teamId: t, w: 0, l: 0, gw: 0, gl: 0, diff: 0 }]))
  for (const s of series) {
    if (s.stage !== 'regular' || !s.winner || !s.a || !s.b) continue
    const [ga, gb] = seriesScore(s)
    rows[s.a].gw += ga; rows[s.a].gl += gb; rows[s.b].gw += gb; rows[s.b].gl += ga
    rows[s.winner].w++; rows[loserOf(s)!].l++
  }
  const list = Object.values(rows)
  list.forEach((r) => (r.diff = r.gw - r.gl))
  const h2h = (x: string, y: string) => series.filter((s) => s.stage === 'regular' && s.winner && ((s.a === x && s.b === y) || (s.a === y && s.b === x)))
    .reduce((acc, s) => acc + (s.winner === x ? 1 : -1), 0)
  return list.sort((p, q) => q.w - p.w || q.diff - p.diff || h2h(q.teamId, p.teamId) || q.gw - p.gw)
}

/** 6-team double elimination, all Bo5. */
export function buildPlayoffs(top6: string[]): Series[] {
  const mk = (id: string, label: string, slots: [Ref, Ref], round: number): Series => ({
    id, stage: 'playoff', round, label, a: null, b: null, bestOf: 5, games: [], slots,
  })
  const W = (winner: string): Ref => ({ winner }), L = (loser: string): Ref => ({ loser }), S = (seed: number): Ref => ({ seed })
  const list = [
    mk('P1', '승자조 1R', [S(3), S(6)], 1), mk('P2', '승자조 1R', [S(4), S(5)], 1),
    mk('P3', '승자조 2R', [S(1), W('P2')], 2), mk('P4', '승자조 2R', [S(2), W('P1')], 2),
    mk('P5', '패자조 1R', [L('P1'), L('P2')], 2),
    mk('P6', '패자조 2R', [L('P3'), W('P5')], 3), mk('P7', '패자조 3R', [L('P4'), W('P6')], 4),
    mk('P8', '승자조 결승', [W('P3'), W('P4')], 3), mk('P9', '패자조 결승', [L('P8'), W('P7')], 5),
    mk('P10', '결승', [W('P8'), W('P9')], 6),
  ]
  return resolvePlayoffs(list, top6)
}

export function resolvePlayoffs(list: Series[], seeds: string[]): Series[] {
  const byId = Object.fromEntries(list.map((s) => [s.id, s]))
  const res = (r: Ref): string | null => {
    if ('seed' in r) return seeds[r.seed - 1] ?? null
    if ('winner' in r) return byId[r.winner].winner ?? null
    const m = byId[r.loser]
    return m.winner ? loserOf(m) : null
  }
  return list.map((s) => (s.slots && !s.winner ? { ...s, a: res(s.slots[0]), b: res(s.slots[1]) } : s))
}

export const playableNow = (list: Series[]) => list.filter((s) => s.a && s.b && !s.winner)
export const champion = (playoffs: Series[]) => playoffs.find((s) => s.id === 'P10')?.winner ?? null
