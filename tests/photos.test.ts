import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { saveAvatar, AVATAR } from '../scripts/photos/crop'
import { isSamePerson } from '../scripts/photos/identity'
import { runPipeline } from '../scripts/photos/index'
import { isAllowedImage, type Found, type PhotoSource } from '../scripts/photos/types'

const LOL = 'Lee Sang-hyeok, known as Faker, is a South Korean professional League of Legends player.'

describe('identity check', () => {
  it('accepts the right person', () => {
    expect(isSamePerson('Faker (gamer)', LOL, { ign: 'Faker' })).toBe(true)
    expect(isSamePerson('Gumayusi', 'Lee Min-hyeong is a League of Legends player', { ign: 'Gumayusi' })).toBe(true)
    expect(isSamePerson('이상혁', '이상혁은 리그 오브 레전드 프로게이머다', { ign: 'Faker', realName: '이상혁' })).toBe(true)
  })
  it('rejects wrong pages', () => {
    expect(isSamePerson('Anchovy', 'The anchovy is a small fish.', { ign: 'Chovy' })).toBe(false)
    expect(isSamePerson('Faker', 'Faker is a surname of a British politician.', { ign: 'Faker' })).toBe(false) // no League of Legends mention
    expect(isSamePerson('Keria Roth', LOL, { ign: 'Keria' })).toBe(false) // different title
  })
})

describe('file signature', () => {
  it('allows only jpeg/png/webp', async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fff' } }).png().toBuffer()
    const jpg = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fff' } }).jpeg().toBuffer()
    expect(isAllowedImage(png)).toBe(true)
    expect(isAllowedImage(jpg)).toBe(true)
    expect(isAllowedImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe(false)
    expect(isAllowedImage(Buffer.from('GIF89a......................'))).toBe(false)
    expect(isAllowedImage(Buffer.from('<html>blocked</html>'))).toBe(false)
  })
})

describe('pipeline order', () => {
  const src = (name: Found['source'], has: string[], calls: string[][]): PhotoSource => ({
    name, async find(ps) { calls.push(ps.map((p) => p.ign)); return new Map(ps.filter((p) => has.includes(p.ign)).map((p) => [p.ign, { url: `${name}://${p.ign}`, source: name }])) },
  })
  it('first source wins and later sources only see the rest', async () => {
    const calls: string[][] = []
    const saved: string[] = []
    const r = await runPipeline([{ ign: 'A' }, { ign: 'B' }, { ign: 'C' }], [src('lolesports', ['A'], calls), src('fandom', ['A', 'B'], calls), src('wikimedia', ['C'], calls)], {
      log: () => {}, save: async (f, ign) => { saved.push(`${ign}<-${f.source}`) },
    })
    expect(saved).toEqual(['A<-lolesports', 'B<-fandom', 'C<-wikimedia'])
    expect(calls).toEqual([['A', 'B', 'C'], ['B', 'C'], ['C']])
    expect(r.missing).toEqual([])
  })
  it('a failing source is reported and skipped, a failed download falls through to the next source', async () => {
    const boom: PhotoSource = { name: 'lolesports', async find() { throw new Error('403') } }
    const calls: string[][] = []
    const r = await runPipeline([{ ign: 'A' }, { ign: 'B' }], [boom, src('fandom', ['A', 'B'], calls), src('wikimedia', ['A'], calls)], {
      log: () => {}, save: async (f, ign) => { if (f.source === 'fandom' && ign === 'A') throw new Error('bad image') },
    })
    expect(r.failedSources).toEqual(['lolesports'])
    expect(r.got.A.source).toBe('wikimedia')
    expect(r.got.B.source).toBe('fandom')
    expect(r.missing).toEqual([])
  })
})

describe('crop', () => {
  it('writes a 320x320 avatar and a size-limited original from a wide image', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lckphoto-'))
    try {
      const wide = await sharp({ create: { width: 1600, height: 900, channels: 3, background: { r: 120, g: 160, b: 200 } } })
        .composite([{ input: await sharp({ create: { width: 260, height: 320, channels: 3, background: { r: 224, g: 172, b: 140 } } }).png().toBuffer(), left: 1100, top: 120 }]).jpeg().toBuffer()
      const out = await saveAvatar(wide, 'TestPlayer', dir)
      const a = await sharp(readFileSync(out.avatar)).metadata()
      expect([a.width, a.height]).toEqual([AVATAR, AVATAR])
      const o = await sharp(readFileSync(out.original)).metadata()
      expect(Math.max(o.width!, o.height!)).toBeLessThanOrEqual(900)
      await expect(saveAvatar(Buffer.from('not an image at all, just text'), 'bad', dir)).rejects.toThrow()
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
