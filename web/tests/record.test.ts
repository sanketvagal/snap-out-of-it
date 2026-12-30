import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { resolve } from '../src/engine/game.ts'
import { Chance, outcomes } from '../src/engine/luck.ts'
import { record } from '../src/engine/record.ts'
import { ME, OPP } from '../src/engine/types.ts'
import { boardAt, timing, winnerOf } from '../src/reveal.ts'

const load = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url)).toString())
const board = (game: ReturnType<typeof resolve>) =>
  game.board.map((side) => side.map((here) => here.map((u) => [u.name, u.power, u.revealed, u.text])))

test('recording a turn never changes how it ends', () => {
  for (const [i, c] of load('./cases.json').turns.entries()) {
    const plain = outcomes((chance) => { const g = resolve(c.turn, c.plays, c.reply, chance); return [g.totals(), board(g)] }, 40)
    const recorded = outcomes((chance) => {
      const { game, steps } = record(c.turn, c.plays, c.reply, chance)
      assert.deepEqual(steps.at(-1)!.totals, game.totals(), `case ${i}: last step`)
      return [game.totals(), board(game)]
    }, 40)
    assert.deepEqual(recorded, plain, `case ${i}`)
  }
})

test('the lost turn has a step for each card', () => {
  const m = load('../src/data/match4.json')
  const { steps } = record(m.turn, m.played, m.reply, new Chance())
  assert.equal(steps[0].kind, 'start')
  assert.equal(steps.at(-1)!.kind, 'end')
  const revealed = steps.filter((s) => s.kind === 'reveal')
  assert.equal(revealed.length, m.played.length + m.reply.cards.length)

  const down = steps[0].board.flatMap((loc) => [...loc[ME], ...loc[OPP]]).filter((c) => c.power === null)
  assert.deepEqual(down.map((c) => c.id).sort(), revealed.map((s) => s.card).sort(), 'played cards start face down')
  const modok = down.find((c) => c.name === 'M.O.D.O.K.')!
  const step = revealed.find((s) => s.card === modok.id)!
  assert.ok(step.board[1][OPP].some((c) => c.id === modok.id && c.power !== null), 'M.O.D.O.K. is face up in the middle')
})

test('a card that leaves the board when it is revealed still has a name', () => {
  let left = 0
  for (const c of load('./cases.json').turns)
    for (const step of record(c.turn, c.plays, c.reply, new Chance()).steps) {
      assert.equal(step.name !== null, step.kind === 'reveal')
      if (step.kind === 'reveal' && !step.board.flat(2).some((card) => card.id === step.card)) left++
    }
  assert.ok(left > 0, 'the cases should include some')
})

test('the reveal marks what changed at each step', () => {
  const m = load('../src/data/match4.json')
  const { steps } = record(m.turn, m.played, m.reply, new Chance())
  steps.forEach((step, at) => {
    const cards = boardAt(steps, at).flatMap((spot) => spot.cards.flat())
    const flipped = cards.filter((c) => c.mark === 'flip')
    assert.ok(flipped.length <= 1)
    if (flipped.length) assert.equal(flipped[0].id, step.card)
    if (at === 0) assert.ok(cards.every((c) => !c.mark))
  })
  const modok = steps.findIndex((s) => s.kind === 'reveal' && s.board[1][OPP].some((c) => c.id === s.card))
  const morbius = boardAt(steps, modok).flatMap((spot) => spot.cards[OPP]).find((c) => c.name === 'Morbius')!
  assert.equal(morbius.mark, 'up', 'Morbius grows when M.O.D.O.K. discards')
})

test('a reveal takes less than 6 seconds, however many cards there are', () => {
  for (let steps = 2; steps < 20; steps++) assert.ok(timing(steps).reduce((a, b) => a + b) < 6000)
})

test('locations with odd rules count for the right side', () => {
  assert.equal(winnerOf([5, 3], 'Ruins'), 1)
  assert.equal(winnerOf([5, 3], 'Bar With No Name'), -1)
  assert.equal(winnerOf([5, 3], 'Cancun'), 0)
})
