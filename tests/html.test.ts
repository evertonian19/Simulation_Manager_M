import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { CHAMPIONS } from '../src/data'

// Browsers auto-translated the Korean UI as if it were English ("릴리아" -> "지연"), so the page must declare Korean and opt out of translation.
describe('page language', () => {
  const html = readFileSync('index.html', 'utf8')
  it('declares Korean and disables browser translation', () => {
    expect(html).toMatch(/<html[^>]*lang="ko"/)
    expect(html).toMatch(/<html[^>]*translate="no"/)
    expect(html).toContain('<meta name="google" content="notranslate"')
  })
  it('champion names are Hangul', () => {
    for (const c of CHAMPIONS) expect(c.name, c.id).toMatch(/^[가-힣0-9 ]+$/)
  })
})
