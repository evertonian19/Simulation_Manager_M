// Draws the walk mask (and optional routes) over the minimap so wall problems can be seen: npx tsx scripts/nav-debug.ts <map11.png> <out.png>
import sharp from 'sharp'
import { WALK_N, WALK_ROWS } from '../src/engine/walkMask'
import { BASE, CAMPS, OBJ_POS, route, type XY } from '../src/engine/mapGeo'

const S = 1024, k = S / WALK_N
const rects = WALK_ROWS.flatMap((r, y) => [...r].map((c, x) => (c === '0' ? `<rect x="${x * k}" y="${y * k}" width="${k}" height="${k}" fill="rgba(255,0,0,0.35)"/>` : ''))).join('')
const pts: XY[] = [BASE.blue, BASE.red, OBJ_POS.dragon, OBJ_POS.baron, ...CAMPS.map((c) => c.pos)]
const lines = pts.slice(0, 4).flatMap((a) => pts.map((b) => `<polyline fill="none" stroke="yellow" stroke-width="2" points="${[a, ...route(a, b)].map((p) => `${p[0] * S},${p[1] * S}`).join(' ')}"/>`)).join('')
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${rects}${lines}</svg>`
const base = await sharp(process.argv[2]).resize(S, S).toBuffer()
await sharp(base).composite([{ input: Buffer.from(svg) }]).toFile(process.argv[3])
