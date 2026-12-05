// Downloads official team logos into public/logos/<teamId>.png (gitignored, local use only).
// Source 1: lolesports.com team pages (official). Source 2 (fallback): Leaguepedia.
// Usage: npm run fetch-logos [-- --force]
// Logos are trademarks of their owners; never commit or redistribute them.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'

const API = 'https://lol.fandom.com/api.php'
const UA = 'LCKManagerLocal/1.0 (personal offline fan project)'
const force = process.argv.includes('--force')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// game team id -> Leaguepedia team name
const NAMES: Record<string, string> = {
  T1: 'T1', GEN: 'Gen.G', HLE: 'Hanwha Life Esports', KT: 'KT Rolster', DK: 'Dplus Kia',
  NS: 'Nongshim RedForce', BNK: 'BNK FEARX', DNS: 'DN SOOPers', DRX: 'DRX', BRO: 'HANJIN BRION',
}
// game team id -> lolesports.com team slug
const SLUGS: Record<string, string> = {
  T1: 't1', GEN: 'geng', HLE: 'hanwha-life-esports', KT: 'kt-rolster', DK: 'dwg-kia',
  NS: 'nongshim-redforce', BNK: 'fearx', DNS: 'kwangdong-freecs', DRX: 'drx', BRO: 'fredit-brion',
}

const SRC_FILE = 'public/logos/_sources.json'
const sources: Record<string, { source: string; url: string }> = existsSync(SRC_FILE) ? JSON.parse(readFileSync(SRC_FILE, 'utf8')) : {}

async function download(id: string, url: string, source: string): Promise<boolean> {
  try {
    const img = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!img.ok) throw new Error(String(img.status))
    let buf = Buffer.from(await img.arrayBuffer())
    // static.lolesports.com serves binary/octet-stream, so sniff the signature instead of trusting content-type
    const isPng = buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47
    const isWebp = buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'
    if (!isPng && !isWebp) throw new Error('not a PNG/WebP')
    if (isWebp) buf = await sharp(buf).png().toBuffer()
    writeFileSync(`public/logos/${id}.png`, buf)
    sources[id] = { source, url }
    return true
  } catch { return false }
}

async function lolesportsUrl(slug: string): Promise<string | null> {
  const res = await fetch(`https://lolesports.com/ko-KR/teams/${slug}`, { headers: { 'User-Agent': UA } })
  if (!res.ok) return null
  const html = await res.text()
  const count = new Map<string, { n: number; ts: number }>()
  for (const m of html.matchAll(/static\.lolesports\.com(?:\/|%2F)teams(?:\/|%2F)((?:\d+_)?)[^"&\\\s/)]+?\.(?:png|webp)/gi)) {
    const file = m[0].replace(/%2F/gi, '/')
    const c = count.get(file) ?? { n: 0, ts: Number(m[1].replace('_', '')) || 0 }
    c.n++
    count.set(file, c)
  }
  const best = [...count.entries()].sort((a, b) => b[1].n - a[1].n || b[1].ts - a[1].ts)[0]
  return best ? `https://${best[0]}` : null // note: http:// page URLs also work over https
}

async function api(params: Record<string, string>, retries = 3): Promise<any> {
  const url = `${API}?${new URLSearchParams({ format: 'json', ...params })}`
  for (let i = 0; i <= retries; i++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    const json: any = res.ok ? await res.json() : { error: { code: `http${res.status}` } }
    if (!json.error) return json
    console.log(`  API ${json.error.code}, retrying in ${(i + 1) * 20}s...`)
    await sleep((i + 1) * 20000)
  }
  throw new Error('Leaguepedia API unavailable, try again later')
}

mkdirSync('public/logos', { recursive: true })
const todo = Object.keys(NAMES).filter((id) => force || !existsSync(`public/logos/${id}.png`))
if (!todo.length) { console.log('All logos already present. Use --force to refresh.'); process.exit(0) }

// 1) lolesports.com (official)
let ok = 0
let remaining: string[] = []
for (const id of todo) {
  let done = false
  try {
    const url = await lolesportsUrl(SLUGS[id])
    if (url && (await download(id, url, 'lolesports'))) { ok++; done = true; console.log(`✓ ${id}  <- lolesports ${url.split('/').pop()}`) }
  } catch (e) { console.log(`  lolesports ${id}: ${(e as Error).message}`) }
  if (!done) remaining.push(id)
  await sleep(300)
}

// 2) Leaguepedia fallback
if (remaining.length) {
  console.log(`\nLeaguepedia fallback for: ${remaining.join(', ')}`)
  try {
    const where = `Name IN (${remaining.map((id) => `"${NAMES[id]}"`).join(',')})`
    const cargo = await api({ action: 'cargoquery', tables: 'Teams', fields: 'Name,Image', where, limit: '50' })
    const imageOf: Record<string, string> = {}
    for (const r of cargo.cargoquery ?? []) imageOf[r.title.Name] = r.title.Image

    const q = await api({ action: 'query', prop: 'imageinfo', iiprop: 'url', iiurlwidth: '256', titles: Object.values(imageOf).filter(Boolean).map((f) => `File:${f}`).join('|') })
    const urlOf: Record<string, string> = {}
    for (const page of Object.values<any>(q.query?.pages ?? {})) {
      const info = page.imageinfo?.[0]
      if (info) urlOf[String(page.title).replace(/^File:/, '')] = info.thumburl ?? info.url
    }
    const still: string[] = []
    for (const id of remaining) {
      const url = imageOf[NAMES[id]] && urlOf[imageOf[NAMES[id]]]
      if (url && (await download(id, url, 'leaguepedia'))) { ok++; console.log(`✓ ${id}  <- leaguepedia ${imageOf[NAMES[id]]}`) } else still.push(id)
      await sleep(300)
    }
    remaining = still
  } catch (e) { console.log(`  ${(e as Error).message}`) }
}

writeFileSync(SRC_FILE, JSON.stringify(sources, null, 1))
console.log(`\nDownloaded ${ok}/${todo.length}. Colored badge fallback: ${remaining.join(', ') || 'none'}`)
if (ok === 0) {
  console.log('\nNo logo could be downloaded (the host may rate-limit or block automated clients).')
  console.log('Manual fallback: save each logo as public/logos/<teamId>.png, e.g. public/logos/T1.png, GEN.png, HLE.png, KT.png, DK.png, NS.png, BNK.png, DNS.png, DRX.png, BRO.png')
}
