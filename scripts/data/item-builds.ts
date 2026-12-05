// npm run sync-builds — standard item builds per champion from lol.ps (public champion pages, robots.txt allows /champ/) and item data from Data Dragon.
// Writes src/data/builds.json and src/data/items.json. lol.ps publishes one lane per champion (its most played), so builds are stored for that lane only.
import { readFileSync, writeFileSync } from 'node:fs'
import { TEMPLATE_IDS } from '../../src/engine/itemTemplates'
import { cached } from './util'
import { sleep } from '../photos/types'

const UA = 'lck-manager-research'
const LANE = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'] as const
interface Parsed { lane: (typeof LANE)[number]; core: number[]; boots: number; slots: Record<string, number[]>; count: number }

const list = (s: string | undefined) => (s ? (JSON.parse(`[${s}]`) as number[]) : [])
export function parseBuild(html: string): Parsed | null {
  const m = html.match(/coreItemIdList:\[([\d,]*)\]/)
  if (!m || m.index === undefined) return null
  const core = list(m[1])
  if (!core.length) return null
  const before = html.slice(Math.max(0, m.index - 4000), m.index)
  const lane = [...before.matchAll(/laneId:(\d)/g)].pop()?.[1] ?? html.match(/laneId:(\d)/)?.[1]
  const after = html.slice(m.index, m.index + 1500)
  const boots = Number(after.match(/shoesId:(\d+)/)?.[1] ?? 0)
  const slots: Record<string, number[]> = {}
  for (const n of [1, 2, 3, 4, 5, 6]) { const a = list(after.match(new RegExp(`item_${n}coreList:\\[([\\d,]*)\\]`))?.[1]); if (a.length) slots[n] = a }
  const count = Number(after.match(/count:(\d+)/)?.[1] ?? 0)
  if (lane === undefined) return null
  return { lane: LANE[+lane], core, boots, slots, count }
}

async function main() {
  const champs = JSON.parse(readFileSync('src/data/champions.json', 'utf8')) as { version: string; champions: { id: string; name: string }[] }
  const dd = await (await fetch(`https://ddragon.leagueoflegends.com/cdn/${champs.version}/data/ko_KR/champion.json`)).json() as { data: Record<string, { key: string }> }
  const out: Record<string, Parsed> = {}
  const missing: string[] = []
  for (const c of champs.champions) {
    const key = dd.data[c.id]?.key
    if (!key) { missing.push(c.id); continue }
    const p = await cached(`lol.ps|champ|${key}|v1`, async () => {
      await sleep(1500)
      const res = await fetch(`https://lol.ps/champ/${key}`, { headers: { 'user-agent': UA } })
      return res.ok ? parseBuild(await res.text()) : null
    })
    if (p) out[c.id] = p; else missing.push(c.id)
    process.stdout.write(p ? '.' : 'x')
  }
  console.log(`\nbuilds ${Object.keys(out).length}/${champs.champions.length}; missing: ${missing.join(', ')}`)

  // item data (names in Korean, total cost, components)
  const item = await (await fetch(`https://ddragon.leagueoflegends.com/cdn/${champs.version}/data/ko_KR/item.json`)).json() as { data: Record<string, { name: string; gold: { total: number }; from?: string[]; tags?: string[] }> }
  const ids = new Set<number>(TEMPLATE_IDS)
  for (const b of Object.values(out)) { b.core.forEach((i) => ids.add(i)); if (b.boots) ids.add(b.boots); Object.values(b.slots).flat().forEach((i) => ids.add(i)) }
  const items: Record<number, { name: string; cost: number; from?: number[]; boots?: boolean }> = {}
  const add = (id: number, depth: number) => {
    const d = item.data[String(id)]
    if (!d || items[id]) return
    const from = (d.from ?? []).map(Number)
    items[id] = { name: d.name, cost: d.gold.total, ...(from.length ? { from } : {}), ...(d.tags?.includes('Boots') ? { boots: true } : {}) }
    if (depth < 1) from.forEach((f) => add(f, depth + 1)) // components, for the "saving up" icon
  }
  for (const id of ids) add(id, 0)
  const unknown = [...ids].filter((i) => !items[i])
  if (unknown.length) console.log('items not in Data Dragon', champs.version, unknown.join(', '))
  writeFileSync('src/data/builds.json', JSON.stringify({ version: champs.version, source: 'lol.ps', champions: out }, null, 1))
  writeFileSync('src/data/items.json', JSON.stringify({ version: champs.version, items }, null, 1))
  console.log(`items ${Object.keys(items).length}`)
}
if (process.argv[1]?.endsWith('item-builds.ts')) main().catch((e) => { console.error(e); process.exit(1) })
