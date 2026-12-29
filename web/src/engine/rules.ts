import data from '../data/rules.json' with { type: 'json' }
import type { Held, Side, Turn } from './types.ts'
import { ME, SLOTS } from './types.ts'

export type Kind = 'reveal' | 'ongoing' | 'other' | 'none'
const cards = Object.entries(data.cards as unknown as Record<string, [cost: number, power: number, kind: Kind]>)

export const CARDS: Record<string, [cost: number, power: number]> = Object.fromEntries(cards.map(([n, [c, p]]) => [n, [c, p]]))
export const KIND: Record<string, Kind> = Object.fromEntries(cards.map(([n, [, , kind]]) => [n, kind]))
export const ONGOING = new Set(cards.filter(([, c]) => c[2] === 'ongoing').map(([n]) => n))
export const NO_ABILITY = new Set([...cards.filter(([, c]) => c[2] === 'none').map(([n]) => n), ...data.tokens])
export const KNOWN = new Set(data.known) // cards whose text the engine follows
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
export function price(turn: Turn, side: Side, [name, cost]: Held, destroyed: number): number {
  let value = name === 'Death' ? cost - destroyed : cost
  if (turn.board[side].some((loc) => loc.some((u) => (u.text ?? u.name) === 'Sera'))) value = Math.max(value - 1, Math.min(value, 1))
  return placeCost(turn, value)
}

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
