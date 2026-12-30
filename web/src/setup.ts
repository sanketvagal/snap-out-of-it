/** The board a player types in, and how it becomes a turn for the solver. */
import { Game, NOTHING } from './engine/game.ts'
import { Chance } from './engine/luck.ts'
import { BY_CHOICE, CARDS, costOf, KIND, KNOWN, NO_ABILITY } from './engine/rules.ts'
import type { Held, Play, Side, Turn } from './engine/types.ts'
import { HAND_LIMIT, ME, OPP } from './engine/types.ts'

export interface BoardCard {
  name: string
  shown: number | null // Power as the game shows it, or null for the usual
  text?: string // whose text it has, "" for none
  created?: boolean // not from their deck, so it says nothing about it
}
export interface HandCard {
  name: string
  cost: number | null // as the game shows it
}
export interface Setup {
  locations: string[]
  board: BoardCard[][][] // board[side][location]
  hand: HandCard[]
  number: number
  energy: number | null
  theirEnergy: number | null
  theirHand: number | null
  discarded: string[]
  oppDiscarded: string[]
  seen: string[] // other cards they have shown, such as destroyed ones
  gone: string[] // cards of mine that were destroyed
  last: (string | null)[]
  destroyed: number
  destroyedPower: number
  discards: number | null
  oppDiscards: number | null
  lastTurn: number[]
  used: [number, number][]
}

export const EMPTY: Setup = {
  locations: ['Ruins', 'Ruins', 'Ruins'],
  board: [[[], [], []], [[], [], []]],
  hand: [],
  number: 6,
  energy: null,
  theirEnergy: null,
  theirHand: null,
  discarded: [],
  oppDiscarded: [],
  seen: [],
  gone: [],
  last: [null, null],
  destroyed: 0,
  destroyedPower: 0,
  discards: null,
  oppDiscards: null,
  lastTurn: [],
  used: [],
}

export const printed = (name: string) => CARDS[name]?.[1] ?? TOKENS[name] ?? 0
/** Cards that no deck contains, with their usual Power. */
export const TOKENS: Record<string, number> = {
  Squirrel: 1, Rock: 0, Drone: 2, DoomBot: 5, Tiger: 10, Broodling: 2, Demon: 6, 'Sinister Clone': 2, Symbiote: 0,
  'Winter Soldier': 8, Void: -9, "Cap's Shield": 0,
}

export const energyOf = (s: Setup) => s.energy ?? s.number
export const theirEnergyOf = (s: Setup) => s.theirEnergy ?? s.number

/** Every card we know is in their deck. */
export function shownByThem(s: Setup): string[] {
  const board = s.board[OPP].flat().filter((c) => !c.created).map((c) => c.name)
  return [...new Set([...board, ...s.oppDiscarded, ...s.seen])].filter((name) => name in CARDS)
}

/** They draw 3 cards, then 1 a turn. */
export const theirHandOf = (s: Setup) =>
  s.theirHand ?? Math.min(HAND_LIMIT, Math.max(0, 3 + s.number - shownByThem(s).length))

export function toTurn(s: Setup): Turn {
  const turn: Turn = {
    board: s.board.map((side) => side.map((loc) => loc.map((c) => ({
      name: c.name, power: printed(c.name), cost: CARDS[c.name]?.[0] ?? 1, text: c.text ?? c.name, base: printed(c.name), created: c.created,
    })))),
    hand: s.hand.map((c) => c.name),
    energy: energyOf(s),
    locations: s.locations,
    discarded: s.discarded,
    destroyed: s.destroyed,
    destroyedPower: s.destroyedPower,
    discards: s.discards ?? s.discarded.length,
    oppDiscards: s.oppDiscards ?? s.oppDiscarded.length,
    oppDiscarded: s.oppDiscarded.map((name): Held => [name, ...CARDS[name]]),
    last: s.last[ME],
    oppLast: s.last[OPP],
    lastTurn: s.lastTurn,
    oppPlayed: 1,
    used: s.used,
    handCost: {},
    handPower: {},
    number: s.number,
  }
  for (const { name, cost } of s.hand) if (cost !== null) turn.handCost[name] = cost - costOf(turn, name)
  // Take bonuses back out of the Power they typed. The strongest card's bonus comes off first, so
  // the rest can be worked out as if that location did nothing.
  const wanted = s.board.map((side) => side.map((loc) => loc.map((c) => c.shown)))
  const plain = { ...turn, locations: [...turn.locations] }
  s.locations.forEach((place, l) => {
    if (place !== 'Throne Room' && place !== 'Monster Metropolis') return
    plain.locations[l] = 'Ruins'
    const top = Math.max(...wanted.flatMap((side) => side[l].map((p) => p ?? -Infinity)))
    for (const side of wanted) side[l] = side[l].map((p) => (p !== top ? p : place === 'Throne Room' ? p / 2 : p - 3))
  })
  // A few bonuses depend on the card's own Power, such as Cerebro's, so this can take a few rounds.
  for (let round = 0, wrong = true; wrong && round < 12; round++) {
    const game = current(s, plain)
    wrong = false
    wanted.forEach((side, k) => side.forEach((loc, l) => {
      const powers = game.powers(l)[k]
      loc.forEach((want, j) => {
        if (want === null || want === powers[j]) return
        turn.board[k][l][j].power += want - powers[j]
        wrong = true
      })
    }))
  }
  return turn
}

/** Stand-in cards, so bonuses that count their hand are right. */
const theirHand = (s: Setup): Held[] => Array.from({ length: theirHandOf(s) }, () => ['', 0, 0])

/** Power of every card and location right now, as the game would show it. */
export function current(s: Setup, turn: Turn): Game {
  return new Game(turn, new Chance(), { ...NOTHING, hand: theirHand(s) })
}

export const onlyReveals = (name: string) => KIND[name]?.join() === 'reveal'

/** My cards on the board that I could move or Activate myself. The solver only looks at playing cards. */
export const byChoice = (s: Setup) => [...new Set(s.board[ME].flat().map((c) => c.text ?? c.name).filter((name) => BY_CHOICE.has(name)))]

/** Cards whose text matters now but that the engine has no rules for. */
export function unknownCards(s: Setup): string[] {
  const missing = (name: string) => name in CARDS && !KNOWN.has(name)
  const onBoard = s.board.flat(2).filter((c) => c.text !== '' && !onlyReveals(c.name)).map((c) => c.name)
  return [...new Set([...s.hand.map((c) => c.name), ...onBoard].filter(missing))]
}

/** Which extra questions matter for this board. */
export function questions(s: Setup) {
  const mine = [...s.board[ME].flat().map((c) => c.text ?? c.name), ...s.hand.map((c) => c.name)]
  const theirs = s.board[OPP].flat().map((c) => c.text ?? c.name)
  const has = (...names: string[]) => names.some((n) => mine.includes(n) || theirs.includes(n))
  return {
    destroyed: has('Death'),
    destroyedPower: has('Knull'),
    discards: mine.includes('Morbius'),
    oppDiscards: theirs.includes('Morbius'),
    lastTurn: mine.includes('The Infinaut') || s.locations.includes('Brooklyn Bridge'),
    used: s.locations.flatMap((name, loc) => (['Vormir', "Aunt May's", 'Castle Zemo', 'Crimson Citadel', 'Clubhouse'].includes(name) ? [loc] : [])),
  }
}

export const isToken = (name: string) => name in TOKENS || (NO_ABILITY.has(name) && !(name in CARDS))

export const setAt = <T>(list: T[], index: number, value: T) => list.map((old, i) => (i === index ? value : old))

export function editLane(s: Setup, side: Side, loc: number, change: (cards: BoardCard[]) => BoardCard[]): Setup {
  return { ...s, board: setAt(s.board, side, setAt(s.board[side], loc, change(s.board[side][loc]))) }
}

/** Turns a solver turn back into something editable. */
export function fromTurn(turn: Turn): Setup {
  const game = new Game(turn, new Chance(), NOTHING)
  return {
    ...EMPTY,
    locations: turn.locations,
    board: turn.board.map((side, k) => side.map((loc, l) => loc.map((c, j) => ({
      name: c.name, shown: game.powers(l)[k][j], ...(c.text && c.text !== c.name ? { text: c.text } : {}),
      ...(k === OPP && (c.name === 'Hulk' || isToken(c.name)) ? { created: true } : {}),
    })))),
    hand: turn.hand.map((name) => ({ name, cost: null })),
    number: turn.number,
    last: [turn.last, turn.oppLast],
    lastTurn: turn.lastTurn,
  }
}

const KEY = 'snap-out-of-it-board'
const PLAYS = 'snap-out-of-it-plays' // cards put down but not confirmed

export function load(): Setup {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Setup | null
    return saved ? { ...EMPTY, ...saved } : EMPTY
  } catch {
    return EMPTY
  }
}

/** Check these against the board before using them. */
export function loadPlays(): Play[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PLAYS) ?? '[]')
    return Array.isArray(saved) ? saved.filter((p) => Array.isArray(p) && p[0] in CARDS && [0, 1, 2].includes(p[1])) : []
  } catch {
    return []
  }
}

export function save(s: Setup, plays: Play[]) {
  try {
    localStorage.setItem(PLAYS, JSON.stringify(plays))
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // private windows can refuse storage; the board still works until the tab closes
  }
}
