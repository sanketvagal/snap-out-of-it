/** Turns engine state into what the board shows. */
import { Game, leader, resolve } from './engine/game.ts'
import { Chance, outcomes } from './engine/luck.ts'
import { costOf } from './engine/rules.ts'
import { judge, legalPlays } from './engine/solver.ts'
import type { Belief, Play, Reply, Turn } from './engine/types.ts'
import { ME, OPP } from './engine/types.ts'

export interface Shown {
  name: string
  power: number
  order?: number // set for cards placed this turn
}
export interface Spot {
  cards: [mine: Shown[], theirs: Shown[]]
  totals: [mine: number, theirs: number]
}

const NOTHING: Reply = { name: 'nothing', cards: [], discards: 0, hand: [], seed: 0 }

export function spots(game: Game): Spot[] {
  const totals = game.totals()
  return totals.map((total, loc) => {
    const row = (side: 0 | 1) => game.shown(side, loc).map(([u, power]) => ({ name: u.name, power }))
    return { cards: [row(ME), row(OPP)], totals: total }
  })
}

/** The board now, with the cards placed so far still face down for scoring. */
export function planned(turn: Turn, plays: Play[]): Spot[] {
  const board = spots(new Game(turn, new Chance(), NOTHING))
  const game = new Game(turn, new Chance(), NOTHING)
  plays.forEach(([name, loc], i) => board[loc].cards[ME].push({ name, power: game.power(name), order: i + 1 }))
  return board
}

export interface Ending {
  board: Spot[]
  result: number // 1 win, -1 loss, 0 tie
  chance: number // of winning against this reply, over every random effect
  against: number // of winning against everything they could have done
  threats: { reply: Reply; chance: number }[] // likeliest replies that beat it
}

/** Play the turn out, picking one of the random outcomes. */
export function finish(turn: Turn, plays: Play[], reply: Reply, beliefs: Belief[], roll = Math.random()): Ending {
  const games = outcomes((chance) => resolve(turn, plays, reply, chance))
  let left = roll
  const game = (games.find(([p]) => (left -= p) < 0) ?? games[0])[1]
  let against = 0
  const threats: Ending['threats'] = []
  for (const [p, other] of beliefs) {
    const [won] = judge(turn, plays, other)
    against += p * won
    if (won < 1) threats.push({ reply: other, chance: p * (1 - won) })
  }
  threats.sort((a, b) => b.chance - a.chance)
  return { board: spots(game), result: leader(game.totals(), turn.locations), chance: judge(turn, plays, reply)[0], against, threats }
}

export const energyLeft = (turn: Turn, plays: Play[]) => plays.reduce((left, [name]) => left - costOf(turn, name), turn.energy)

/** Answers "can I add this card here?" with the solver's own list of legal plays. */
export function legality(turn: Turn) {
  const legal = new Set(legalPlays(turn).map((plays) => JSON.stringify(plays)))
  return (plays: Play[]) => legal.has(JSON.stringify(plays))
}

const NAMES = ['left', 'middle', 'right']
export const describe = (plays: Play[]) => plays.length ? plays.map(([name, loc]) => `${name} ${NAMES[loc]}`).join(', ') : 'Play nothing'
export const describeReply = (reply: Reply) => describe(reply.cards.map(([name, , loc]) => [name, loc]))

/** Rounds down near 100% so "always" is only said when it's true. */
export function percent(p: number): string {
  if (p > 0.9999999) return '100%'
  return `${Math.min(p * 100, 99.9).toFixed(1)}%`
}
