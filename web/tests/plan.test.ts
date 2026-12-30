import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { isLegal, legalPlays } from '../src/engine/solver.ts'
import { ME, OPP } from '../src/engine/types.ts'
import { play } from '../src/live.ts'
import { confirm, edit, handLeft, place, takeBack, type Plan } from '../src/plan.ts'
import { EMPTY, toTurn } from '../src/setup.ts'
import { energyLeft } from '../src/view.ts'

const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url)).toString())
const start = (...hand: string[]): Plan =>
  ({ setup: { ...EMPTY, hand: hand.map((name) => ({ name, cost: null })) }, plays: [], advice: false })
const names = (plan: Plan) => handLeft(plan.setup, plan.plays).map((c) => c.name)

test('checks one play the same way as the list of legal plays', () => {
  for (const [i, { turn }] of cases.turns.entries()) {
    const legal = new Set(legalPlays(turn).map((p) => JSON.stringify(p)))
    for (const text of [...legal].slice(0, 40)) {
      const plays = JSON.parse(text)
      assert.ok(isLegal(turn, plays), `case ${i}: ${text}`)
      for (const name of turn.hand)
        for (const loc of [0, 1, 2]) {
          const next = [...plays, [name, loc]]
          assert.equal(isLegal(turn, next), legal.has(JSON.stringify(next)), `case ${i}: ${JSON.stringify(next)}`)
        }
    }
  }
})

test('cards I put down use Energy until there is not enough', () => {
  const one = place(start('Dracula', 'Blade', 'Hela'), 'Dracula', 1)!
  assert.equal(energyLeft(toTurn(one.setup), one.plays), 2)
  assert.deepEqual(names(one), ['Blade', 'Hela'])
  assert.equal(place(one, 'Hela', 0), null)
  const two = place(one, 'Blade', 0)!
  assert.equal(energyLeft(toTurn(two.setup), two.plays), 1)
  assert.equal(two.setup.board[ME].flat().length, 0, 'nothing is on the board until I confirm')
})

test('a card can be moved or taken back until it is confirmed', () => {
  const placed = place(place(start('Dracula', 'Blade'), 'Dracula', 1)!, 'Blade', 0)!
  assert.deepEqual(place(placed, 'Dracula', 2, 1)!.plays, [['Dracula', 2], ['Blade', 0]])
  const back = takeBack(placed, 1)
  assert.deepEqual(back.plays, [['Blade', 0]])
  assert.deepEqual(names(back), ['Dracula'])
  const done = confirm(placed)
  assert.deepEqual(done.setup.board[ME].map((loc) => loc.map((c) => c.name)), [['Blade'], ['Dracula'], []])
  assert.deepEqual([done.setup.hand, done.plays], [[], []])
  assert.equal(done.setup.last[ME], 'Blade')
})

test('changing the match keeps my cards down but drops the solver’s', () => {
  const placed = place(start('Dracula', 'Blade'), 'Dracula', 1)!
  const theirs = (plan: Plan) => edit(plan, (s) => play(s, OPP, 1, 'Wong'))
  assert.deepEqual(theirs(placed).plays, placed.plays)
  assert.deepEqual(theirs({ ...placed, advice: true }).plays, [])
  assert.deepEqual(edit(placed, (s) => ({ ...s, energy: 3 })).plays, [], 'no longer enough Energy')
})

test('a card played straight from the deck is drawn first, and still costs Energy', () => {
  const next = place(start('Blade'), 'Dracula', 1)!
  assert.deepEqual(names(next), ['Blade'])
  assert.equal(energyLeft(toTurn(next.setup), next.plays), 2)
  assert.equal(place(next, 'Hela', 1), null)
})

test('two copies of a card are played one at a time', () => {
  const one = place(start('Blade', 'Blade'), 'Blade', 0)!
  assert.deepEqual(names(one), ['Blade'])
  assert.equal(place(one, 'Blade', 1)!.plays.length, 2)
})
