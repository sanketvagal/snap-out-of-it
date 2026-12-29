import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { ACTIVE, CARDS, KNOWN } from '../src/engine/rules.ts'
import { Luck } from '../src/engine/luck.ts'
import { OPP } from '../src/engine/types.ts'
import { current, EMPTY, fromTurn, shownByThem, theirHandOf, toTurn, type Setup } from '../src/setup.ts'

const match = JSON.parse(readFileSync(new URL('../src/data/match4.json', import.meta.url), 'utf8'))

test('typed Power is what the board shows, whatever the bonuses', () => {
  const luck = new Luck(3), places = [...ACTIVE], cards = [...KNOWN].filter((c) => c in CARDS && c !== 'Cerebro') // a few boards with Cerebro have more than one answer
  for (let i = 0; i < 3000; i++) {
    const s: Setup = {
      ...EMPTY,
      locations: [0, 1, 2].map(() => luck.choice(places)),
      board: [0, 1].map(() => [0, 1, 2].map(() => Array.from({ length: Math.floor(luck.random() * 5) }, () => ({
        name: luck.choice(cards), shown: null,
      })))),
    }
    // Give every card a random Power, read the board the way a player would, then type that in.
    const real = toTurn(s)
    for (const card of real.board.flat(2)) card.power = Math.floor(luck.random() * 25) - 2
    const seen = current(s, real)
    s.board.forEach((side, k) => side.forEach((loc, l) => loc.forEach((c, j) => (c.shown = seen.powers(l)[k][j]))))
    const game = current(s, toTurn(s))
    s.board.forEach((side, k) => side.forEach((loc, l) => {
      const got = game.powers(l)[k], want = loc.map((c) => c.shown)
      assert.deepEqual(got, want, `${s.locations[l]}: ${JSON.stringify(s.board)}`)
    }))
  }
})

test("Cerebro's bonus comes back out of typed Power", () => {
  const s: Setup = { ...EMPTY, board: [[[{ name: 'Cerebro', shown: 0 }, { name: 'Hulk', shown: 15 }], [{ name: 'Wasp', shown: 1 }], []], [[], [], []]] }
  assert.deepEqual(toTurn(s).board[0].map((loc) => loc.map((c) => c.power)), [[0, 12], [1], []])
})

test('the lost match survives a trip through the editor', () => {
  const s = fromTurn(match.turn)
  const turn = toTurn(s)
  assert.deepEqual(turn.board.map((side) => side.map((loc) => loc.map((c) => [c.name, c.power, c.text ?? c.name]))),
    match.turn.board.map((side: any) => side.map((loc: any) => loc.map((c: any) => [c.name, c.power, c.text]))))
  assert.deepEqual([...shownByThem(s)].sort(), ['Morbius', 'Mystique', 'Wong'])
  assert.equal(s.board[OPP].flat().length, 7)
  assert.equal(theirHandOf(s), 6)
})

test('costs are typed as the game shows them', () => {
  const s: Setup = { ...EMPTY, locations: ['Elysium', 'Ruins', 'Ruins'], hand: [{ name: 'Hela', cost: 4 }] }
  assert.equal(toTurn(s).handCost.Hela, -1) // Elysium takes off the other 1
})
