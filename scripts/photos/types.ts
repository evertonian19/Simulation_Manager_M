export interface PlayerRef { ign: string; realName?: string | null }
export type SourceName = 'lolesports' | 'fandom' | 'wikimedia'
export interface Found { url: string; source: SourceName; credit?: string }
export interface PhotoSource {
  name: SourceName
  /** Returns the photos this source can provide for the given players (key = ign). Must never throw for a missing player. */
  find(players: PlayerRef[]): Promise<Map<string, Found>>
}
export const UA = 'LCKManagerLocal/1.0 (personal offline fan project)'
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Fetch JSON with retries on rate limits. */
export async function getJson(url: string, headers: Record<string, string> = {}, retries = 3): Promise<any> {
  for (let i = 0; i <= retries; i++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers } })
    if (res.status === 429 || res.status >= 500) { await sleep((i + 1) * 5000); continue }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json: any = await res.json()
    if (json?.error?.code === 'ratelimited') { console.log(`  rate limited, waiting ${(i + 1) * 20}s...`); await sleep((i + 1) * 20000); continue }
    return json
  }
  throw new Error('rate limited / unavailable')
}

/** Download an image, rejecting non-images and anything over 8 MB. */
export async function downloadImage(url: string): Promise<Buffer> {
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const ct = res.headers.get('content-type') ?? ''
  if (!ct.startsWith('image/') && !ct.startsWith('binary/octet-stream') && !ct.startsWith('application/octet-stream')) throw new Error('not an image')
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > 8 * 1024 * 1024) throw new Error('image too large')
  if (!isAllowedImage(buf)) throw new Error('unsupported image type')
  return buf
}

/** Only JPEG, PNG and WebP are ever decoded (checked by file signature, not by what the server claims). */
export function isAllowedImage(buf: Buffer): boolean {
  if (buf.length < 12) return false
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  const png = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  const webp = buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP'
  return jpeg || png || webp
}
