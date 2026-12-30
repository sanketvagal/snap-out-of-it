/** Turns engine state into what the board shows. */
import { Game, leader, NOTHING } from './engine/game.ts'
import { Chance, outcomes } from './engine/luck.ts'
import { record, type Step } from './engine/record.ts'
import { costOf, held } from './engine/rules.ts'
import { judge, legalPlays } from './engine/solver.ts'
import type { Belief, Play, Reply, Turn } from './engine/types.ts'
import { ME, OPP } from './engine/types.ts'
import { boardAt } from './reveal.ts'

export interface Shown {
  name: string
  power: number
  order?: number // set for cards placed this turn
  id?: number // set during and after the reveal
  down?: boolean // face down
  mark?: 'flip' | 'new' | 'up' | 'down' // what just happened to it
}
export interface Spot {
  cards: [mine: Shown[], theirs: Shown[]]
  totals: [mine: number, theirs: number]
}

export function spots(game: Game): Spot[] {
  const totals = game.totals()
  return totals.map((total, loc) => {
    const row = (side: 0 | 1) => game.shown(side, loc).map(([u, power]) => ({ name: u.name, power }))
    return { cards: [row(ME), row(OPP)], totals: total }
  })
}

/** The board now, with the cards placed so far still face down for scoring. */
export function planned(turn: Turn, plays: Play[]): Spot[] {
  return typed(new Game(turn, new Chance(), NOTHING), turn, plays)
}

/** A board typed in by hand, with a play from the solver on top. */
export function typed(game: Game, turn: Turn, plays: Play[]): Spot[] {
  const board = spots(game)
  plays.forEach(([name, loc], i) => board[loc].cards[ME].push({ name, power: held(turn, name)[2], order: i + 1 }))
  return board
}

export interface Ending {
  board: Spot[]
  steps: Step[] // how it got there
  result: number // 1 win, -1 loss, 0 tie
  chance: number // of winning against this reply, over every random effect
  against: number // of winning against everything they could have done
  threats: Threat[]
}
export interface Threat {
  reply: Reply
  chance: number // that they do this and it beats me
}

/** Replies that beat this play, likeliest first. */
export function threatsTo(turn: Turn, plays: Play[], beliefs: Belief[]): Threat[] {
  return beliefs
    .map(([p, reply]) => ({ reply, chance: p * (1 - judge(turn, plays, reply)[0]) }))
    .filter((t) => t.chance > 1e-9)
    .sort((a, b) => b.chance - a.chance)
}

/** Play the turn out, picking one of the random outcomes. */
export function finish(turn: Turn, plays: Play[], reply: Reply, beliefs: Belief[], roll = Math.random()): Ending {
  const games = outcomes((chance) => record(turn, plays, reply, chance), 500)
  let left = roll
  const { game, steps } = (games.find(([p]) => (left -= p) < 0) ?? games[0])[1]
  const threats = threatsTo(turn, plays, beliefs)
  const against = 1 - threats.reduce((total, t) => total + t.chance, 0)
  const board = boardAt(steps, steps.length - 1).map((spot) => ({ ...spot, cards: spot.cards.map((row) => row.map((card) => ({ ...card, mark: undefined }))) as Spot['cards'] }))
  return { board, steps, result: leader(game.totals(), turn.locations), chance: judge(turn, plays, reply)[0], against, threats }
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
