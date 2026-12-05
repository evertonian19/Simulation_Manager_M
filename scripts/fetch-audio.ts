// npm run fetch-audio — downloads the real League of Legends champ-select sounds from CommunityDragon into public/audio (gitignored, local only).
// Riot audio is not redistributed with the repo; each person fetches it for their own local copy.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const UA = 'lck-manager-local-audio-fetch'
const CD = 'https://raw.communitydragon.org/latest/plugins'
const CS = `${CD}/rcp-fe-lol-champ-select/global/default/sounds`
const GD = `${CD}/rcp-be-lol-game-data/global/ko_kr/v1`

export const CS_FILES = [
  'music-cs-draft-ban-base-layer-01', 'music-cs-draft-ban-intensity-layer-01', 'music-cs-draft-ban-intensity-layer-02',
  'music-cs-draft-ban-to-pick-trans-01', 'music-cs-draft-pick-base-layer-01',
  'music-cs-draft-pick-intensity-layer-01', 'music-cs-draft-pick-intensity-layer-02', 'music-cs-draft-pick-intensity-layer-03', 'music-cs-draft-pick-intensity-layer-04',
  'music-cs-draft-pickintent-01', 'music-cs-draft-pickintent-to-ban-trans-01', 'music-cs-draft-finalization-01', 'music-cs-draft-finalization-60sec-01', 'music-cs-draft-posassign-01',
  'sfx-cs-draft-ban-ring-intro', 'sfx-cs-draft-pick-intro', 'sfx-cs-draft-ban-your-team', 'sfx-cs-draft-ban-enemy-team',
  'sfx-cs-draft-left-first-pick', 'sfx-cs-draft-left-pick-single', 'sfx-cs-draft-left-pick-double', 'sfx-cs-draft-right-pick-single',
  'sfx-cs-draft-notif-yourban', 'sfx-cs-draft-notif-yourpick', 'sfx-cs-draft-ban-button-click', 'sfx-cs-draft-ban-button-hover',
  'sfx-cs-lockin-button-click', 'sfx-cs-lockin-button-hover', 'sfx-cs-timer-tick', 'sfx-cs-timer-tick-small',
  'sfx-uikit-grid-hover', 'sfx-uikit-grid-click', 'sfx-cs-button-swap-click', 'sfx-cs-notif-swaprequest-accepted',
]

async function get(url: string, out: string): Promise<boolean> {
  if (existsSync(out)) return true
  const res = await fetch(url, { headers: { 'user-agent': UA } })
  if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('audio')) return false
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, Buffer.from(await res.arrayBuffer()))
  return true
}

async function main() {
  const champs = (JSON.parse(readFileSync('src/data/champions.json', 'utf8')) as { version: string; champions: { id: string }[] })
  const dd = await (await fetch(`https://ddragon.leagueoflegends.com/cdn/${champs.version}/data/ko_KR/champion.json`)).json() as { data: Record<string, { key: string }> }
  let ok = 0, miss: string[] = []
  for (const f of CS_FILES) (await get(`${CS}/${f}.ogg`, `public/audio/cs/${f}.ogg`)) ? ok++ : miss.push(f)
  console.log(`client sounds ${ok}/${CS_FILES.length}`, miss.length ? `missing: ${miss.join(', ')}` : '')
  let n = 0
  const none: string[] = []
  for (const c of champs.champions) {
    const key = dd.data[c.id]?.key
    if (!key) { none.push(c.id); continue }
    const r = await Promise.all([
      get(`${GD}/champion-choose-vo/${key}.ogg`, `public/audio/champ/choose/${c.id}.ogg`),
      get(`${GD}/champion-ban-vo/${key}.ogg`, `public/audio/champ/ban/${c.id}.ogg`),
      get(`${GD}/champion-sfx-audios/${key}.ogg`, `public/audio/champ/sfx/${c.id}.ogg`),
    ])
    if (r.some(Boolean)) n++
    if (n % 20 === 0) process.stdout.write('.')
  }
  console.log(`\nchampion voices ${n}/${champs.champions.length}`, none.length ? `no key: ${none.join(', ')}` : '')
}
if (process.argv[1]?.endsWith("fetch-audio.ts")) main().catch((e) => { console.error(e); process.exit(1) })
