import assert from 'node:assert/strict'
import { test } from 'node:test'
import { artFor } from '../src/art.ts'
import { CARDS } from '../src/engine/rules.ts'

test('a card always gets the same picture', () => {
  assert.deepEqual(artFor('Hela'), artFor('Hela'))
})

test('every card gets a picture that can be drawn, and no two match', () => {
  const names = Object.keys(CARDS)
  const seen = new Set(names.map((name) => {
    const art = artFor(name)
    assert.match(art.shapes, /^M/)
    assert.doesNotMatch(art.shapes, /NaN|undefined|Infinity/)
    return JSON.stringify(art)
  }))
  assert.equal(seen.size, names.length)
})
