import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { Luck } from '../src/engine/luck.ts'
import { respond } from '../src/engine/opponent.ts'
import { Predictor } from '../src/engine/predictor.ts'
import { ends, judge, legalPlays, score } from '../src/engine/solver.ts'

const read = (path: string) => readFileSync(new URL(path, import.meta.url))
const load = (path: string) => JSON.parse(read(path).toString())
const cases = load(process.env.CASES ?? './cases.json')

test('plays random turns exactly like the Python engine', () => {
  for (const [i, c] of cases.turns.entries()) {
    const mine = ends(c.turn, c.plays, c.reply, 40)
    assert.equal(mine.length, c.ends.length, `case ${i}: number of outcomes`)
    mine.forEach(([p, totals], k) => {
      assert.ok(Math.abs(p - c.ends[k][0]) < 1e-9, `case ${i}: probability`)
      totals.flat().forEach((v, j) => assert.ok(Math.abs(v - c.ends[k][1].flat()[j]) < 1e-9,
        `case ${i}, outcome ${k}: ${JSON.stringify(totals)} should be ${JSON.stringify(c.ends[k][1])}`))
    })
    assert.equal(legalPlays(c.turn).length, c.legal, `case ${i}: legal plays`)
  }
  console.log(`${cases.turns.length} turns match`)
})

test('the opponent answers exactly like the Python one', () => {
  for (const [i, c] of cases.replies.entries())
    assert.deepEqual(respond(c.turn, c.hand, c.energy, new Luck(c.seed)), c.reply, `case ${i}`)
  console.log(`${cases.replies.length} replies match`)
})

const file = gunzipSync(read('../public/decks.bin'))
const predictor = new Predictor(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer)

test('predicts the same cards as the Python model', () => {
  let worst = 0
  for (const { shown, top } of load('./predictor.json')) {
    const mine = new Map(predictor.predict(shown))
    for (const [name, chance] of Object.entries(top)) worst = Math.max(worst, Math.abs(mine.get(name)! - (chance as number)))
  }
  console.log(`${predictor.count} decks, largest difference ${(worst * 100).toFixed(2)} points`)
  assert.ok(worst < 0.02)
})

test('deals hands that match its predictions', () => {
  const shown = ['Wong', 'Mystique', 'Morbius']
  const hands = predictor.hands(shown, 9, 4000, new Luck(1))
  for (const hand of hands) {
    assert.equal(new Set(hand.map(([name]) => name)).size, 9)
    assert.ok(!hand.some(([name]) => shown.includes(name)))
  }
  for (const [name, chance] of predictor.predict(shown).slice(0, 15)) {
    const dealt = hands.filter((hand) => hand.some(([n]) => n === name)).length / hands.length
    assert.ok(Math.abs(dealt - chance) < 0.05, `${name}: dealt ${dealt}, predicted ${chance}`)
  }
})

test('the lost turn', () => {
  const m = load('../src/data/match4.json')
  assert.equal(judge(m.turn, m.played, m.reply)[0], 0)
  const start = performance.now()
  const ranked = score(m.turn, legalPlays(m.turn), m.beliefs)
  console.log(`${ranked.length} placements in ${Math.round(performance.now() - start)} ms on one thread, best ${(ranked[0].chance * 100).toFixed(1)}% ${JSON.stringify(ranked[0].plays)}`)
  assert.equal(judge(m.turn, ranked[0].plays, m.reply)[0], 1)
})
