import data from '../data/rules.json' with { type: 'json' }
import type { CardSpec, Held, Side, Turn } from './types.ts'
import { ME, SLOTS } from './types.ts'

/** What kinds of text a card has, such as "reveal ongoing". */
type Kinds = string
const cards = Object.entries(data.cards as unknown as Record<string, [cost: number, power: number, kinds: Kinds]>)

export const CARDS: Record<string, [cost: number, power: number]> = Object.fromEntries(cards.map(([n, [c, p]]) => [n, [c, p]]))
export const KIND: Record<string, string[]> = Object.fromEntries(cards.map(([n, [, , kinds]]) => [n, kinds.split(' ')]))
const withKind = (kind: string) => Object.keys(KIND).filter((n) => KIND[n].includes(kind))
export const ONGOING = new Set(withKind('ongoing'))
export const HAS_REVEAL = new Set(withKind('reveal'))
export const NO_ABILITY = new Set([...withKind('none'), ...data.tokens])
export const KNOWN = new Set(data.known) // cards whose text the engine follows
export const BY_CHOICE = new Set([...data.movable, ...data.activate]) // on the board, their owner can move or Activate these
export const ACTIVE = new Set(data.active)
export const DONE = new Set(data.done)
export const UNSUPPORTED = data.unsupported as Record<string, string>

export const capacity = (turn: Turn, loc: number) => (turn.locations[loc] === 'The Space Throne' ? 1 : SLOTS)

/** A card's cost after the locations have changed it. */
export function placeCost(turn: Turn, value: number): number {
  const printed = Math.max(value, 0)
  let cost = printed
  for (const place of turn.locations)
    if (
      place === 'Elysium' ||
      (place === 'Titan' && printed === 6) ||
      (place === 'Utopia' && (printed === 3 || printed === 4)) ||
      (place === 'Round Table' && printed >= 4)
    )
      cost--
  return Math.max(cost, 0)
}

/** One of my cards, the way the engine keeps cards in hand. */
export const held = (turn: Turn, name: string): Held => [
  name, CARDS[name][0] + (turn.handCost[name] ?? 0), CARDS[name][1] + (turn.handPower[name] ?? 0),
]

/** What a card in hand costs, after card text and locations. */
export function price(turn: Turn, side: Side, [name, printed, power]: Held, destroyed: number): number {
  const mine = turn.board[side].flat(), theirs = turn.board[1 - side].flat()
  const has = (team: CardSpec[], text: string) => team.some((u) => (u.text ?? u.name) === text)
  let value = printed
  if (name === 'Death') value -= destroyed
  else if (name === 'Sasquatch') value -= side === ME ? turn.lastTurn.length : turn.oppPlayed
  else if (name === 'Mockingbird') value -= mine.filter((u) => u.created || !(u.name in CARDS)).length
  else if (name === 'Stature' && (side === ME ? turn.oppDiscards : turn.discards)) value = 1
  else if (name === 'Wilson Fisk' && mine.length && Math.max(...mine.map((u) => u.power)) > Math.max(-99, ...theirs.map((u) => u.power))) value = 3
  if (has(mine, 'Sera')) value = Math.max(value - 1, Math.min(value, 1))
  if (power <= 1 && has(mine, 'Ravonna Renslayer')) value = Math.max(value - 1, Math.min(value, 1))
  value = placeCost(turn, value)
  return has(theirs, 'Mobius M. Mobius') ? Math.max(value, printed) : value
}

/** How many cards this player can play in one turn. */
export const mostCards = (turn: Turn, side: Side) => (turn.board[side].flat().some((u) => (u.text ?? u.name) === 'Electro') ? 1 : 99)

export const costOf = (turn: Turn, name: string) => price(turn, ME, held(turn, name), turn.destroyed)

/** Can either player put a card with this cost and Power here? */
export function allows(turn: Turn, loc: number, cost: number, power: number): boolean {
  const place = turn.locations[loc]
  if (turn.locations.includes("Eternals' Ark") && place !== "Eternals' Ark") return false
  switch (place) {
    case 'Sanctum Sanctorum': case 'Flooded': case 'Kyln': return false
    case 'The Vault': return turn.number !== 6
    case 'Pit of Exile': return power < 10
    case 'Hellfire Club': return cost !== 1
    case 'The Big House': return cost < 4
    case 'Crimson Cosmos': return cost > 3
  }
  return true
}
