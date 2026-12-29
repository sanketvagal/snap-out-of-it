import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { ends, judge, legalPlays, score } from '../src/engine/solver.ts'

const load = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const file = process.env.CASES ?? './cases.json'

test('plays random turns exactly like the Python engine', () => {
  const cases = load(file)
  for (const [i, c] of cases.entries()) {
    const mine = ends(c.turn, c.plays, c.reply)
    assert.equal(mine.length, c.ends.length, `case ${i}: number of outcomes`)
    mine.forEach(([p, totals], k) => {
      assert.ok(Math.abs(p - c.ends[k][0]) < 1e-9, `case ${i}: probability`)
      totals.flat().forEach((v, j) => assert.ok(Math.abs(v - c.ends[k][1].flat()[j]) < 1e-9,
        `case ${i}, outcome ${k}: ${JSON.stringify(totals)} should be ${JSON.stringify(c.ends[k][1])}`))
    })
    assert.equal(legalPlays(c.turn).length, c.legal, `case ${i}: legal plays`)
  }
  console.log(`${cases.length} turns match`)
})

test('the lost turn', { skip: !existsSync(new URL('../src/data/match4.json', import.meta.url)) }, () => {
  const m = load('../src/data/match4.json')
  assert.equal(judge(m.turn, m.played, m.reply)[0], 0)
  const start = performance.now()
  const ranked = score(m.turn, legalPlays(m.turn), m.beliefs)
  console.log(`${ranked.length} placements in ${Math.round(performance.now() - start)} ms on one thread, best ${(ranked[0].chance * 100).toFixed(1)}% ${JSON.stringify(ranked[0].plays)}`)
  assert.equal(judge(m.turn, ranked[0].plays, m.reply)[0], 1)
})
