/** What cards do when something happens: destroyed, discarded, moved, a card played, turn over. A port of coach/triggers.py. */
import { leader, UNKNOWN, type Game, type Unit } from './game.ts'
import { HAS_REVEAL } from './rules.ts'
import type { Held, Side } from './types.ts'
import { ME, OPP, SLOTS } from './types.ts'

const MIDDLE = 1
const LOCS = [0, 1, 2]
const foe = (side: Side) => (1 - side) as Side
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
const openSpots = (game: Game, side: Side) => LOCS.filter((l) => game.room(side, l))

type Table<Args extends unknown[]> = Record<string, ((game: Game, side: Side, ...args: Args) => void) | undefined>
export type Here = Table<[loc: number, unit: Unit]>

function regenerate(game: Game, side: Side, name: string, power: number, cost: number | null) {
  const spots = openSpots(game, side)
  if (spots.length) game.add(side, game.pick(side, spots), name, power + (name === 'Wolverine' ? 2 : 0), cost)
}

/** Marrow: 7 separate points, each to a random enemy. Too many ways to play them all out. */
function split(game: Game, side: Side) {
  const enemies = game.everyone(foe(side)).map(([, u]) => u)
  if (enemies.length) for (let i = 0; i < 7; i++) game.boost(game.luck.choice(enemies), -1)
}

/** After the card has left the board. */
export const ON_DESTROY: Here = {
  Wolverine: (game, side, _, unit) => regenerate(game, side, unit.name, unit.power, unit.cost),
  'X-23': (game, side, _, unit) => regenerate(game, side, unit.name, unit.power, unit.cost),
  Deadpool: (game, side, _, unit) => game.take(side, [unit.name, unit.cost ?? 0, unit.power * 2]),
  'Bucky Barnes': (game, side, loc) => game.add(side, loc, 'Winter Soldier', 8, 2),
  Nova: (game, side) => { for (const [, u] of game.everyone(side)) game.boost(u, 1) },
  Nimrod: (game, side, loc, unit) => { for (const to of LOCS) if (to !== loc) game.add(side, to, unit.name, unit.power, unit.cost) },
  Marrow: (game, side) => split(game, side),
  Sabretooth: (game, side, _, unit) => game.take(side, [unit.name, 0, unit.power]),
  Headpool: (game, side, _, unit) => {
    game.take(side, [unit.name, unit.cost ?? 0, unit.power])
    game.boostHand(side, 1)
  },
  'Uncle Ben': (game, side, loc) => game.add(side, loc, 'Spider-Man', 4, 2),
}

const comeBack: Table<[card: Held]>[string] = (game, side, card) => {
  if (openSpots(game, side).length) regenerate(game, side, card[0], card[2], card[1])
  else game.piles[side].push(card)
}

/** After the card has left the hand. */
export const ON_DISCARD: Table<[card: Held]> = {
  Apocalypse: (game, side, [name, cost, power]) => game.take(side, [name, cost, power + 4]),
  'Weapon H': (game, side, [name, cost, power]) => game.take(side, [name, Math.max(cost - 2, 0), power]),
  'Proxima Midnight': (game, side, card) => {
    const spots = openSpots(game, side)
    if (!spots.length) return void game.piles[side].push(card)
    const totals = spots.map((l) => sum(game.powers(l)[side]))
    game.add(side, spots[totals.indexOf(Math.min(...totals))], card[0], card[2], card[1])
  },
  Swarm: (game, side, card) => {
    game.piles[side].push(card)
    for (let i = 0; i < 2; i++) game.take(side, [card[0], 0, card[2]])
  },
  Wolverine: comeBack,
  'X-23': comeBack,
  Marrow: (game, side, card) => {
    game.piles[side].push(card)
    split(game, side)
  },
  Scorn: (game, side, [name, cost, power]) => {
    game.take(side, [name, cost, power + 2])
    const team = game.everyone(side).map(([, u]) => u)
    if (team.length) game.boost(game.pick(side, team), 2)
  },
}

export const ON_MOVE: Table<[start: number, unit: Unit, to: number]> = {
  Vulture: (game, _, __, unit) => game.boost(unit, 4),
  'Human Torch': (game, _, __, unit) => game.boost(unit, unit.power),
  Dagger: (game, side, _, unit, to) => game.boost(unit, 2 * game.seen(foe(side), to).length),
  'Multiple Man': (game, side, start, unit) => game.add(side, start, unit.name, unit.power, unit.cost),
  'Spider-Man 2099': (game, side, _, __, to) => {
    const enemies = game.seen(foe(side), to)
    if (enemies.length) game.boost(game.pick(side, enemies), -3)
  },
  'Spider-Punk': (game, side, _, unit, to) => {
    const enemies = game.shown(foe(side), to)
    if (!enemies.length) return
    const top = Math.max(...enemies.map(([, p]) => p))
    game.boost(game.pick(side, enemies.filter(([, p]) => p === top))[0], -2)
    game.boost(unit, 2)
  },
  'Spider-Man Brand New Day': (game, side, _, unit, to) => {
    const team = game.board[side][to].filter((u) => u !== unit)
    if (team.length) game.boost(game.pick(side, team), 1)
  },
}

/** `unit` at `at` sees `card` played at `loc`. */
export const AFTER_PLAY: Table<[at: number, unit: Unit, loc: number, card: Unit]> = {
  Bishop: (game, side, _, unit, __, card) => { if (card.side === side) game.boost(unit, 1) },
  Angela: (game, side, at, unit, loc, card) => { if (card.side === side && at === loc) game.boost(unit, 1) },
  'Elsa Bloodstone': (game, side, _, __, loc, card) => { if (card.side === side && game.seen(side, loc).length === SLOTS) game.boost(card, 2) },
  Agony: (game, side, at, unit, loc, card) => {
    if (card.side !== side || at !== loc) return
    game.leave(side, at, unit)
    game.boost(card, unit.power)
  },
  Silk: (game, side, at, unit, loc) => {
    const spots = game.exits(side, at)
    if (at === loc && spots.length) game.move(side, at, unit, game.pick(side, spots))
  },
  'Werewolf By Night': (game, side, at, unit, loc, card) => {
    if (card.side !== side || at === loc || !HAS_REVEAL.has(card.text)) return
    game.move(side, at, unit, loc)
    if (game.board[side][loc].includes(unit)) game.boost(unit, 2)
  },
  Hawkeye: (game, side, at, unit, loc, card) => {
    if (card.side !== side || at !== loc || unit !== game.waiting[side]) return
    game.waiting[side] = null // only counts once
    game.boost(unit, 4)
  },
  Echo: (game, side, at, _, loc, card) => { if (card.side !== side && at === loc && game.isOngoing(card)) card.text = '' },
  Titania: (game, _, at, unit, loc) => { if (at === loc) game.switchSides(at, unit) },
  Surtur: (game, side, _, unit, __, card) => { if (card.side === side && card.power >= 10) game.boost(unit, 2) },
  Topaz: (game, side, at, _, loc, card) => { if (card.side === side && at === loc && loc !== MIDDLE) game.move(side, loc, card, MIDDLE) },
  'Rocket and Groot': (game, side, at, unit, loc, card) => {
    if (card.side === side || at !== loc) return
    game.boost(card, -1)
    game.boost(unit, 1)
  },
}

/** Destroys a random card here that has less Power than this one. */
function crush(game: Game, side: Side, loc: number, unit: Unit, target: Side) {
  const own = game.shown(side, loc).find(([u]) => u === unit)![1]
  const weaker = game.shown(target, loc).filter(([, p]) => p < own)
  if (weaker.length) game.destroy(target, loc, game.pick(side, weaker)[0])
}

export const END_OF_TURN: Here = {
  'Isca the Unbeaten': (game, side, loc, unit) => { if (game.lead(side, loc) < 0) game.boost(unit, unit.power) },
  'Adam Warlock': (game, side, loc, unit) => {
    if (game.lead(side, loc) <= 0) game.boost(unit, 1)
    else game.take(side, UNKNOWN)
  },
  Attuma: (game, side, loc, unit) => crush(game, side, loc, unit, side),
  Sunspot: (game, side, _, unit) => game.boost(unit, game.unspent[side]),
  'Red Hulk': (game, side, _, unit) => { if (game.unspent[foe(side)] > 0) game.boost(unit, 3) },
  'Marvel Boy': (game, side) => {
    for (const u of game.pickSome(side, game.everyone(side).map(([, u]) => u).filter((u) => u.cost === 1), 3)) game.boost(u, 1)
  },
  'Mary Jane': (game, side, _, unit) => { for (const [, u] of game.everyone(side)) if (u.moved && u !== unit) game.boost(u, 1) },
  Tarantula: (game, side, _, unit) => {
    if (!game.hasStrongest(side)) return
    game.boost(unit, 1)
    const hand = game.hands[side]
    for (const i of game.pickSome(side, [...hand.keys()], 2)) hand[i] = [hand[i][0], hand[i][1], hand[i][2] + 1]
  },
  'The Thing First Steps': (game, side, loc, unit) => {
    game.boost(unit, 2)
    if (game.board[side][loc].length === SLOTS) crush(game, side, loc, unit, foe(side))
  },
  'Hellcow Fractured Frontier': (game, side, loc, unit) => {
    for (const either of [ME, OPP] as const) for (const u of game.seen(either, loc)) if (u !== unit) game.boost(u, -1)
    for (const [u, power] of game.shown(side, loc)) if (u !== unit && power <= 0) game.destroy(side, loc, u)
  },
  Havok: (game, _, __, unit) => game.boost(unit, 3),
  Thena: (game, side, _, unit) => { if (game.played[side] === 2) game.boost(unit, 3) },
  Moondragon: (game, side, _, unit) => { if (game.played[side] === 1 && game.unspent[side] <= 0) game.boost(unit, 2) },
  'Human Torch First Steps': (game, side, loc, unit) => game.boost(unit, game.board[side][loc].length === SLOTS ? unit.power : 1),
  Lockheed: (game, side, loc) => {
    const enemies = game.seen(foe(side), loc)
    if (enemies.length && game.everyone(side).some(([, u]) => u.fresh && u.cost === 1)) game.boost(game.pick(side, enemies), -2)
  },
  'Zombie Power Man': (game, side, loc) => { if (game.lead(side, loc) > 0 && game.hands[side].length) game.discard(side, 0) },
}

export const END_OF_GAME: Here = {
  Dracula: (game, side, _, unit) => {
    const hand = game.hands[side]
    if (!hand.length) return
    const i = game.pick(side, [...hand.keys()])
    const power = hand[i][2]
    if (game.discard(side, i)) game.boost(unit, power)
  },
  'Captain Marvel': (game, side, loc, unit) => {
    const winning = () => leader(game.totals(), game.turn.locations) === (side === ME ? 1 : -1)
    if (winning() || game.place(loc) === 'Island Prison') return
    const here = game.board[side][loc], at = here.indexOf(unit)
    for (const to of LOCS) {
      if (to === loc || !game.space(side, to)) continue
      here.splice(at, 1)
      game.board[side][to].push(unit)
      if (winning()) return
      game.board[side][to].pop()
      here.splice(at, 0, unit)
    }
  },
}

/** Every card with a rule in this file. */
export const TRIGGERED = new Set([ON_DESTROY, ON_DISCARD, ON_MOVE, AFTER_PLAY, END_OF_TURN, END_OF_GAME].flatMap(Object.keys))
