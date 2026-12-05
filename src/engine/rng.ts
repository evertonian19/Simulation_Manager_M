// Seeded RNG (mulberry32) so a game can be replayed from its seed.
export class Rng {
  private s: number
  constructor(seed: number) { this.s = seed | 0 }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(lo: number, hi: number) { return lo + (hi - lo) * this.next() }
  int(lo: number, hi: number) { return Math.floor(this.range(lo, hi + 1)) }
  chance(p: number) { return this.next() < p }
  pick<T>(arr: T[]): T { return arr[Math.floor(this.next() * arr.length)] }
  /** Approximate normal(0,1) via sum of uniforms. */
  gauss() { return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732 }
  fork(): Rng { return new Rng(Math.floor(this.next() * 2 ** 31)) }
}
export const newSeed = () => Math.floor(Math.random() * 2 ** 31)
