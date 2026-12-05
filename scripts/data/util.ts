import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { getJson, sleep, UA } from '../photos/types'

const DIR = '.cache/data'
mkdirSync(DIR, { recursive: true })

/** Disk cache so reruns (and the verify step) don't hit the sites again. Delete .cache/ or pass --refresh to refetch. */
export const REFRESH = process.argv.includes('--refresh')
export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const file = `${DIR}/${createHash('sha1').update(key).digest('hex').slice(0, 16)}.json`
  if (!REFRESH && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).value as T
  const value = await load()
  writeFileSync(file, JSON.stringify({ key, value }))
  return value
}

type Row = Record<string, string>

/** Leaguepedia Cargo query, paged. Every field must be aliased (field=alias) so keys have no spaces. */
export async function cargo(tables: string, fields: string, where: string, opts: { orderBy?: string; groupBy?: string } = {}): Promise<Row[]> {
  return cached(`cargo|${tables}|${fields}|${where}|${opts.orderBy ?? ''}|${opts.groupBy ?? ''}`, async () => {
    const out: Row[] = []
    for (let offset = 0; ; offset += 500) {
      const p = new URLSearchParams({ action: 'cargoquery', format: 'json', tables, fields, where, limit: '500', offset: String(offset) })
      if (opts.orderBy) p.set('order_by', opts.orderBy)
      if (opts.groupBy) p.set('group_by', opts.groupBy)
      const json = await getJson(`https://lol.fandom.com/api.php?${p}`, {}, 8)
      if (json.error) throw new Error(`cargo error: ${json.error.code}: ${String(json.error.info).slice(0, 160)}`)
      const rows: Row[] = (json.cargoquery ?? []).map((r: { title: Row }) => r.title)
      out.push(...rows)
      await sleep(1500)
      if (rows.length < 500) break
    }
    return out
  })
}

export async function getText(url: string, init: RequestInit = {}): Promise<string> {
  const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init.headers ?? {}) } })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.text()
}
