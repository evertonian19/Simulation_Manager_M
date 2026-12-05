// Builds src/data/champions.json from Riot Data Dragon (ko_KR) + hand-tuned pro-play traits.
// Usage: npm run fetch-ddragon
import { writeFileSync, mkdirSync } from 'node:fs'

type Pos = 'TOP' | 'JGL' | 'MID' | 'ADC' | 'SUP'
type Traits = {
  engage: number; peel: number; poke: number; pick: number; splitPush: number
  scaling: number; early: number; burst: number; sustain: number; objective: number
}

// Positions for champions that the tag heuristic would get wrong or that matter in pro play.
const POS: Record<string, Pos[]> = {
  Aatrox: ['TOP'], Ahri: ['MID'], Akali: ['MID', 'TOP'], Alistar: ['SUP'], Ambessa: ['TOP', 'JGL'],
  Amumu: ['JGL', 'SUP'], Anivia: ['MID'], Annie: ['MID', 'SUP'], Aphelios: ['ADC'], Ashe: ['ADC', 'SUP'],
  AurelionSol: ['MID'], Aurora: ['MID', 'TOP'], Azir: ['MID'], Bard: ['SUP'], Belveth: ['JGL'],
  Blitzcrank: ['SUP'], Brand: ['SUP', 'MID'], Braum: ['SUP'], Briar: ['JGL'], Caitlyn: ['ADC'],
  Camille: ['TOP'], Cassiopeia: ['MID'], Chogath: ['TOP'], Corki: ['MID', 'ADC'], Darius: ['TOP'],
  Diana: ['JGL', 'MID'], Draven: ['ADC'], DrMundo: ['TOP', 'JGL'], Ekko: ['JGL', 'MID'],
  Elise: ['JGL'], Evelynn: ['JGL'], Ezreal: ['ADC'], Fiddlesticks: ['JGL'], Fiora: ['TOP'],
  Fizz: ['MID'], Galio: ['MID', 'SUP'], Gangplank: ['TOP'], Garen: ['TOP'], Gnar: ['TOP'],
  Gragas: ['JGL', 'TOP'], Graves: ['JGL'], Gwen: ['TOP'], Hecarim: ['JGL'], Heimerdinger: ['MID', 'SUP'],
  Hwei: ['MID'], Illaoi: ['TOP'], Irelia: ['TOP', 'MID'], Ivern: ['JGL'], Janna: ['SUP'],
  JarvanIV: ['JGL'], Jax: ['TOP', 'JGL'], Jayce: ['TOP', 'MID'], Jhin: ['ADC'], Jinx: ['ADC'],
  Kaisa: ['ADC'], Kalista: ['ADC'], Karma: ['SUP', 'MID'], Karthus: ['JGL'], Kassadin: ['MID'],
  Katarina: ['MID'], Kayle: ['TOP'], Kayn: ['JGL'], Kennen: ['TOP'], Khazix: ['JGL'],
  Kindred: ['JGL'], Kled: ['TOP'], KogMaw: ['ADC'], KSante: ['TOP'], Leblanc: ['MID'],
  LeeSin: ['JGL'], Leona: ['SUP'], Lillia: ['JGL'], Lissandra: ['MID'], Lucian: ['ADC', 'MID'],
  Lulu: ['SUP'], Lux: ['SUP', 'MID'], Malphite: ['TOP', 'SUP'], Malzahar: ['MID'], Maokai: ['TOP', 'SUP', 'JGL'],
  MasterYi: ['JGL'], Mel: ['MID', 'SUP'], Milio: ['SUP'], MissFortune: ['ADC', 'SUP'], Mordekaiser: ['TOP'],
  Morgana: ['SUP'], Naafiri: ['MID'], Nami: ['SUP'], Nasus: ['TOP'], Nautilus: ['SUP'],
  Neeko: ['MID', 'SUP'], Nidalee: ['JGL'], Nocturne: ['JGL'], Nunu: ['JGL'], Olaf: ['TOP', 'JGL'],
  Orianna: ['MID'], Ornn: ['TOP'], Pantheon: ['TOP', 'SUP'], Poppy: ['TOP', 'JGL'], Pyke: ['SUP'],
  Qiyana: ['MID'], Quinn: ['TOP'], Rakan: ['SUP'], Rammus: ['JGL'], RekSai: ['JGL'],
  Rell: ['SUP'], Renata: ['SUP'], Akshan: ['MID'], Nilah: ['ADC'], Renekton: ['TOP'], Rengar: ['JGL'], Riven: ['TOP'],
  Rumble: ['TOP', 'MID'], Ryze: ['MID', 'TOP'], Samira: ['ADC'], Sejuani: ['JGL'], Senna: ['SUP', 'ADC'],
  Seraphine: ['SUP', 'ADC'], Sett: ['TOP', 'SUP'], Shaco: ['JGL'], Shen: ['TOP'], Shyvana: ['JGL'],
  Singed: ['TOP'], Sion: ['TOP'], Sivir: ['ADC'], Skarner: ['JGL'], Smolder: ['ADC', 'MID'],
  Sona: ['SUP'], Soraka: ['SUP'], Swain: ['MID', 'SUP'], Sylas: ['MID', 'TOP'], Syndra: ['MID'],
  TahmKench: ['TOP', 'SUP'], Taliyah: ['MID', 'JGL'], Talon: ['MID'], Taric: ['SUP'], Teemo: ['TOP'],
  Thresh: ['SUP'], Tristana: ['ADC', 'MID'], Trundle: ['JGL', 'TOP'], Tryndamere: ['TOP'],
  TwistedFate: ['MID'], Twitch: ['ADC'], Udyr: ['JGL', 'TOP'], Urgot: ['TOP'], Varus: ['ADC'],
  Vayne: ['ADC', 'TOP'], Veigar: ['MID'], Velkoz: ['SUP', 'MID'], Vex: ['MID'], Vi: ['JGL'],
  Viego: ['JGL'], Viktor: ['MID'], Vladimir: ['MID', 'TOP'], Volibear: ['TOP', 'JGL'], Warwick: ['JGL'],
  MonkeyKing: ['JGL', 'TOP'], Xayah: ['ADC'], Xerath: ['SUP', 'MID'], XinZhao: ['JGL'], Yasuo: ['MID', 'ADC'],
  Yone: ['MID', 'TOP'], Yorick: ['TOP'], Yunara: ['ADC'], Yuumi: ['SUP'], Zac: ['JGL'],
  Zed: ['MID'], Zeri: ['ADC'], Ziggs: ['ADC', 'MID'], Zilean: ['SUP', 'MID'], Zoe: ['MID'], Zyra: ['SUP'],
  Smeech: ['SUP'], Mel_: ['MID'], Zaahen: ['TOP', 'JGL'],
}

// Hand-tuned trait overrides (0-10). Anything missing falls back to tag heuristics.
const T = (engage: number, peel: number, poke: number, pick: number, splitPush: number,
  scaling: number, early: number, burst: number, sustain: number, objective: number): Traits =>
  ({ engage, peel, poke, pick, splitPush, scaling, early, burst, sustain, objective })

const TRAITS: Record<string, Traits> = {
  //            eng peel poke pick split scal early burst sust obj
  Azir:        T(3, 2, 5, 3, 1, 9, 3, 5, 2, 7),
  Orianna:     T(7, 4, 4, 3, 0, 8, 4, 6, 1, 6),
  Ahri:        T(3, 2, 5, 8, 1, 6, 6, 7, 3, 4),
  Viktor:      T(2, 2, 7, 3, 2, 8, 4, 7, 2, 5),
  Syndra:      T(2, 1, 6, 5, 0, 7, 5, 9, 1, 4),
  Ryze:        T(2, 2, 3, 2, 3, 9, 3, 6, 4, 6),
  Taliyah:     T(4, 3, 4, 4, 1, 6, 6, 6, 1, 7),
  Corki:       T(1, 1, 8, 1, 2, 7, 4, 6, 1, 5),
  Jayce:       T(3, 1, 9, 2, 4, 5, 8, 7, 1, 4),
  Aatrox:      T(5, 2, 3, 4, 5, 6, 5, 6, 8, 3),
  KSante:      T(6, 6, 2, 3, 3, 8, 3, 2, 4, 4),
  Ornn:        T(8, 5, 1, 2, 1, 8, 3, 2, 3, 6),
  Renekton:    T(5, 2, 2, 3, 3, 3, 9, 5, 4, 3),
  Rumble:      T(5, 2, 4, 2, 2, 7, 6, 7, 1, 7),
  Gnar:        T(7, 3, 4, 3, 2, 7, 6, 6, 2, 4),
  Camille:     T(6, 2, 1, 7, 8, 7, 4, 6, 3, 3),
  Jax:         T(5, 2, 1, 2, 9, 9, 3, 4, 4, 3),
  Sejuani:     T(9, 5, 1, 5, 0, 6, 5, 3, 3, 6),
  JarvanIV:    T(8, 3, 1, 5, 0, 5, 8, 4, 3, 5),
  Vi:          T(7, 1, 0, 8, 0, 4, 8, 6, 2, 4),
  Skarner:     T(8, 4, 1, 6, 0, 6, 5, 3, 3, 6),
  Viego:       T(4, 1, 1, 4, 2, 7, 5, 6, 5, 5),
  Maokai:      T(8, 6, 1, 5, 0, 7, 5, 2, 5, 6),
  Naafiri:     T(4, 1, 2, 6, 3, 4, 7, 8, 2, 3),
  Poppy:       T(6, 8, 0, 6, 1, 5, 6, 3, 4, 5),
  Leona:       T(10, 6, 0, 7, 0, 5, 7, 5, 2, 4),
  Nautilus:    T(9, 5, 0, 10, 0, 5, 7, 4, 2, 5),
  Rell:        T(10, 5, 0, 7, 0, 5, 7, 4, 2, 4),
  Alistar:     T(9, 8, 0, 6, 0, 5, 6, 3, 3, 4),
  Rakan:       T(9, 7, 1, 6, 0, 6, 6, 4, 3, 4),
  Thresh:      T(6, 8, 1, 9, 0, 6, 6, 3, 2, 4),
  Lulu:        T(1, 10, 2, 1, 0, 8, 3, 2, 8, 4),
  Karma:       T(2, 7, 7, 1, 0, 6, 5, 4, 5, 3),
  Milio:       T(1, 10, 1, 0, 0, 8, 3, 1, 9, 3),
  Braum:       T(6, 10, 1, 3, 0, 6, 6, 2, 3, 3),
  Renata:      T(4, 8, 2, 3, 0, 7, 4, 3, 5, 4),
  Jinx:        T(0, 1, 3, 0, 1, 9, 3, 6, 4, 6),
  Kaisa:       T(0, 1, 3, 1, 2, 8, 5, 7, 3, 5),
  Ezreal:      T(0, 1, 8, 0, 1, 7, 6, 5, 3, 3),
  Varus:       T(1, 1, 9, 3, 0, 7, 6, 6, 2, 5),
  Aphelios:    T(1, 2, 3, 1, 1, 9, 4, 7, 4, 6),
  Ashe:        T(3, 1, 5, 7, 0, 6, 6, 4, 3, 4),
  Lucian:      T(1, 2, 3, 1, 2, 5, 9, 6, 3, 3),
  Kalista:     T(2, 4, 2, 2, 2, 6, 9, 5, 2, 8),
  Smolder:     T(0, 1, 3, 0, 1, 10, 2, 6, 4, 6),
  Zeri:        T(0, 1, 4, 0, 3, 8, 4, 5, 3, 5),
  Draven:      T(0, 1, 2, 0, 1, 6, 9, 8, 2, 3),
  Jhin:        T(1, 2, 5, 5, 0, 7, 6, 6, 1, 4),
  Sivir:       T(0, 3, 3, 0, 1, 7, 4, 4, 3, 5),
  Caitlyn:     T(0, 2, 7, 3, 1, 6, 8, 5, 1, 7),
  Tristana:    T(1, 1, 3, 0, 2, 8, 5, 7, 2, 5),
  Graves:      T(2, 1, 2, 3, 0, 6, 7, 7, 3, 7),
  Kindred:     T(1, 4, 2, 2, 0, 9, 5, 5, 2, 6),
  Lillia:      T(3, 1, 3, 3, 1, 7, 5, 6, 4, 6),
  Nidalee:     T(0, 0, 8, 3, 0, 3, 8, 6, 3, 6),
  Xinzhao:     T(6, 1, 1, 5, 0, 4, 8, 4, 4, 4),
  Hecarim:     T(9, 1, 0, 6, 0, 6, 7, 5, 3, 5),
  Zac:         T(9, 4, 0, 7, 0, 6, 5, 3, 5, 5),
  Nocturne:    T(7, 1, 0, 6, 1, 6, 6, 6, 2, 5),
  Elise:       T(3, 0, 2, 9, 0, 3, 9, 6, 1, 3),
  LeeSin:      T(5, 2, 1, 7, 0, 3, 9, 6, 2, 4),
  Wukong:      T(8, 1, 0, 5, 0, 5, 6, 5, 3, 4),
  Galio:       T(8, 6, 3, 4, 0, 6, 4, 5, 3, 5),
  Gragas:      T(7, 4, 3, 5, 0, 5, 6, 5, 6, 5),
  Zyra:        T(3, 3, 6, 5, 0, 6, 5, 5, 1, 5),
}

const DEFAULT_BY_TAG: Record<string, Partial<Traits>> = {
  Tank: { engage: 6, peel: 5, sustain: 4, scaling: 6, objective: 4 },
  Fighter: { engage: 4, splitPush: 5, sustain: 4, early: 5, scaling: 5 },
  Assassin: { burst: 7, pick: 5, early: 6, splitPush: 3, scaling: 4 },
  Mage: { poke: 5, burst: 5, scaling: 6 },
  Marksman: { scaling: 7, burst: 5, objective: 5 },
  Support: { peel: 6, engage: 3, sustain: 3 },
}

const clamp = (n: number) => Math.max(0, Math.min(10, Math.round(n)))

function heuristicTraits(tags: string[], info: { attack: number; defense: number; magic: number; difficulty: number }): Traits {
  const t: Traits = { engage: 2, peel: 2, poke: 2, pick: 2, splitPush: 2, scaling: 5, early: 5, burst: 4, sustain: 2, objective: 4 }
  for (const tag of tags) {
    const d = DEFAULT_BY_TAG[tag]
    if (d) for (const k of Object.keys(d) as (keyof Traits)[]) t[k] = Math.round((t[k] + (d[k] as number)) / 2 + 0.5)
  }
  t.burst = clamp(t.burst + (info.magic >= 8 || info.attack >= 8 ? 1 : 0))
  t.engage = clamp(t.engage + (info.defense >= 7 ? 1 : 0))
  for (const k of Object.keys(t) as (keyof Traits)[]) t[k] = clamp(t[k])
  return t
}

function fallbackPositions(tags: string[]): Pos[] {
  if (tags.includes('Marksman')) return ['ADC']
  if (tags.includes('Support')) return ['SUP']
  if (tags.includes('Assassin')) return ['MID', 'JGL']
  if (tags.includes('Mage')) return ['MID']
  if (tags.includes('Tank')) return ['TOP', 'JGL']
  return ['TOP']
}

async function main() {
  const versions: string[] = await (await fetch('https://ddragon.leagueoflegends.com/api/versions.json')).json()
  const version = versions[0]
  const res = await fetch(`https://ddragon.leagueoflegends.com/cdn/${version}/data/ko_KR/champion.json`)
  const json: { data: Record<string, any> } = await res.json()

  const champions = Object.values(json.data).map((c: any) => {
    const dmg = c.info.magic >= 7 && c.info.attack < 6 ? 'AP' : c.info.attack >= 6 && c.info.magic < 5 ? 'AD' : 'MIXED'
    const traits = TRAITS[c.id] ?? heuristicTraits(c.tags, c.info)
    return {
      id: c.id as string,
      name: c.name as string,
      title: c.title as string,
      tags: c.tags as string[],
      positions: POS[c.id] ?? fallbackPositions(c.tags),
      dmg,
      traits,
      icon: `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${c.image.full}`,
      splash: `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${c.id}_0.jpg`,
    }
  })

  mkdirSync('src/data', { recursive: true })
  writeFileSync('src/data/champions.json', JSON.stringify({ version, champions }, null, 1))
  console.log(`champions.json: ${champions.length} champions, Data Dragon ${version}`)
  const unmapped = champions.filter((c) => !POS[c.id]).map((c) => c.id)
  if (unmapped.length) console.log('Positions guessed by tag for:', unmapped.join(', '))
}

main()
