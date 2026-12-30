/** Try every legal final turn and rank them by chance of winning. */
import { cushion, leader, openSpots, resolve } from './game.ts'
import { outcomes } from './luck.ts'
import { capacity, held, mostCards, price } from './rules.ts'
import type { Belief, Play, Reply, Totals, Turn } from './types.ts'
import { ME } from './types.ts'

export interface Ranked {
  chance: number
  cushion: number
  plays: Play[]
}

const LOCS = [0, 1, 2]

/** Every legal play, including the order cards are played in. */
export function legalPlays(turn: Turn): Play[][] {
  const room = LOCS.map((l) => capacity(turn, l) - turn.board[ME][l].length)
  const spots = turn.hand.map((name) => openSpots(turn, ME, held(turn, name)))
  const costs = turn.hand.map((name) => price(turn, ME, held(turn, name), turn.destroyed))
  const found = new Map<string, Play[]>()
  const taken = turn.hand.map(() => false)
  const most = mostCards(turn, ME)
  const walk = (plays: Play[], energy: number) => {
    found.set(JSON.stringify(plays), plays)
    if (plays.length === most) return
    turn.hand.forEach((name, i) => {
      const left = energy - costs[i]
      if (taken[i] || left < 0) return
      taken[i] = true
      for (const loc of spots[i]) {
        if (!room[loc] || (!plays.length && turn.locations[loc] === 'Morag')) continue
        room[loc]--
        walk([...plays, [name, loc]], left)
        room[loc]++
      }
      taken[i] = false
    })
  }
  walk([], turn.energy)
  return [...found.values()]
}

/** Whether these cards can be played in this order. Quicker than listing every legal play. */
export function isLegal(turn: Turn, plays: Play[]): boolean {
  if (plays.length > mostCards(turn, ME) || (plays.length && turn.locations[plays[0][1]] === 'Morag')) return false
  const hand = [...turn.hand], room = LOCS.map((l) => capacity(turn, l) - turn.board[ME][l].length)
  let energy = turn.energy
  return plays.every(([name, loc]) => {
    const at = hand.indexOf(name)
    if (at < 0) return false
    hand.splice(at, 1)
    const card = held(turn, name)
    energy -= price(turn, ME, card, turn.destroyed)
    return energy >= 0 && room[loc]-- > 0 && openSpots(turn, ME, card).includes(loc)
  })
}

/** The same cards in the same places, whatever the order. */
export const placement = (plays: Play[]) => plays.map(([name, loc]) => `${name}@${loc}`).sort().join(',')

export const ends = (turn: Turn, plays: Play[], reply: Reply, limit?: number): [number, Totals][] =>
  outcomes((chance) => resolve(turn, plays, reply, chance).totals(), limit)

/** Enough random outcomes per reply: there are hundreds of replies to average over. */
const OUTCOMES = 40

/** Win chance and average cushion against one reply. */
export function judge(turn: Turn, plays: Play[], reply: Reply, limit = OUTCOMES): [number, number] {
  let chance = 0, lead = 0
  for (const [p, result] of ends(turn, plays, reply, limit)) {
    if (leader(result, turn.locations) > 0) chance += p
    lead += p * cushion(result, turn.locations)
  }
  return [chance, lead]
}

export function score(turn: Turn, options: Play[][], beliefs: Belief[], limit = OUTCOMES): Ranked[] {
  const best = new Map<string, Ranked>()
  for (const plays of options) {
    let chance = 0, lead = 0
    for (const [p, reply] of beliefs) {
      const [c, l] = judge(turn, plays, reply, limit)
      chance += p * c
      lead += p * l
    }
    const now = { chance: +chance.toFixed(9), cushion: +lead.toFixed(9), plays }
    const old = best.get(placement(plays))
    if (!old || compare(now, old) < 0) best.set(placement(plays), now)
  }
  return [...best.values()].sort(compare)
}

export const compare = (a: Ranked, b: Ranked) => b.chance - a.chance || b.cushion - a.cushion
