/** Cards I have put down this turn but not confirmed. They use Energy, and I can still take them back. */
import { isLegal } from './engine/solver.ts'
import type { Play, Turn } from './engine/types.ts'
import { ME } from './engine/types.ts'
import { draw, keepUp, play } from './live.ts'
import { toTurn, type Setup } from './setup.ts'

export interface Plan {
  setup: Setup
  plays: Play[]
  advice: boolean // the plays came from the solver
}

/** The plays after putting a card at a location. `order` says which play to move, or null for a new card. */
export function putAt(turn: Turn, plays: Play[], name: string, loc: number, order: number | null): Play[] | null {
  if (order && plays[order - 1][1] === loc) return null
  const next: Play[] = order ? plays.map((old, i) => (i === order - 1 ? [name, loc] : old)) : [...plays, [name, loc]]
  return isLegal(turn, next) ? next : null
}

/** The cards still in my hand, with their place in it. The same card can be there twice. */
export function handLeft(setup: Setup, plays: Play[]): { name: string; at: number }[] {
  const placed = plays.map(([name]) => name)
  return setup.hand.map(({ name }, at) => ({ name, at })).filter(({ name }) => {
    const i = placed.indexOf(name)
    if (i >= 0) placed.splice(i, 1)
    return i < 0
  })
}

/** Puts down a card from my hand, or straight from my deck. Null if I can't play it there. */
export function place({ setup, plays }: Plan, name: string, loc: number, order: number | null = null): Plan | null {
  const drawn = order || handLeft(setup, plays).some((c) => c.name === name) ? setup : keepUp(setup, (s) => draw(s, name))
  const next = putAt(toTurn(drawn), plays, name, loc, order)
  return next && { setup: drawn, plays: next, advice: false }
}

/** Keeps the plays that are still legal, in order. */
export const fit = (turn: Turn, plays: Play[]) =>
  plays.reduce<Play[]>((kept, next) => (isLegal(turn, [...kept, next]) ? [...kept, next] : kept), [])

export function takeBack(plan: Plan, order: number): Plan {
  return { ...plan, plays: fit(toTurn(plan.setup), plan.plays.filter((_, i) => i !== order - 1)), advice: false }
}

/** Changes the match. The cards I put down stay, but the solver's don't, because its answer may be wrong now. */
export function edit({ setup, plays, advice }: Plan, update: (s: Setup) => Setup): Plan {
  const next = keepUp(setup, update)
  return { setup: next, plays: advice ? [] : fit(toTurn(next), plays), advice: false }
}

/** Makes the cards I put down part of the board. */
export const confirm = ({ setup, plays }: Plan): Plan => ({
  setup: keepUp(setup, (s) => plays.reduce((now, [name, loc]) => play(now, ME, loc, name), s)), plays: [], advice: false,
})
