/** What cards do when they reveal, for either player. A port of coach/effects.py. */
import type { Game, Unit } from './game.ts'
import type { Held, Side } from './types.ts'
import { ME, OPP } from './types.ts'

type Effect = (game: Game, side: Side, loc: number, unit: Unit) => void

const foe = (side: Side) => (1 - side) as Side

const allies = (game: Game, side: Side, loc: number, unit: Unit) => game.seen(side, loc).filter((u) => u !== unit)
const others = (loc: number) => [0, 1, 2].filter((l) => l !== loc)

/** The weakest revealed card here by shown Power. */
function lowest(game: Game, picker: Side, side: Side, loc: number, skip?: Unit): Unit | null {
  const here = game.shown(side, loc).filter(([u]) => u !== skip)
  if (!here.length) return null
  const low = Math.min(...here.map(([, p]) => p))
  return game.pick(picker, here.filter(([, p]) => p === low).map(([u]) => u))
}

const addElsewhere = (name: string, power: number, copies = 1): Effect => (game, side, loc) => {
  for (const to of others(loc)) for (let i = 0; i < copies; i++) game.add(side, to, name, power)
}

/** Discards the card that scores highest, picking at random between equals. */
const discardTop = (value: (game: Game, side: Side, card: Held) => number): Effect => (game, side) => {
  const scores = game.hands[side].map((card) => value(game, side, card))
  const top = Math.max(...scores)
  if (scores.length) game.discard(side, game.pick(side, scores.flatMap((v, i) => (v === top ? [i] : []))))
}

const indexes = (list: unknown[]) => [...list.keys()]

function bringBack(game: Game, side: Side, index: number, to: number, power?: number) {
  if (!game.room(side, to)) return
  const [[name, cost, own]] = game.piles[side].splice(index, 1)
  game.add(side, to, name, power ?? own, cost)
}

/** Returns the Power of each ally destroyed here. */
function eat(game: Game, side: Side, loc: number, unit: Unit): number[] {
  return allies(game, side, loc, unit).flatMap((ally) => {
    game.destroy(side, loc, ally)
    return game.board[side][loc].includes(ally) ? [] : [ally.power]
  })
}

function switchSides(game: Game, side: Side, loc: number, unit: Unit) {
  if (!game.room(foe(side), loc)) return
  const here = game.board[side][loc]
  here.splice(here.indexOf(unit), 1)
  game.board[foe(side)][loc].push(unit)
}

export const ON_REVEAL: Record<string, Effect | undefined> = {
  // --- Power ---
  'Black Panther': (_, __, ___, unit) => { unit.power *= 2 },
  Spectrum: (game, side) => { for (const [, u] of game.everyone(side)) if (game.isOngoing(u)) u.power += 2 },
  'Silver Surfer': (game, side, _, unit) => { for (const [, u] of game.everyone(side)) if (u !== unit && u.cost === 3) u.power += 2 },
  Ironheart: (game, side, _, unit) => {
    const team = game.everyone(side).map(([, u]) => u).filter((u) => u !== unit)
    for (const ally of game.pickSome(side, team, 2)) ally.power += 3
  },
  Hazmat: (game, _side, _, unit) => {
    for (const [, u] of [...game.everyone(ME), ...game.everyone(OPP)]) if (u !== unit) u.power--
  },
  Wolfsbane: (game, side, loc, unit) => { unit.power += 2 * allies(game, side, loc, unit).length },
  Gilgamesh: (game, side, _, unit) => { unit.power += game.everyone(side).filter(([, u]) => u !== unit && u.power > u.base).length },
  Taskmaster: (game, side, _, unit) => { if (game.last[side]) unit.power = game.last[side].power },
  'Shadow King': (game, _side, loc) => { for (const u of [...game.seen(ME, loc), ...game.seen(OPP, loc)]) u.power = u.base },

  // --- adding cards ---
  'Doctor Doom': addElsewhere('DoomBot', 5),
  Ultron: addElsewhere('Drone', 2, 4),
  'White Tiger': (game, side, loc) => {
    const spots = game.elsewhere(side, loc)
    if (spots.length) game.add(side, game.pick(side, spots), 'Tiger', 10)
  },
  Brood: (game, side, loc, unit) => { for (let i = 0; i < 2; i++) game.add(side, loc, 'Broodling', unit.power) },
  'Mister Sinister': (game, side, loc, unit) => game.add(side, loc, 'Sinister Clone', unit.power),
  'Arnim Zola': (game, side, loc, unit) => {
    const team = allies(game, side, loc, unit)
    if (!team.length) return
    const ally = game.pick(side, team)
    game.destroy(side, loc, ally)
    if (!game.board[side][loc].includes(ally)) for (const to of others(loc)) game.add(side, to, ally.name, ally.power, ally.cost, ally.text)
  },
  'Anti-Polar Magneto': (game, side, loc) => {
    const hand = game.hands[side]
    for (const to of others(loc)) {
      const options = indexes(hand).filter((i) => hand[i][1] === 3 || hand[i][1] === 4)
      if (!options.length || !game.room(side, to)) continue
      const [[name, cost, power]] = hand.splice(game.pick(side, options), 1)
      game.add(side, to, name, power, cost)
    }
  },

  // --- discarding and bringing back ---
  'M.O.D.O.K.': (game, side) => { for (let left = game.hands[side].length; left > 0; left--) game.discard(side, 0) },
  Blade: (game, side) => { if (game.hands[side].length) game.discard(side, game.hands[side].length - 1) },
  'Lady Sif': discardTop((game, side, card) => game.cost(side, card)),
  'Sword Master': discardTop((_, __, card) => card[2]),
  'Colleen Wing': discardTop((game, side, card) => -game.cost(side, card)),
  'Corvus Glaive': (game, side) => {
    for (const i of game.pickSome(side, indexes(game.hands[side]), 2).sort((a, b) => b - a)) game.discard(side, i)
  },
  Gambit: (game, side) => {
    const enemies = game.everyone(foe(side)), hand = game.hands[side]
    if (hand.length && game.discard(side, game.pick(side, indexes(hand))) && enemies.length)
      game.destroy(foe(side), ...game.pick(side, enemies))
  },
  'Ghost Rider': (game, side, loc) => {
    const pile = game.piles[side]
    if (pile.length && game.room(side, loc)) bringBack(game, side, game.pick(side, indexes(pile)), loc)
  },
  Khonshu: (game, side, loc) => {
    const spots = game.elsewhere(side, loc), pile = game.piles[side]
    if (pile.length && spots.length) bringBack(game, side, game.pick(side, indexes(pile)), game.pick(side, spots), 5)
  },
  Hela: (game, side) => {
    const pile = game.piles[side]
    for (const cost of [...new Set(pile.map((c) => game.cost(side, c)))].sort((a, b) => a - b)) {
      const spots = [0, 1, 2].filter((l) => game.room(side, l))
      if (!spots.length) continue
      const index = game.pick(side, indexes(pile).filter((i) => game.cost(side, pile[i]) === cost))
      bringBack(game, side, index, game.pick(side, spots))
    }
  },

  // --- destroying and moving ---
  'Shang-Chi': (game, side, loc) => {
    const big = game.shown(foe(side), loc).filter(([, power]) => power >= 10)
    if (big.length) game.destroy(foe(side), loc, game.pick(side, big)[0])
  },
  Killmonger: (game, _side) => {
    for (const each of [ME, OPP] as const) for (const [at, u] of game.everyone(each)) if (u.cost === 1) game.destroy(each, at, u)
  },
  Deathlok: (game, side, loc, unit) => void eat(game, side, loc, unit),
  Carnage: (game, side, loc, unit) => { unit.power += 2 * eat(game, side, loc, unit).length },
  Venom: (game, side, loc, unit) => { unit.power += eat(game, side, loc, unit).reduce((a, b) => a + b, 0) },
  Destroyer: (game, side, loc) => { for (const [at, u] of game.everyone(side)) if (at !== loc) game.destroy(side, at, u) },
  Galactus: (game, side, loc) => {
    const totals = game.powers(loc).map((row) => row.reduce((a, b) => a + b, 0))
    if (totals[side] <= totals[1 - side] || game.board[side][loc].length !== 1) return
    for (const at of others(loc)) {
      game.gone.add(at)
      game.board[ME][at] = []
      game.board[OPP][at] = []
    }
  },
  Magneto: (game, side, loc) => {
    for (const [at, enemy] of game.everyone(foe(side))) if (at !== loc && (enemy.cost === 3 || enemy.cost === 4)) game.move(foe(side), at, enemy, loc)
  },
  Aero: (game, side, loc) => { for (const [at, enemy] of game.everyone(foe(side))) if (enemy === game.last[foe(side)] && at !== loc) game.move(foe(side), at, enemy, loc) },
  Stegron: (game, side, loc) => {
    const enemies = game.seen(foe(side), loc)
    if (enemies.length && loc < 2) game.move(foe(side), loc, game.pick(side, enemies), loc + 1)
  },
  Heimdall: (game, side, _, unit) => { for (const at of [1, 2]) for (const ally of game.seen(side, at)) if (ally !== unit) game.move(side, at, ally, at - 1) },
  Hobgoblin: (game, side, loc, unit) => { if (game.board[side][loc].includes(unit)) switchSides(game, side, loc, unit) },
  Viper: (game, side, loc, unit) => {
    const ally = lowest(game, side, side, loc, unit)
    if (ally) switchSides(game, side, loc, ally)
  },

  // --- card text ---
  Enchantress: (game, _side, loc) => { for (const u of [...game.seen(ME, loc), ...game.seen(OPP, loc)]) if (game.isOngoing(u)) u.text = '' },
  Rogue: (game, side, loc, unit) => {
    const enemies = game.seen(foe(side), loc).filter((u) => game.isOngoing(u))
    if (!enemies.length) return
    const enemy = game.pick(side, enemies)
    unit.text = enemy.text
    enemy.text = ''
  },
  'Red Guardian': (game, side, loc) => {
    const enemy = lowest(game, side, foe(side), loc)
    if (enemy) {
      enemy.power -= 2
      enemy.text = ''
    }
  },
  Alioth: (game, side, loc) => { for (const u of game.board[foe(side)][loc]) if (!u.revealed) u.text = '' },
  Mystique: (game, side, _, unit) => { if (game.last[side] && game.isOngoing(game.last[side])) unit.text = game.last[side].text },
  'Absorbing Man': (game, side, loc, unit) => {
    const text = game.last[side]?.text
    if (!text || text === 'Absorbing Man' || !ON_REVEAL[text]) return
    unit.text = text
    ON_REVEAL[text]!(game, side, loc, unit)
  },
  Odin: (game, side, loc, unit) => { for (const ally of allies(game, side, loc, unit)) if (ally.text !== 'Odin') game.trigger(side, loc, ally) },
}
