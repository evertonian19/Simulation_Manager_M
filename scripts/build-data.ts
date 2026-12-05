// Generates src/data/{teams,patches}.json. Players now come from `npm run sync-data` (real 2026 records), not from this script.
// (Legacy: the hand-estimated seeds below are no longer written to players.json.) The JSON files are the source of truth afterwards:
// edit them by hand, or tweak this script and re-run `npm run build-data` to regenerate.
// Ratings / tiers are estimates, and rosters flagged confirmed:false were rumored or unresolved (Dec 2026).
import { readFileSync, writeFileSync } from 'node:fs'

type Pos = 'TOP' | 'JGL' | 'MID' | 'ADC' | 'SUP'
const ROLES: Pos[] = ['TOP', 'JGL', 'MID', 'ADC', 'SUP']

interface TeamSeed { id: string; name: string; short: string; color: string; roster: [string, number, boolean?][] }
// roster order: TOP, JGL, MID, ADC, SUP -> [IGN, overall, confirmed (default true)]
const TEAMS: TeamSeed[] = [
  { id: 'T1', name: 'T1', short: 'T1', color: '#E2012D', roster: [['Zeus', 91, false], ['Oner', 90], ['Faker', 90], ['Peyz', 90], ['Keria', 93]] },
  { id: 'GEN', name: 'Gen.G', short: 'GEN', color: '#AA8B56', roster: [['Siwoo', 85], ['Sharvel', 84], ['Chovy', 96], ['Ruler', 93], ['Cloud', 76]] },
  { id: 'HLE', name: 'Hanwha Life Esports', short: 'HLE', color: '#F37321', roster: [['Kiin', 89, false], ['Canyon', 90, false], ['Zeka', 90], ['Gumayusi', 89], ['Career', 78, false]] },
  { id: 'KT', name: 'KT Rolster', short: 'KT', color: '#D4002A', roster: [['PerfecT', 82], ['Raptor', 82], ['Bdd', 85], ['Taeyoon', 80, false], ['Kellin', 79, false]] },
  { id: 'DK', name: 'Dplus KIA', short: 'DK', color: '#00B5E2', roster: [['Doran', 87], ['Kanavi', 86], ['ShowMaker', 88], ['Smash', 84], ['Delight', 80]] },
  { id: 'NS', name: 'Nongshim RedForce', short: 'NS', color: '#D9261C', roster: [['Kingen', 82], ['Pyosik', 85], ['Calix', 84], ['Deft', 85], ['Andil', 80]] },
  { id: 'BNK', name: 'BNK FEARX', short: 'BFX', color: '#FFD100', roster: [['Thanatos', 80], ['Vincenzo', 80], ['VicLa', 80], ['Noah', 78, false], ['BNK-Sup', 70, false]] },
  { id: 'DNS', name: 'DN SOOPers', short: 'DNS', color: '#2D6CDF', roster: [['DuDu', 82], ['Cuzz', 83], ['ucal', 78], ['deokdam', 84], ['Bluffing', 76]] },
  { id: 'DRX', name: 'DRX', short: 'DRX', color: '#3C78D8', roster: [['Haetae', 78, false], ['Lucid', 80, false], ['Scout', 85, false], ['Viper', 88, false], ['Duro', 78, false]] },
  { id: 'BRO', name: 'HANJIN BRION', short: 'BRO', color: '#00A862', roster: [['Casting', 76], ['Gideon', 78], ['Roamer', 82], ['Teddy', 84], ['Namgung', 76]] },
]

// Estimated pro-play tiers for the starting patch (Data Dragon 16.23).
const S = ['Ornn', 'KSante', 'Aatrox', 'Vi', 'Sejuani', 'Skarner', 'Viego', 'Azir', 'Orianna', 'Ahri', 'Viktor',
  'Jinx', 'Kaisa', 'Varus', 'Ezreal', 'Rakan', 'Nautilus', 'Alistar', 'Rell', 'Braum']
const A = ['Renekton', 'Jax', 'Gnar', 'Camille', 'Rumble', 'Sett', 'Gwen', 'Ambessa', 'JarvanIV', 'Maokai', 'Lillia', 'Naafiri',
  'Graves', 'Zac', 'Kindred', 'Nocturne', 'Hecarim', 'Syndra', 'Taliyah', 'Ryze', 'Corki', 'Jayce', 'Aurora', 'Galio', 'Hwei',
  'Aphelios', 'Ashe', 'Lucian', 'Smolder', 'Zeri', 'Draven', 'Jhin', 'Sivir', 'Caitlyn', 'Kalista', 'Tristana',
  'Leona', 'Thresh', 'Lulu', 'Karma', 'Milio', 'Renata', 'Poppy', 'Pantheon', 'Elise', 'LeeSin', 'Wukong', 'MonkeyKing']
const D = ['Teemo', 'Singed', 'Heimerdinger', 'Fiddlesticks', 'Yuumi', 'Kayle', 'Nasus', 'Ivern', 'Shaco', 'Zilean', 'Soraka', 'Sona', 'Annie']

const mulberry = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)
const clamp = (n: number, lo = 1, hi = 99) => Math.max(lo, Math.min(hi, Math.round(n)))

const champData = JSON.parse(readFileSync('src/data/champions.json', 'utf8')) as { version: string; champions: { id: string; positions: Pos[] }[] }

const tierOf = (id: string) => (S.includes(id) ? 'S' : A.includes(id) ? 'A' : D.includes(id) ? 'D' : 'B')
const tierScore: Record<string, number> = { S: 4, A: 3, B: 2, C: 1, D: 0 }

const ROLE_BIAS: Record<Pos, Record<string, number>> = {
  TOP: { laning: 4, teamfight: 0, macro: -1, mechanics: 0, mental: 1, consistency: 1, aggression: 1 },
  JGL: { laning: -4, teamfight: 1, macro: 5, mechanics: 0, mental: 1, consistency: 0, aggression: 1 },
  MID: { laning: 2, teamfight: 0, macro: 1, mechanics: 3, mental: 0, consistency: 0, aggression: 0 },
  ADC: { laning: 1, teamfight: 4, macro: -2, mechanics: 2, mental: 0, consistency: 1, aggression: 0 },
  SUP: { laning: -2, teamfight: 1, macro: 4, mechanics: -1, mental: 2, consistency: 1, aggression: -1 },
}

const players: unknown[] = []
for (const team of TEAMS) {
  team.roster.forEach(([ign, ovr, confirmed], i) => {
    const role = ROLES[i]
    const rng = mulberry(hash(ign))
    const attrs: Record<string, number> = {}
    for (const k of Object.keys(ROLE_BIAS[role])) attrs[k] = clamp(ovr + ROLE_BIAS[role][k] + (rng() - 0.5) * 12)

    // Champion pool: weight tier and randomness, bigger pool for stars.
    const poolSize = ovr >= 88 ? 12 : ovr >= 80 ? 9 : 7
    const cands = champData.champions
      .filter((c) => c.positions.includes(role))
      .map((c) => ({ id: c.id, w: tierScore[tierOf(c.id)] + rng() * 2.2 + (c.positions[0] === role ? 0.6 : 0) }))
      .sort((a, b) => b.w - a.w)
      .slice(0, poolSize)
    const pool: Record<string, number> = {}
    for (const c of cands) pool[c.id] = clamp(ovr - 18 + rng() * 26, 40, 98)

    players.push({ id: `${team.id}-${role}`, ign, team: team.id, role, overall: ovr, attrs, pool, form: 50, confirmed: confirmed !== false })
  })
}

const teams = TEAMS.map(({ id, name, short, color, roster }) => ({
  id, name, short, color, roster: roster.map((_, i) => `${id}-${ROLES[i]}`),
}))

const tiers: Record<string, string> = {}
for (const c of champData.champions) tiers[c.id] = tierOf(c.id)
const patches = {
  current: '16.23',
  patches: [{ id: '16.23', note: 'Starting patch (estimated pro-play tiers)', tiers, metaBias: { early: 0, scaling: 0, engage: 0, poke: 0, pick: 0, splitPush: 0 } }],
}

writeFileSync('src/data/teams.json', JSON.stringify({ season: 2027, teams }, null, 1))
writeFileSync('src/data/patches.json', JSON.stringify(patches, null, 1))
console.log(`teams ${teams.length}, tiered champions ${Object.keys(tiers).length}`)
