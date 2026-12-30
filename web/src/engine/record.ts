/** Plays a turn like `resolve`, and keeps a picture of the board after each card, for the reveal animation. */
import { resolve, type Game, type Unit } from './game.ts'
import type { Chance } from './luck.ts'
import { ME, OPP, type Play, type Reply, type Side, type Totals, type Turn } from './types.ts'

export interface StepCard {
  id: number // stays with a card when it moves
  name: string
  power: number | null // null while it is face down
}
export interface Step {
  kind: 'start' | 'reveal' | 'end'
  card: number | null // the id of the card that was just revealed
  name: string | null // its name, because revealing it can take it off the board
  board: [mine: StepCard[], theirs: StepCard[]][]
  totals: Totals
}

export function record(turn: Turn, plays: Play[], reply: Reply, chance: Chance): { game: Game; steps: Step[] } {
  const ids = new Map<Unit, number>()
  const idOf = (unit: Unit) => {
    if (!ids.has(unit)) ids.set(unit, ids.size)
    return ids.get(unit)!
  }
  const steps: Step[] = []
  const game = resolve(turn, plays, reply, chance, (now, kind, unit) => {
    const side = (which: Side, loc: number): StepCard[] => {
      const powers = new Map(now.shown(which, loc))
      return now.board[which][loc].map((u) => ({ id: idOf(u), name: u.name, power: powers.get(u) ?? null }))
    }
    steps.push({
      kind, card: unit && idOf(unit), name: unit && unit.name, totals: now.totals(),
      board: [0, 1, 2].map((loc) => [side(ME, loc), side(OPP, loc)]),
    })
  })
  return { game, steps }
}
