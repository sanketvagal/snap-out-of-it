import assert from 'node:assert/strict'
import test from 'node:test'
import IDS from '../src/data/ids.json' with { type: 'json' }
import { Luck } from '../src/engine/luck.ts'
import { ACTIVE, CARDS, KNOWN } from '../src/engine/rules.ts'
import { ME, OPP } from '../src/engine/types.ts'
import { destroy, discard, draw, keepUp, move, play, readDeck, whereIs } from '../src/live.ts'
import { current, EMPTY, shownByThem, toTurn, type Setup } from '../src/setup.ts'

const HELA = ['Blade', 'Black Cat', 'Sword Master', 'Lady Sif', 'Hellcow', 'Gambit', 'Ghost Rider', 'Dracula', 'Red Skull', 'The Infinaut', 'Hela', 'Death']
const powers = (s: Setup, side = ME) => { const g = current(s, toTurn(s)); return [0, 1, 2].map((l) => g.powers(l)[side]) }

test('reads a deck copied from the game', () => {
  const code = btoa(JSON.stringify({ Name: 'Hela', Cards: HELA.map((n) => ({ CardDefId: n.replaceAll(' ', '') })) }))
  const lines = HELA.map((n) => `# (${CARDS[n][0]}) ${n}`)
  assert.deepEqual(readDeck([...lines, '#', code, '#', '# To use this deck, copy it to your clipboard.'].join('\n')), { cards: HELA, missing: [] })
  assert.deepEqual(readDeck(code), { cards: HELA, missing: [] })
})

test('reads the ids that differ from the card names', () => {
  const code = btoa(JSON.stringify({ Cards: ['DrDoom', 'MrNegative', 'Terrax'].map((CardDefId) => ({ CardDefId })) }))
  assert.deepEqual(readDeck(code), { cards: ['Doctor Doom', 'Mister Negative', 'Terrax the Tamer'], missing: [] })
  for (const name of Object.values(IDS)) assert.ok(name in CARDS, name)
})

test('reads a typed deck and says what it could not find', () => {
  assert.deepEqual(readDeck('blade\n infinaut \nshang chi, HELA\nBlade\nBlaed\n'), { cards: ['Blade', 'The Infinaut', 'Shang-Chi', 'Hela'], missing: ['Blaed'] })
  const names = Object.keys(CARDS)
  for (let i = 0; i < names.length; i += 12) assert.deepEqual(readDeck(names.slice(i, i + 12).join('\n')), { cards: names.slice(i, i + 12), missing: [] })
  assert.deepEqual(readDeck(''), { cards: [], missing: [] })
})

test('my cards are followed from the deck to wherever they end up', () => {
  let s = draw(draw(draw(EMPTY, 'Blade'), 'Hela'), 'Dracula')
  assert.deepEqual(s.hand.map((c) => c.name), ['Blade', 'Hela', 'Dracula'])
  s = play(s, ME, 1, 'Blade')
  assert.equal(whereIs(s, 'Blade'), 'board')
  assert.equal(s.last[ME], 'Blade')
  s = discard(s, 'Hela')
  assert.equal(whereIs(s, 'Hela'), 'discarded')
  s = destroy(s, ME, 1, 0, 3)
  assert.equal(whereIs(s, 'Blade'), 'destroyed')
  assert.deepEqual([s.destroyed, s.destroyedPower], [1, 3])
  s = draw(draw(s, 'Hela'), 'Dracula') // one comes back, the other was a wrong tap
  assert.deepEqual([s.hand.map((c) => c.name), s.discarded], [['Hela'], []])
})

test('a destroyed card still counts as shown', () => {
  let s = play(play(EMPTY, OPP, 0, 'Wong'), OPP, 0, 'Squirrel')
  s = destroy(destroy(s, OPP, 0, 0, 2), OPP, 0, 0, 1)
  assert.deepEqual(shownByThem(s), ['Wong'])
})

test('typed Power keeps up when bonuses arrive later', () => {
  const typed: Setup = { ...EMPTY, board: [[[{ name: 'Wasp', shown: 5 }], [], []], [[], [], []]] }
  const marvel = keepUp(typed, (s) => play(s, ME, 1, 'Blue Marvel'))
  assert.equal(powers(marvel)[0][0], 6)
  const gone = keepUp(marvel, (s) => destroy(s, ME, 1, 0, 3))
  assert.equal(powers(gone)[0][0], 5)
})

test('a change never touches the hidden Power of the other cards', () => {
  const luck = new Luck(5), cards = [...KNOWN].filter((c) => c in CARDS && c !== 'Cerebro')
  const some = (n: number) => Math.floor(luck.random() * n)
  for (let i = 0; i < 1000; i++) {
    let s: Setup = {
      ...EMPTY, locations: [0, 1, 2].map(() => luck.choice([...ACTIVE])),
      board: [0, 1].map(() => [0, 1, 2].map(() => Array.from({ length: 1 + some(3) }, () => ({ name: luck.choice(cards), shown: null })))),
    }
    const real = toTurn(s)
    for (const card of real.board.flat(2)) card.power = some(20)
    const game = current(s, real)
    s = { ...s, board: s.board.map((side, k) => side.map((loc, l) => loc.map((c, j) => ({ ...c, shown: game.powers(l)[k][j] })))) }
    const change = luck.choice([
      (old: Setup) => play(old, some(2) as 0 | 1, 2, luck.choice(cards)),
      (old: Setup) => move(old, ME, 0, 0, 1),
      (old: Setup) => ({ ...old, locations: [luck.choice([...ACTIVE]), 'Ruins', old.locations[2]] }),
    ])
    const own = (x: Setup) => toTurn(x).board.flat(2).map((c) => `${c.name} ${c.power}`).sort()
    const before = own(s), after = own(keepUp(s, change))
    for (const card of before) assert.ok(after.splice(after.indexOf(card), 1)[0] === card, `${card} changed on ${JSON.stringify(s)}`)
  }
})
