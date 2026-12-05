// Minion waves for the broadcast minimap: presentation only, deterministic, no RNG. Each lane carries a blue and a red pile of minions; waves spawn every
// 30 s from 1:05 and walk to the middle, the piles trade damage, the front line (where they meet) drifts toward the side with fewer minions and the team that
// pushes (lane priority from the simulation), and a pile that reaches the enemy tower crashes into it and dies there while the other wave bounces back.
export interface LaneWave { front: number; blue: number; red: number; pending: { at: number; n: number; side: 'blue' | 'red' }[]; crashed: 'blue' | 'red' | null }

export const newWave = (): LaneWave => ({ front: 0.5, blue: 0, red: 0, pending: [], crashed: null })

export const FIRST_WAVE = 65, WAVE_EVERY = 30, WAVE_TRAVEL = 18
/** Minions in the n-th wave (0-based): 3 melee + 3 casters, a cannon every 3rd (every 2nd after 15 min, every wave after 25 min). */
export function waveSize(n: number, s: number): number {
  const cannon = s >= 1500 ? true : s >= 900 ? n % 2 === 1 : n % 3 === 2
  return 6 + (cannon ? 1 : 0)
}

/** Advance one lane by `dt` seconds. `push` is -1..1 (+ favours blue); lo/hi bound the front line (the first standing towers). */
export function stepWave(w: LaneWave, s: number, dt: number, push: number, lo: number, hi: number, near: { blue: number; red: number }): void {
  // spawn
  if (s >= FIRST_WAVE) {
    const n = Math.floor((s - FIRST_WAVE) / WAVE_EVERY), nextAt = FIRST_WAVE + n * WAVE_EVERY
    if (s - dt < nextAt && s >= nextAt) for (const side of ['blue', 'red'] as const) w.pending.push({ at: s + WAVE_TRAVEL, n: waveSize(n, s), side })
  }
  for (const p of w.pending) if (p.at <= s) { w[p.side] += p.n; p.n = 0 }
  w.pending = w.pending.filter((p) => p.n > 0)
  // the two piles trade; the one with a champion next to it and the push on its side wins the exchange faster
  const both = w.blue > 0.2 && w.red > 0.2
  if (both) {
    const lose = (own: number) => 0.14 * own * dt // about 40 s to clear a wave of six
    const db = Math.min(w.red, lose(1 + 0.5 * push + 0.15 * near.blue)), dr = Math.min(w.blue, lose(1 - 0.5 * push + 0.15 * near.red))
    w.red -= db; w.blue -= dr
  }
  w.crashed = null
  const size = w.blue + w.red
  let target = 0.5 + 0.18 * push + (size > 0 ? 0.22 * ((w.blue - w.red) / (size + 3)) : 0)
  if (!both) { // one pile alone marches at the enemy tower
    if (w.blue > 0.2 && w.red <= 0.2) target = hi
    else if (w.red > 0.2 && w.blue <= 0.2) target = lo
    else target = Math.min(hi, Math.max(lo, 0.5 + 0.12 * push))
  }
  target = Math.max(lo, Math.min(hi, target))
  const speed = both ? 0.006 : 0.014
  w.front += Math.max(-speed * dt, Math.min(speed * dt, target - w.front))
  // a lone pile under the enemy tower dies to it (one minion every ~3 s), and a pile that is gone leaves the front where it was
  if (!both) {
    if (w.blue > 0.2 && w.front >= hi - 0.01) { w.blue = Math.max(0, w.blue - dt / 3); w.crashed = 'blue' }
    if (w.red > 0.2 && w.front <= lo + 0.01) { w.red = Math.max(0, w.red - dt / 3); w.crashed = 'red' }
  }
  if (w.blue < 0.2 && w.red < 0.2) w.front += (0.5 - w.front) * Math.min(1, dt * 0.05) // empty lane: the next wave meets in the middle again
}
