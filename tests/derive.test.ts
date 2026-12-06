import { describe, expect, it } from 'vitest'
import { build, champIdOf, mastery, percentile, toRating, type Raw } from '../scripts/data/derive'
import { CHAMP_BY_ID, PLAYERS, TEAMS } from '../src/data'

describe('rating math', () => {
  it('percentile is monotonic and handles ties', () => {
    const pool = [1, 2, 3, 4, 5]
    expect(percentile(0, pool)).toBe(0)
    expect(percentile(6, pool)).toBe(1)
    expect(percentile(3, pool)).toBe(0.5)
    expect(percentile(4, pool)).toBeGreaterThan(percentile(2, pool))
    expect(percentile(1, [1, 1, 1])).toBe(0.5)
  })
  it('toRating maps 0..1 onto 40..99', () => {
    expect(toRating(0)).toBe(40)
    expect(toRating(1)).toBe(99)
    expect(toRating(0.5)).toBeGreaterThan(toRating(0.4))
  })
  it('mastery rises with games and with results, stays in range', () => {
    const base = { games: 10, wins: 5, kda: 3 }
    expect(mastery({ ...base, games: 30, wins: 15 }, 3, 80)).toBeGreaterThan(mastery(base, 3, 80))
    expect(mastery({ ...base, wins: 9 }, 3, 80)).toBeGreaterThan(mastery({ ...base, wins: 2 }, 3, 80))
    expect(mastery({ games: 1, wins: 0, kda: 0 }, 3, 40)).toBeGreaterThanOrEqual(40)
    expect(mastery({ games: 200, wins: 200, kda: 20 }, 3, 99)).toBeLessThanOrEqual(98)
  })
  it('champion names map to Data Dragon ids despite punctuation', () => {
    const ids = { "Kai'Sa": 'Kaisa', 'Nunu & Willump': 'Nunu', Wukong: 'MonkeyKing', 'Jarvan IV': 'JarvanIV' }
    expect(champIdOf("Kai'Sa", ids)).toBe('Kaisa')
    expect(champIdOf('Kaisa', ids)).toBe('Kaisa')
    expect(champIdOf('Nunu', ids)).toBe('Nunu')
    expect(champIdOf('JarvanIV', ids)).toBe('JarvanIV')
    expect(champIdOf('Nope', ids)).toBeNull()
  })
})

describe('build() on a tiny synthetic season', () => {
  const lp = (id: string, role: string, team = 'T1') => ({ page: id, id, team, role, nativeName: '', birthdate: '2000-01-01', country: 'South Korea', retired: '0', sub: '0' })
  const row = (name: string, games: number, over: Record<string, string> = {}) => ({
    id: name, role: 'MID', name, country: 'KR', pos: 'MID', games: String(games), winRate: '50%', kda: '3.0', kills: '3', deaths: '3', assists: '6', csm: '9', gpm: '400',
    kp: '60%', dmgPct: '25%', goldPct: '22%', vsPct: '10%', dpm: '600', vspm: '1.2', wpm: '0', wcpm: '0', vwpm: '0', gd15: '0', csd15: '0', xpd15: '0', fb: '10%', fbVictim: '10%', penta: '0', solo: '5', ...over,
  })
  const raw: Raw = {
    champId: { Ahri: 'Ahri', Syndra: 'Syndra' },
    lpPlayers: [lp('Strong', 'Mid'), lp('Weak', 'Mid', 'GEN'.length ? 'Gen.G' : '')],
    changes: [],
    games: {},
    gol: { S16: [row('Strong', 60, { winRate: '70%', gd15: '300', csd15: '10', xpd15: '300', kp: '70%', dmgPct: '30%' }), row('Weak', 60, { winRate: '35%', gd15: '-300', csd15: '-10', xpd15: '-300', kp: '50%', dmgPct: '18%' }), row('Pool1', 80), row('Pool2', 90, { gd15: '100' })] },
    champs: { 'S16:Strong': [{ name: 'Ahri', games: 40, winRate: 75, kda: 4 }, { name: 'Syndra', games: 20, winRate: 60, kda: 3 }], 'S16:Weak': [{ name: 'Ahri', games: 60, winRate: 35, kda: 2 }] },
  }
  const out = build(raw)
  const strong = out.players.find((p) => p.ign === 'Strong')!, weak = out.players.find((p) => p.ign === 'Weak')!
  it('a clearly better record gives better ratings', () => {
    expect(strong.overall).toBeGreaterThan(weak.overall)
    expect(strong.attrs.laning).toBeGreaterThan(weak.attrs.laning)
    expect(strong.attrs.teamfight).toBeGreaterThan(weak.attrs.teamfight)
  })
  it('the champion pool only holds champions from the record, with real games', () => {
    expect(Object.keys(strong.pool).sort()).toEqual(['Ahri', 'Syndra'])
    expect(strong.poolStats.Ahri).toEqual({ games: 40, wins: 30, kda: 4 })
  })
  it('slots with no announced player are placeholders with no stats', () => {
    const ph = out.players.filter((p) => p.placeholder)
    expect(ph.length).toBeGreaterThan(0)
    for (const p of ph) { expect(p.ign).toBe('미정'); expect(p.stats).toBeNull(); expect(p.confirmed).toBe(false) }
  })
})

describe('generated data (src/data/players.json)', () => {
  it('every team has one player per role', () => {
    for (const t of TEAMS) {
      const ps = PLAYERS.filter((p) => p.team === t.id)
      expect(ps.map((p) => p.role).sort()).toEqual(['ADC', 'JGL', 'MID', 'SUP', 'TOP'])
      expect(t.roster.sort()).toEqual(ps.map((p) => p.id).sort())
    }
  })
  it('ratings are in range, pools use known champions', () => {
    for (const p of PLAYERS) {
      expect(p.overall).toBeGreaterThanOrEqual(1); expect(p.overall).toBeLessThanOrEqual(99)
      for (const v of Object.values(p.attrs)) { expect(v).toBeGreaterThanOrEqual(1); expect(v).toBeLessThanOrEqual(99) }
      expect(Object.keys(p.pool).length).toBeGreaterThan(0)
      for (const c of Object.keys(p.pool)) expect(CHAMP_BY_ID[c], `${p.ign} pool champion ${c}`).toBeDefined()
      for (const c of Object.keys(p.poolStats)) expect(p.pool[c]).toBeDefined()
    }
  })
  it('records and flags are consistent', () => {
    for (const p of PLAYERS) {
      if (p.placeholder) { expect(p.stats).toBeNull(); expect(p.confirmed).toBe(false) }
      else if (p.stats) {
        expect(p.sampleSize).toBe(p.stats.games)
        const sum = Object.values(p.poolStats).reduce((a, e) => a + e.games, 0)
        expect(Math.abs(sum - p.stats.games)).toBeLessThanOrEqual(3)
        for (const e of Object.values(p.poolStats)) expect(e.wins).toBeLessThanOrEqual(e.games)
      } else expect(p.noRecord).toBe(true)
    }
  })
})

describe('announced rosters', () => {
  it('every team has five named players and DRX / BNK use the announced 2027 lineup', () => {
    for (const t of TEAMS) {
      const ps = t.roster.map((id) => PLAYERS.find((p) => p.id === id)!)
      expect(ps.length).toBe(5)
      for (const p of ps) { expect(p.placeholder, p.id).toBeFalsy(); expect(p.ign).not.toBe('미정') }
    }
    const names = (team: string) => PLAYERS.filter((p) => p.team === team).sort((a, b) => ['TOP', 'JGL', 'MID', 'ADC', 'SUP'].indexOf(a.role) - ['TOP', 'JGL', 'MID', 'ADC', 'SUP'].indexOf(b.role)).map((p) => p.ign)
    expect(names('DRX')).toEqual(['Haetae', 'Lucid', 'Scout', 'Viper', 'Duro'])
    expect(names('BNK')).toEqual(['Thanatos', 'Vincenzo', 'VicLa', 'Noah', 'Quantum'])
  })
})
