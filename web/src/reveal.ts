/** Turns the recorded steps of a turn into what the board shows, and runs through them. */
import { useEffect, useState } from 'preact/hooks'
import type { Step } from './engine/record.ts'
import { ME, OPP } from './engine/types.ts'
import type { Shown, Spot } from './view.ts'

const FIRST = 500 // milliseconds before the first card flips
const EACH = 750
const LAST = 1100 // to see who won each location
const MOST = 5500 // for the whole reveal

/** The board at one step, with a mark on each card that just changed. */
export function boardAt(steps: Step[], at: number): Spot[] {
  const step = steps[at]
  const before = new Map(at > 0 ? steps[at - 1].board.flat(2).map((c) => [c.id, c.power]) : [])
  const mark = (id: number, power: number | null): Shown['mark'] => {
    if (at === 0 || power === null) return undefined
    if (id === step.card) return 'flip'
    const old = before.get(id)
    if (old === undefined || old === null) return 'new'
    return power > old ? 'up' : power < old ? 'down' : undefined
  }
  return step.board.map((sides, loc) => {
    const row = (side: 0 | 1): Shown[] => sides[side].map(({ id, name, power }) => ({ id, name, power: power ?? 0, down: power === null, mark: mark(id, power) }))
    return { cards: [row(ME), row(OPP)], totals: step.totals[loc] }
  })
}

/** Who a location counts for: 1 me, -1 them, 0 nobody. */
export function winnerOf([mine, theirs]: Spot['totals'], place: string): number {
  if (place === 'Cancun') return 0
  return Math.sign(mine - theirs) * (place === 'Bar With No Name' ? -1 : 1)
}

/** How long each step stays up, then how long the winners do before the verdict. */
export function timing(steps: number): number[] {
  const each = Math.min(EACH, (MOST - FIRST - LAST) / (steps - 1))
  return [FIRST, ...Array<number>(steps - 1).fill(each), LAST]
}

export const stillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** `at` is the step being shown, one past the last step while the winners show, and null when it's over. */
export function useReveal(steps: Step[] | undefined) {
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    if (at === null || !steps) return
    const next = setTimeout(() => setAt(at < steps.length ? at + 1 : null), timing(steps.length)[at])
    const skip = () => setAt(null)
    const key = (e: KeyboardEvent) => {
      const shortcut = e.metaKey || e.ctrlKey || e.altKey // such as reloading the page
      if (e.repeat || shortcut || e.key === 'Tab' || e.key === 'Shift') return
      e.preventDefault()
      skip()
    }
    addEventListener('click', skip)
    addEventListener('keydown', key)
    return () => {
      clearTimeout(next)
      removeEventListener('click', skip)
      removeEventListener('keydown', key)
    }
  }, [at, steps])
  return { at, play: () => setAt(stillness() ? null : 0), stop: () => setAt(null) }
}
