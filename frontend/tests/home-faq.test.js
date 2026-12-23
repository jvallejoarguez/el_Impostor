import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { HOME_FAQ } from '../src/homeFaq.js'
import { maxImpostors } from '../src/localGame.js'
import words from '../../worker/src/words.json'

const answers = HOME_FAQ.map(([, answer]) => answer).join(' ')

describe('home FAQ', () => {
  it('keeps the slot that receives the crawlable copy', () => {
    expect(readFileSync(new URL('../index.html', import.meta.url), 'utf8')).toContain('<!-- home-faq -->')
  })
  it('states the real impostor limits', () => {
    expect(answers).toContain('dos impostores a partir de 5 jugadores y tres a partir de 7')
    expect([4, 5, 6, 7].map(maxImpostors)).toEqual([1, 2, 2, 3])
  })
  it('states the real word and category counts', () => {
    expect(answers).toContain(`${words.length} palabras con pista en ${new Set(words.map(w => w.category)).size} categorías`)
  })
})
