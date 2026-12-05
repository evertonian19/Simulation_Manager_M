import { UA, sleep, type Found, type PhotoSource } from './types'

// Public team pages on lolesports.com list official player photos as static.lolesports.com/players/<ts>_LCK_<TEAM>_<IGN>_F.PNG.
// No API key is needed. A player who changed teams still has a photo on their old team's page, so every page is scanned.
const BASE = 'https://lolesports.com/ko-KR/teams/'
const SLUGS = ['t1', 'geng', 'hanwha-life-esports', 'kt-rolster', 'dwg-kia', 'nongshim-redforce', 'fearx', 'kwangdong-freecs', 'drx', 'fredit-brion']

export const lolesports: PhotoSource = {
  name: 'lolesports',
  async find(players) {
    const out = new Map<string, Found>()
    const byIgn = new Map<string, { ts: number; file: string }>()
    let pages = 0
    for (const slug of SLUGS) {
      try {
        const res = await fetch(BASE + slug, { headers: { 'User-Agent': UA } })
        if (!res.ok) { console.log(`  lolesports: ${slug} HTTP ${res.status}`); continue }
        const html = await res.text()
        pages++
        for (const m of html.matchAll(/static\.lolesports\.com(?:\/|%2F)players(?:\/|%2F)(\d+)_LCK_[A-Za-z0-9]+_([A-Za-z0-9]+)_F\.PNG/gi)) {
          const key = m[2].toLowerCase()
          const ts = Number(m[1])
          const file = m[0].replace(/%2F/gi, '/')
          if (!byIgn.has(key) || byIgn.get(key)!.ts < ts) byIgn.set(key, { ts, file })
        }
      } catch (e) { console.log(`  lolesports: ${slug}: ${(e as Error).message}`) }
      await sleep(300)
    }
    if (!pages) throw new Error('no lolesports team page could be loaded')
    for (const p of players) {
      const hit = byIgn.get(p.ign.toLowerCase())
      if (hit) out.set(p.ign, { url: `https://${hit.file}`, source: 'lolesports', credit: 'lolesports.com official player photo' })
    }
    return out
  },
}
