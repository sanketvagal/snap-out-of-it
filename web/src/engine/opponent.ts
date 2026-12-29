/** Works out what a decent opponent would play from a hand. A port of coach/opponent.py. */
import { ON_REVEAL } from './effects.ts'
import { leader, NOTHING, openSpots, resolve } from './game.ts'
import { Chance, combinations, Luck } from './luck.ts'
import { capacity, price } from './rules.ts'
import type { Belief, Held, Reply, Turn } from './types.ts'
import { OPP } from './types.ts'

const RANDOM_SPOT = 0.25 // how often they don't find their best play
const TRIES = 30 // plays they think about
const USES_HAND = new Set([
  'M.O.D.O.K.', 'Blade', 'Lady Sif', 'Sword Master', 'Colleen Wing', 'Corvus Glaive', 'Gambit',
  'Anti-Polar Magneto', 'Devil Dinosaur', 'Strong Guy', 'Dracula',
])

type Option = [group: number[], locs: number[]]

const order = (a: Held, b: Held) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1] || a[2] - b[2])

/** They spend all the Energy they can, or 1 less, and pick what looks best if I do nothing. */
export function respond(turn: Turn, hand: Held[], energy: number, luck: Luck): Reply {
  const room = [0, 1, 2].map((l) => capacity(turn, l) - turn.board[OPP][l].length)
  const where = hand.map((card) => openSpots(turn, OPP, card))
  const prices = hand.map((card) => price(turn, OPP, card, turn.destroyed))
  const options = new Map<number, Option[]>()
  for (let size = 0; size <= hand.length; size++)
    for (const group of combinations([...hand.keys()], size)) {
      const spent = group.reduce((total, i) => total + prices[i], 0)
      if (spent > energy) continue
      const place = (locs: number[]) => {
        if (locs.length === group.length) {
          if (!options.has(spent)) options.set(spent, [])
          options.get(spent)!.push([group, locs])
          return
        }
        for (const l of where[group[locs.length]]) if (locs.filter((x) => x === l).length < room[l]) place([...locs, l])
      }
      place([])
    }
  const most = Math.max(...options.keys())
  const choices = [...options.get(most)!, ...(options.get(most - 1) ?? [])]
  const board = turn.board[OPP].flat().map((u) => u.text ?? u.name)

  const reply = ([group, locs]: Option): Reply => {
    const plays = group.map((i, k): [Held, number] => [hand[i], locs[k]]).sort((a, b) => a[0][1] - b[0][1]) // cheap cards first
    const names = plays.map(([card]) => card[0])
    const texts = [...names, ...board]
    const matters = texts.some((t) => USES_HAND.has(t)) || hand.some((c) => c[0] === 'Black Cat')
    return {
      name: names.join(' + ') || 'nothing',
      cards: plays.map(([[name, cost, power], l]) => [name, power, l, cost]),
      discards: 0,
      hand: matters ? hand.filter((_, i) => !group.includes(i)).sort(order) : [],
      seed: texts.some((t) => ON_REVEAL[t]) ? luck.seed() : 0,
    }
  }
  if (luck.random() < RANDOM_SPOT) return reply(luck.choice(options.get(most)!))

  let best: Reply = NOTHING, top = [-Infinity, -Infinity]
  for (const option of luck.sample(choices, Math.min(TRIES, choices.length)).map(reply)) {
    const result = resolve(turn, [], option, new Chance()).totals()
    const lead = -leader(result, turn.locations)
    const margin = result.reduce((total, [m, o]) => total + Math.max(-10, Math.min(10, o - m)), 0)
    if (lead > top[0] || (lead === top[0] && margin > top[1])) [best, top] = [option, [lead, margin]]
  }
  return best
}

/** One reply per hand. Each hand gets its own dice, so the work can be split up. */
export const replies = (turn: Turn, hands: Held[][], energy: number, seed: number, first = 0): Reply[] =>
  hands.map((hand, i) => respond(turn, hand, energy, new Luck(seed * 100_003 + first + i)))

/** Merge equal replies into [chance, reply], likeliest first. */
export function merge(found: Reply[]): Belief[] {
  const count = new Map<string, [number, Reply]>()
  for (const reply of found) {
    const key = JSON.stringify(reply), old = count.get(key)
    if (old) old[0]++
    else count.set(key, [1, reply])
  }
  return [...count.values()].sort((a, b) => b[0] - a[0]).map(([n, reply]) => [n / found.length, reply])
}
