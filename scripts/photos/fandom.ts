import { getJson, sleep, type Found, type PhotoSource } from './types'

const API = 'https://lol.fandom.com/api.php'
const q = (params: Record<string, string>) => `${API}?${new URLSearchParams({ format: 'json', ...params })}`

export const fandom: PhotoSource = {
  name: 'fandom',
  async find(players) {
    const out = new Map<string, Found>()
    if (!players.length) return out
    // newest image per player (newest year in the tournament name, LCK preferred)
    const cargo = await getJson(q({ action: 'cargoquery', tables: 'PlayerImages', fields: 'FileName,Link,Tournament', where: `Link IN (${players.map((p) => `"${p.ign}"`).join(',')})`, limit: '500' }))
    const best: Record<string, { file: string; score: number }> = {}
    for (const r of cargo.cargoquery ?? []) {
      const { FileName, Link, Tournament } = r.title as { FileName: string; Link: string; Tournament: string }
      const score = Number(/(20\d\d)/.exec(Tournament ?? '')?.[1] ?? 0) + (/LCK/.test(Tournament ?? '') ? 0.5 : 0)
      if (!best[Link] || score > best[Link].score) best[Link] = { file: FileName, score }
    }
    const files = [...new Set(Object.values(best).map((b) => b.file))]
    const urls: Record<string, string> = {}
    for (let i = 0; i < files.length; i += 40) {
      const r = await getJson(q({ action: 'query', prop: 'imageinfo', iiprop: 'url', iiurlwidth: '640', titles: files.slice(i, i + 40).map((f) => `File:${f}`).join('|') }))
      for (const page of Object.values<any>(r.query?.pages ?? {})) {
        const info = page.imageinfo?.[0]
        if (info) urls[String(page.title).replace(/^File:/, '')] = info.thumburl ?? info.url
      }
      await sleep(1000)
    }
    for (const p of players) {
      const url = best[p.ign] && urls[best[p.ign].file]
      if (url) out.set(p.ign, { url, source: 'fandom', credit: `Leaguepedia: ${best[p.ign].file}` })
    }
    return out
  },
}
