import { isSamePerson } from './identity'
import { getJson, sleep, type Found, type PhotoSource, type PlayerRef } from './types'

type Lang = 'en' | 'ko'
const api = (lang: Lang, params: Record<string, string>) => `https://${lang}.wikipedia.org/w/api.php?${new URLSearchParams({ format: 'json', ...params })}`

async function search(lang: Lang, term: string, p: PlayerRef): Promise<{ url: string; file: string } | null> {
  const r = await getJson(api(lang, {
    action: 'query', generator: 'search', gsrsearch: term, gsrlimit: '6',
    prop: 'pageimages|extracts', piprop: 'original|name', exintro: '1', explaintext: '1', exlimit: 'max',
  }))
  const pages: any[] = Object.values(r.query?.pages ?? {})
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  for (const page of pages) {
    if (!page.original?.source) continue
    if (isSamePerson(page.title ?? '', page.extract ?? '', p)) return { url: page.original.source, file: page.pageimage }
  }
  return null
}

async function credit(lang: Lang, file: string): Promise<string> {
  try {
    const r = await getJson(api(lang, { action: 'query', titles: `File:${file}`, prop: 'imageinfo', iiprop: 'extmetadata' }))
    const m = (Object.values<any>(r.query?.pages ?? {})[0]?.imageinfo?.[0]?.extmetadata) ?? {}
    const strip = (s?: string) => (s ?? '').replace(/<[^>]+>/g, '').trim()
    return [`Wikimedia: ${file}`, strip(m.Artist?.value), strip(m.LicenseShortName?.value)].filter(Boolean).join(' | ')
  } catch { return `Wikimedia: ${file}` }
}

export const wikimedia: PhotoSource = {
  name: 'wikimedia',
  async find(players) {
    const out = new Map<string, Found>()
    for (const p of players) {
      try {
        let hit = await search('en', `${p.ign} League of Legends`, p)
        let lang: Lang = 'en'
        if (!hit && p.realName) { hit = await search('ko', `${p.realName} 프로게이머`, p); lang = 'ko' }
        if (hit) out.set(p.ign, { url: hit.url, source: 'wikimedia', credit: await credit(lang, hit.file) })
      } catch (e) {
        console.log(`  wikimedia: ${p.ign}: ${(e as Error).message}`)
      }
      await sleep(250)
    }
    return out
  },
}
