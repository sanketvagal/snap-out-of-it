/** What opponent cards do when they reveal. A port of coach/effects.py. */
import type { Game, Unit } from './game.ts'
import type { Held } from './types.ts'
import { ME, OPP } from './types.ts'

type Effect = (game: Game, loc: number, unit: Unit) => void

const allies = (game: Game, loc: number, unit: Unit) => game.seen(OPP, loc).filter((u) => u !== unit)
const others = (loc: number) => [0, 1, 2].filter((l) => l !== loc)

/** The weakest revealed card here by shown Power. */
function lowest(game: Game, side: 0 | 1, loc: number, skip?: Unit): Unit | null {
  const here = game.shown(side, loc).filter(([u]) => u !== skip)
  if (!here.length) return null
  const low = Math.min(...here.map(([, p]) => p))
  return game.luck.choice(here.filter(([, p]) => p === low).map(([u]) => u))
}

const addElsewhere = (name: string, power: number, copies = 1): Effect => (game, loc) => {
  for (const to of others(loc)) for (let i = 0; i < copies; i++) game.add(OPP, to, name, power)
}

const discardBy = (value: (card: Held) => number): Effect => (game) => {
  if (game.oppHand.length) game.oppDiscard(game.oppHand.reduce((best, c) => (value(c) > value(best) ? c : best)))
}

function bringBack(game: Game, held: Held, to: number, power = held[2]) {
  if (!game.room(OPP, to)) return
  game.oppPile.splice(game.oppPile.indexOf(held), 1)
  game.add(OPP, to, held[0], power, held[1])
}

/** Returns the Power of each ally destroyed here. */
function eat(game: Game, loc: number, unit: Unit): number[] {
  return allies(game, loc, unit).flatMap((ally) => {
    game.destroy(OPP, loc, ally)
    return game.board[OPP][loc].includes(ally) ? [] : [ally.power]
  })
}

function switchSides(game: Game, loc: number, unit: Unit) {
  if (!game.room(ME, loc)) return
  const here = game.board[OPP][loc]
  here.splice(here.indexOf(unit), 1)
  game.board[ME][loc].push(unit)
}

export const ON_REVEAL: Record<string, Effect | undefined> = {
  // --- Power ---
  'Black Panther': (_, __, unit) => { unit.power *= 2 },
  Spectrum: (game) => { for (const [, u] of game.everyone(OPP)) if (game.isOngoing(u)) u.power += 2 },
  'Silver Surfer': (game, _, unit) => { for (const [, u] of game.everyone(OPP)) if (u !== unit && u.cost === 3) u.power += 2 },
  Ironheart: (game, _, unit) => {
    const team = game.everyone(OPP).map(([, u]) => u).filter((u) => u !== unit)
    for (const ally of game.luck.sample(team, Math.min(2, team.length))) ally.power += 3
  },
  Hazmat: (game, _, unit) => {
    for (const [, u] of [...game.everyone(ME), ...game.everyone(OPP)]) if (u !== unit) u.power--
  },
  Wolfsbane: (game, loc, unit) => { unit.power += 2 * allies(game, loc, unit).length },
  Gilgamesh: (game, _, unit) => { unit.power += game.everyone(OPP).filter(([, u]) => u !== unit && u.power > u.base).length },
  Taskmaster: (game, _, unit) => { if (game.oppLast) unit.power = game.oppLast.power },
  'Shadow King': (game, loc) => { for (const u of [...game.seen(ME, loc), ...game.seen(OPP, loc)]) u.power = u.base },

  // --- adding cards ---
  'Doctor Doom': addElsewhere('DoomBot', 5),
  Ultron: addElsewhere('Drone', 2, 4),
  'White Tiger': (game, loc) => {
    const spots = game.elsewhere(OPP, loc)
    if (spots.length) game.add(OPP, game.luck.choice(spots), 'Tiger', 10)
  },
  Brood: (game, loc, unit) => { for (let i = 0; i < 2; i++) game.add(OPP, loc, 'Broodling', unit.power) },
  'Mister Sinister': (game, loc, unit) => game.add(OPP, loc, 'Sinister Clone', unit.power),
  'Arnim Zola': (game, loc, unit) => {
    const team = allies(game, loc, unit)
    if (!team.length) return
    const ally = game.luck.choice(team)
    game.destroy(OPP, loc, ally)
    if (!game.board[OPP][loc].includes(ally)) for (const to of others(loc)) game.add(OPP, to, ally.name, ally.power, ally.cost, ally.text)
  },
  'Anti-Polar Magneto': (game, loc) => {
    for (const to of others(loc)) {
      const options = game.oppHand.filter(([, cost]) => cost === 3 || cost === 4)
      if (!options.length || !game.room(OPP, to)) continue
      const card = game.luck.choice(options)
      game.oppHand.splice(game.oppHand.indexOf(card), 1)
      game.add(OPP, to, card[0], card[2], card[1])
    }
  },

  // --- discarding and bringing back ---
  'M.O.D.O.K.': (game) => { for (const held of [...game.oppHand]) game.oppDiscard(held) },
  Blade: (game) => { if (game.oppHand.length) game.oppDiscard(game.oppHand[game.oppHand.length - 1]) },
  'Lady Sif': discardBy(([, cost]) => cost),
  'Sword Master': discardBy(([, , power]) => power),
  'Colleen Wing': discardBy(([, cost]) => -cost),
  'Corvus Glaive': (game) => {
    for (const held of game.luck.sample(game.oppHand, Math.min(2, game.oppHand.length))) game.oppDiscard(held)
  },
  Gambit: (game) => {
    const enemies = game.everyone(ME)
    if (game.oppHand.length && game.oppDiscard(game.luck.choice(game.oppHand)) && enemies.length)
      game.destroy(ME, ...game.luck.choice(enemies))
  },
  'Ghost Rider': (game, loc) => { if (game.oppPile.length) bringBack(game, game.luck.choice(game.oppPile), loc) },
  Khonshu: (game, loc) => {
    const spots = game.elsewhere(OPP, loc)
    if (game.oppPile.length && spots.length) bringBack(game, game.luck.choice(game.oppPile), game.luck.choice(spots), 5)
  },
  Hela: (game) => {
    for (const cost of [...new Set(game.oppPile.map((c) => c[1]))].sort((a, b) => a - b)) {
      const spots = [0, 1, 2].filter((l) => game.room(OPP, l))
      if (spots.length) bringBack(game, game.luck.choice(game.oppPile.filter((c) => c[1] === cost)), game.luck.choice(spots))
    }
  },

  // --- destroying and moving ---
  'Shang-Chi': (game, loc) => {
    const big = game.shown(ME, loc).filter(([, power]) => power >= 10)
    if (big.length) game.destroy(ME, loc, game.luck.choice(big)[0])
  },
  Killmonger: (game) => {
    for (const side of [ME, OPP] as const) for (const [at, u] of game.everyone(side)) if (u.cost === 1) game.destroy(side, at, u)
  },
  Deathlok: (game, loc, unit) => void eat(game, loc, unit),
  Carnage: (game, loc, unit) => { unit.power += 2 * eat(game, loc, unit).length },
  Venom: (game, loc, unit) => { unit.power += eat(game, loc, unit).reduce((a, b) => a + b, 0) },
  Destroyer: (game, loc) => { for (const [at, u] of game.everyone(OPP)) if (at !== loc) game.destroy(OPP, at, u) },
  Galactus: (game, loc) => {
    const [mine, theirs] = game.powers(loc).map((row) => row.reduce((a, b) => a + b, 0))
    if (theirs <= mine || game.board[OPP][loc].length !== 1) return
    for (const at of others(loc)) {
      game.gone.add(at)
      game.board[ME][at] = []
      game.board[OPP][at] = []
    }
  },
  Magneto: (game, loc) => {
    for (const [at, enemy] of game.everyone(ME)) if (at !== loc && (enemy.cost === 3 || enemy.cost === 4)) game.move(ME, at, enemy, loc)
  },
  Aero: (game, loc) => { for (const [at, enemy] of game.everyone(ME)) if (enemy === game.myLast && at !== loc) game.move(ME, at, enemy, loc) },
  Stegron: (game, loc) => {
    const enemies = game.seen(ME, loc)
    if (enemies.length && loc < 2) game.move(ME, loc, game.luck.choice(enemies), loc + 1)
  },
  Heimdall: (game, _, unit) => { for (const at of [1, 2]) for (const ally of game.seen(OPP, at)) if (ally !== unit) game.move(OPP, at, ally, at - 1) },
  Hobgoblin: (game, loc, unit) => { if (game.board[OPP][loc].includes(unit)) switchSides(game, loc, unit) },
  Viper: (game, loc, unit) => {
    const ally = lowest(game, OPP, loc, unit)
    if (ally) switchSides(game, loc, ally)
  },

  // --- card text ---
  Enchantress: (game, loc) => { for (const u of [...game.seen(ME, loc), ...game.seen(OPP, loc)]) if (game.isOngoing(u)) u.text = '' },
  Rogue: (game, loc, unit) => {
    const enemies = game.seen(ME, loc).filter((u) => game.isOngoing(u))
    if (!enemies.length) return
    const enemy = game.luck.choice(enemies)
    unit.text = enemy.text
    enemy.text = ''
  },
  'Red Guardian': (game, loc) => {
    const enemy = lowest(game, ME, loc)
    if (enemy) {
      enemy.power -= 2
      enemy.text = ''
    }
  },
  Alioth: (game, loc) => { for (const u of game.board[ME][loc]) if (!u.revealed) u.text = '' },
  Mystique: (game, _, unit) => { if (game.oppLast && game.isOngoing(game.oppLast)) unit.text = game.oppLast.text },
  'Absorbing Man': (game, loc, unit) => {
    const text = game.oppLast?.text
    if (!text || text === 'Absorbing Man' || !ON_REVEAL[text]) return
    unit.text = text
    ON_REVEAL[text]!(game, loc, unit)
  },
  Odin: (game, loc, unit) => { for (const ally of allies(game, loc, unit)) if (ally.text !== 'Odin') game.trigger(OPP, loc, ally) },
}
