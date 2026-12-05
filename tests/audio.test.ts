import { describe, expect, it } from 'vitest'
import { banLayers, pickLayers, SFX_FILE } from '../src/audio/audio'
import { CS_FILES } from '../scripts/fetch-audio'

// Expected values are the League client's own tables (rcp-fe-lol-champ-select, processDraftMusicChange); the last entry for a layer wins.
const key = (file: string) => { const m = file.replace('music-cs-draft-', '').match(/^(\w+)-(base|intensity)-layer-(\d+)$/)!; return m[2] === 'base' ? `${m[1]}-base` : `${m[1]}-intensity${m[3]}` }
const lv = (l: { file: string; vol: number }[]) => Object.fromEntries(l.map((x) => [key(x.file), x.vol]))
describe('draft music layers match the client', () => {
  it('ban phase', () => {
    expect(lv(banLayers(0))).toEqual({ 'ban-base': 0.37 })
    expect(lv(banLayers(1))).toEqual({ 'ban-base': 0.37, 'ban-intensity01': 0.185 })
    expect(lv(banLayers(2))).toMatchObject({ 'ban-intensity01': 0.2775, 'ban-intensity02': 0.185 })
    expect(lv(banLayers(3))).toMatchObject({ 'ban-intensity01': 0.37, 'ban-intensity02': 0.2775 })
    expect(lv(banLayers(4))).toMatchObject({ 'ban-intensity01': 0.37, 'ban-intensity02': 0.37 })
    expect(banLayers(0)[0].delay).toBe(1578)
  })
  it('pick phase', () => {
    const p = (n: number) => lv(pickLayers(n))
    expect(p(0)).toEqual({ 'pick-base': 0.37 })
    expect(p(1)).toMatchObject({ 'pick-intensity01': 0.185 })
    expect(p(2)).toMatchObject({ 'pick-intensity01': 0.185, 'pick-intensity02': 0.185 })
    expect(p(4)).toMatchObject({ 'pick-intensity01': 0.2775, 'pick-intensity02': 0.2775, 'pick-intensity03': 0.185 })
    expect(p(6)).toMatchObject({ 'pick-intensity01': 0.37, 'pick-intensity02': 0.37, 'pick-intensity03': 0.2775, 'pick-intensity04': 0.185 })
    expect(p(8)).toMatchObject({ 'pick-intensity03': 0.37, 'pick-intensity04': 0.37 })
  })
  it('every referenced sound is in the download list', () => {
    const wanted = new Set(CS_FILES)
    for (const f of Object.values(SFX_FILE)) expect(wanted.has(f), f).toBe(true)
    for (const l of [...banLayers(4), ...pickLayers(10)]) expect(wanted.has(l.file), l.file).toBe(true)
  })
})
