/** What cards do when they reveal, for either player. A port of coach/effects.py. */
import { UNKNOWN, type Game, type Unit } from './game.ts'
import { HAS_REVEAL, KIND } from './rules.ts'
import type { Held, Side } from './types.ts'
import { ME, OPP } from './types.ts'

type Effect = (game: Game, side: Side, loc: number, unit: Unit) => void

const LEFT = 0, MIDDLE = 1, RIGHT = 2
const SIDES = [ME, OPP] as const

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
  game.add(side, to, name, power ?? own, cost, undefined, false)
}

/** Returns the Power of each ally destroyed here. */
function eat(game: Game, side: Side, loc: number, unit: Unit): number[] {
  return allies(game, side, loc, unit).flatMap((ally) => {
    game.destroy(side, loc, ally)
    return game.board[side][loc].includes(ally) ? [] : [ally.power]
  })
}

const toHand = (...cards: Held[]): Effect => (game, side) => { for (const card of cards) game.take(side, card) }
const toTheirHand = (...cards: Held[]): Effect => (game, side) => { for (const card of cards) game.take(foe(side), card) }
const mystery = (count: number): Effect => (game, side) => { for (let i = 0; i < count; i++) game.take(side, UNKNOWN) }
const units = (game: Game, side: Side) => game.everyone(side).map(([, u]) => u)
/** The first card in a hand that scores lowest, like Python's min(). */
const least = (hand: Held[], value: (card: Held) => number) =>
  hand.reduce<Held | null>((best, card) => (best && value(best) <= value(card) ? best : card), null) ?? UNKNOWN

const changeSides: Effect = (game, side, loc, unit) => { if (game.board[side][loc].includes(unit)) game.switchSides(loc, unit) }
const fourIfTheyPlayedHere: Effect = (game, side, loc, unit) => { if (game.board[foe(side)][loc].some((u) => u.fresh)) game.boost(unit, 4) }

export const ON_REVEAL: Record<string, Effect | undefined> = {
  // --- Power ---
  'Black Panther': (game, _, __, unit) => game.boost(unit, unit.power),
  Spectrum: (game, side) => { for (const [, u] of game.everyone(side)) if (game.isOngoing(u)) game.boost(u, 2) },
  'Silver Surfer': (game, side, _, unit) => { for (const [, u] of game.everyone(side)) if (u !== unit && u.cost === 3) game.boost(u, 2) },
  Ironheart: (game, side, _, unit) => {
    const team = game.everyone(side).map(([, u]) => u).filter((u) => u !== unit)
    for (const ally of game.pickSome(side, team, 2)) game.boost(ally, 3)
  },
  Hazmat: (game, _side, _, unit) => {
    for (const [, u] of [...game.everyone(ME), ...game.everyone(OPP)]) if (u !== unit) game.boost(u, -1)
  },
  Wolfsbane: (game, side, loc, unit) => game.boost(unit, 2 * allies(game, side, loc, unit).length),
  Gilgamesh: (game, side, _, unit) => game.boost(unit, game.everyone(side).filter(([, u]) => u !== unit && u.power > u.base).length),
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
      game.add(side, to, name, power, cost, undefined, false)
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
  Carnage: (game, side, loc, unit) => game.boost(unit, 2 * eat(game, side, loc, unit).length),
  Venom: (game, side, loc, unit) => game.boost(unit, eat(game, side, loc, unit).reduce((a, b) => a + b, 0)),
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
  Hobgoblin: changeSides,
  'Green Goblin': changeSides,
  Viper: (game, side, loc, unit) => {
    const ally = lowest(game, side, side, loc, unit)
    if (ally) game.switchSides(loc, ally)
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
      game.boost(enemy, -2)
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

  // --- more Power ---
  Aurora: (game, side, _, unit) => {
    for (const kind of ['reveal', 'ongoing', 'activate', 'end'])
      for (const place of [0, 1, 2]) {
        const team = game.seen(side, place).filter((u) => u !== unit && KIND[u.text]?.includes(kind))
        if (team.length) game.boost(game.pick(side, team), 2)
      }
  },
  'Jane Foster Fractured Frontier': (game, side, _, unit) => {
    const everyone = [...units(game, ME), ...units(game, OPP)].filter((u) => u !== unit)
    for (const u of game.pickSome(side, everyone, 4)) game.boost(u, u.side === side ? 1 : -1)
  },
  Forge: (game, side) => { game.nextBonus[side] += 2 },
  Stick: (game, side, _, unit) => { game.nextBonus[side] += unit.power },
  Shuri: (game, side, loc) => { game.nextDouble[side] = loc },
  Zero: (game, side) => { game.nextBlank[side] = true },
  'Hit-Monkey': (game, side, _, unit) => game.boost(unit, 2 * (game.played[side] - 1)),
  'Red Wolf Fractured Frontier': (game, side, _, unit) => game.boost(unit, game.hands[side].length),
  'Red Hulk Fractured Frontier': (game, side, loc, unit) => game.boost(unit, -game.seen(foe(side), loc).length),
  Medusa: (game, _, loc, unit) => { if (loc === MIDDLE) game.boost(unit, 3) },
  'Silver Sable': (game, _, __, unit) => game.boost(unit, 2),
  'Cassandra Nova': (game, _, __, unit) => game.boost(unit, Math.max(0, 9 - game.turn.number)),
  'Rocket Raccoon': fourIfTheyPlayedHere,
  Gamora: fourIfTheyPlayedHere,
  Sage: (game, _side, loc, unit) => {
    const powers = SIDES.flatMap((s) => game.shown(s, loc)).filter(([u]) => u !== unit).map(([, p]) => p)
    game.boost(unit, 2 * new Set(powers).size)
  },
  'Spider-Woman': (game, side, loc) => { for (const u of game.seen(foe(side), loc)) game.boost(u, -1) },
  Yellowjacket: (game, side, loc, unit) => { for (const u of allies(game, side, loc, unit)) game.boost(u, -1) },
  Valkyrie: (game, _side, loc) => { for (const s of SIDES) for (const u of game.seen(s, loc)) u.power = 3 },
  'Karen Page': (game, side, _, unit) => {
    for (const cost of [1, 2, 3]) {
      const team = units(game, side).filter((u) => u.cost === cost && u !== unit)
      if (team.length) game.boost(game.pick(side, team), 2)
    }
  },
  Starhawk: (game, side, _, unit) => { for (const u of game.seen(side, game.turn.number % 2 ? LEFT : RIGHT)) if (u !== unit) game.boost(u, 1) },
  'Lady Bullseye': (game, side) => {
    for (const u of game.pickSome(side, units(game, foe(side)), 1 + Math.max(0, game.unspent[side]))) game.boost(u, -2)
  },
  Hulkbuster: (game, side, loc, unit) => {
    const team = allies(game, side, loc, unit)
    if (team.length && game.leave(side, loc, unit)) game.boost(game.pick(side, team), unit.power)
  },

  // --- more cards on the board ---
  'Squirrel Girl': addElsewhere('Squirrel', 1),
  Rhino: (game, side, loc) => game.add(side, loc, 'Rock', 0),
  Sentry: (game, side) => game.add(side, RIGHT, 'Void', -9, 4),
  'Sam Wilson Captain America': (game, side, loc) => {
    const spots = game.elsewhere(side, loc)
    if (spots.length) game.add(side, game.pick(side, spots), "Cap's Shield", 0, 0)
  },
  Leader: (game, side) => {
    const played = [0, 1, 2].flatMap((l) => game.board[foe(side)][l].filter((u) => u.fresh).map((u): [number, Unit] => [l, u]))
    const top = Math.max(...played.map(([, u]) => u.power))
    for (const [l, u] of played) if (u.power === top) game.add(side, l, u.name, u.power, u.cost, u.text)
  },
  Gladiator: (game, side, loc) => {
    if (!game.room(foe(side), loc)) return
    game.destroyed++ // nobody can predict the card, but it's nearly always destroyed
    game.destroyedPower += UNKNOWN[2]
  },

  // --- hands ---
  'The Hood': toHand(['Demon', 1, 6]),
  Sentinel: toHand(['Sentinel', 2, 3]),
  Cable: mystery(1),
  'Iron Patriot': mystery(1),
  Valentina: mystery(1),
  'Agent 13': mystery(1),
  'Maria Hill': mystery(1),
  'Peni Parker': mystery(1),
  Daken: mystery(1),
  'The Ancient One': mystery(1),
  'Agent Coulson': mystery(2),
  'Hawkeye Kate Bishop': mystery(2),
  'Infinity Ultron': mystery(2),
  Prowler: mystery(2),
  Snowguard: mystery(2),
  'Nick Fury': mystery(3),
  Crystal: (game) => { for (const s of SIDES) game.take(s, UNKNOWN) },
  'Master Mold': toTheirHand(['Sentinel', 2, 3], ['Sentinel', 2, 3]),
  Maximus: (game, side) => { for (let i = 0; i < 2; i++) game.take(foe(side), UNKNOWN) },
  'Moon Girl': (game, side) => { for (const card of [...game.hands[side]]) game.take(side, card) },
  'Mother Askani': (game, side) => {
    if (!game.hands[side].length) return
    const [name, cost, power] = game.hands[side][0]
    game.take(side, [name, Math.max(cost - 1, 0), power + 2])
  },
  Mirage: (game, side) => {
    const [name, cost, power] = least(game.hands[foe(side)], (c) => c[1])
    game.take(side, [name, cost, power + 2])
  },
  'White Queen': (game, side) => game.take(side, least(game.hands[foe(side)], (c) => -c[1])),
  Frigga: (game, side) => { if (game.last[side]) game.draw(side, game.last[side]) },
  Scorpion: (game, side) => game.boostHand(foe(side), -1),
  Nakia: (game, side) => game.boostHand(side, 1),
  Bast: (game, side) => { game.hands[side] = game.hands[side].map(([name, cost]) => [name, cost, 3]) },
  Gwenpool: (game, side) => {
    const hand = game.hands[side]
    if (hand.length) for (let n = 0; n < 3; n++) {
      const i = game.pick(side, indexes(hand))
      hand[i] = [hand[i][0], hand[i][1], hand[i][2] + 2]
    }
  },
  'Black Bolt': (game, side) => {
    const costs = game.hands[foe(side)].map((c) => game.cost(foe(side), c)), low = Math.min(...costs)
    if (costs.length) game.discard(foe(side), game.pick(side, costs.flatMap((c, i) => (c === low ? [i] : []))))
  },
  'Moon Knight': (game, side) => {
    for (const s of SIDES) {
      const even = game.hands[s].flatMap((c, i) => (game.cost(s, c) % 2 ? [] : [i]))
      if (even.length) game.discard(s, game.pick(side, even))
    }
  },
  Toxin: (game, side, loc, unit) => { for (const u of allies(game, side, loc, unit)) if (game.pullBack(side, loc, u)) game.boost(unit, 2) },
  Beast: (game, side, loc, unit) => { for (const u of allies(game, side, loc, unit)) game.pullBack(side, loc, u) },
  Falcon: (game, side, _, unit) => { for (const [at, u] of game.everyone(side)) if (u.cost === 1 && u !== unit) game.pullBack(side, at, u) },

  // --- more destroying ---
  Elektra: (game, side, loc) => {
    const small = game.seen(foe(side), loc).filter((u) => u.cost === 1)
    if (small.length) game.destroy(foe(side), loc, game.pick(side, small))
  },
  'Lady Deathstrike': (game, _side, loc) => { for (const s of SIDES) for (const [u, p] of game.shown(s, loc)) if (p <= 3) game.destroy(s, loc, u) },
  Tombstone: (game, side, loc) => {
    for (const at of others(loc)) {
      const ally = lowest(game, side, side, at)
      if (ally) game.destroy(side, at, ally)
    }
  },
  Misery: (game, side, loc, unit) => {
    const team = allies(game, side, loc, unit).filter((u) => u.text !== 'Misery')
    for (const ally of team) game.trigger(side, loc, ally)
    for (const ally of team) game.destroy(side, loc, ally)
  },
  Annihilus: (game, side) => {
    for (const at of [0, 1, 2])
      for (const [ally, power] of game.shown(side, at)) {
        if (power >= 0) continue
        game.switchSides(at, ally)
        if (game.board[side][at].includes(ally)) game.destroy(side, at, ally)
      }
  },
  Cannonball: (game, side, loc) => {
    const them = foe(side), shown = game.shown(them, loc)
    if (!shown.length) return
    const top = Math.max(...shown.map(([, p]) => p))
    const [enemy] = game.pick(side, shown.filter(([, p]) => p === top))
    const exits = game.exits(them, loc)
    if (exits.length) return game.move(them, loc, enemy, game.pick(side, exits))
    game.destroy(them, loc, enemy)
    if (!game.board[them][loc].includes(enemy)) game.add(them, loc, 'Rock', 0)
  },

  // --- more moving and text ---
  Juggernaut: (game, side, loc) => {
    for (const enemy of [...game.board[foe(side)][loc]]) {
      const exits = game.exits(foe(side), loc)
      if (enemy.fresh && exits.length) game.move(foe(side), loc, enemy, game.pick(side, exits))
    }
  },
  'Grand Master': (game, side, loc, unit) => {
    const team = allies(game, side, loc, unit).filter((u) => HAS_REVEAL.has(u.text))
    if (!team.length || loc === MIDDLE || !game.space(side, MIDDLE)) return
    const ally = game.pick(side, team)
    game.move(side, loc, ally, MIDDLE)
    if (game.board[side][MIDDLE].includes(ally)) game.trigger(side, MIDDLE, ally)
  },
  'Doctor Strange': (game, side, loc, unit) => {
    const shown = [0, 1, 2].flatMap((at) => game.shown(side, at).map(([u, power]) => ({ at, u, power }))).filter(({ u }) => u !== unit)
    const top = Math.max(...shown.map(({ power }) => power))
    for (const { at, u, power } of shown) if (at !== loc && power === top) game.move(side, at, u, loc)
  },
  'Spider-Man': (game, side, loc, unit) => {
    const exits = game.exits(side, loc)
    if (!exits.length) return
    const to = game.pick(side, exits)
    game.move(side, loc, unit, to)
    const enemies = game.seen(foe(side), loc)
    if (enemies.length) game.move(foe(side), loc, game.pick(side, enemies), to)
  },
  'Ghost-Spider': (game, side, loc) => { for (const [at, u] of game.everyone(side)) if (u === game.last[side] && at !== loc) game.move(side, at, u, loc) },
  'Friendly Neighborhood Carnage': (game, side, loc, unit) => {
    if (loc === RIGHT) return
    for (const u of allies(game, side, loc, unit)) {
      game.move(side, loc, u, loc + 1)
      if (!game.board[side][loc].includes(u)) game.boost(unit, 2)
    }
  },
  Polaris: (game, side, loc) => {
    const small = game.everyone(foe(side)).filter(([at, u]) => at !== loc && (u.cost === 1 || u.cost === 2))
    if (!small.length) return
    const [at, enemy] = game.pick(side, small)
    game.move(foe(side), at, enemy, loc)
  },
  'Techno-Organic Virus': (game, side, loc, unit) => {
    for (const u of allies(game, side, loc, unit)) u.text = 'Techno-Organic Virus'
    game.take(side, ['Techno-Organic Virus', 2, 0])
  },
}
