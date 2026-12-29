import data from '../data/rules.json' with { type: 'json' }
import type { Turn } from './types.ts'
import { SLOTS } from './types.ts'

export const CARDS = data.cards as unknown as Record<string, [cost: number, power: number]>
export const ONGOING = new Set(data.ongoing)
export const NO_ABILITY = new Set(data.noAbility)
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

export function costOf(turn: Turn, name: string, destroyed = turn.destroyed): number {
  return placeCost(turn, CARDS[name][0] + (turn.handCost[name] ?? 0) - (name === 'Death' ? destroyed : 0))
}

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

/** solver.ts checks Energy, open spots and Morag. */
export function canPlay(turn: Turn, name: string, loc: number): boolean {
  if (name === 'The Infinaut' && turn.lastTurn.length) return false
  if (turn.locations[loc] === 'Brooklyn Bridge' && turn.lastTurn.includes(loc)) return false
  return allows(turn, loc, costOf(turn, name), CARDS[name][1] + (turn.handPower[name] ?? 0))
}
