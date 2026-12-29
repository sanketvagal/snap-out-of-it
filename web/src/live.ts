/** Keeping up with a match as it's played: my saved deck, and cards being drawn, played, moved and destroyed. */
import IDS from './data/ids.json' with { type: 'json' }
import { CARDS } from './engine/rules.ts'
import type { Side } from './engine/types.ts'
import { HAND_LIMIT, ME, OPP } from './engine/types.ts'
import { current, editLane, isToken, setAt, toTurn, type BoardCard, type Setup } from './setup.ts'

export const DECK_SIZE = 12

const plain = (text: string) => text.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '')
const names = Object.keys(CARDS)
const BY_NAME = new Map([
  ...names.map((name) => [plain(name.replace(/^The /, '')), name] as const),
  ...Object.entries(IDS).map(([id, name]) => [plain(id), name] as const),
  ...names.map((name) => [plain(name), name] as const),
])

/** Reads a deck copied from the game, or a plain list of names. */
export function readDeck(text: string): { cards: string[]; missing: string[] } {
  const cards = new Set<string>(), missing = new Set<string>()
  const add = (text: string) => {
    const name = BY_NAME.get(plain(text))
    if (name) cards.add(name)
    else missing.add(text)
  }
  // The game writes "# (3) Blade" for each card, then a code with the same cards.
  for (const line of text.split('\n')) {
    const [, comment, cost, rest] = line.match(/^\s*(#?)\s*(\(\d+\))?\s*(.*?)\s*$/)!
    if (/^[\w+/=-]{20,}$/.test(rest) && !BY_NAME.has(plain(rest))) fromCode(rest).forEach(add)
    else if (cost || BY_NAME.has(plain(rest))) add(rest)
    else if (!comment) rest.split(',').map((name) => name.trim()).filter(Boolean).forEach(add)
  }
  return { cards: [...cards].slice(0, DECK_SIZE), missing: cards.size < DECK_SIZE ? [...missing] : [] }
}

/** Card ids in a deck code, or none if this isn't one. */
function fromCode(code: string): string[] {
  try {
    const deck = JSON.parse(atob(code)) as { Cards?: { CardDefId?: unknown }[] }
    return (deck.Cards ?? []).map((c) => c.CardDefId).filter((id) => typeof id === 'string')
  } catch {
    return []
  }
}

export type Place = 'deck' | 'hand' | 'board' | 'discarded' | 'destroyed'

export function whereIs(s: Setup, name: string): Place {
  if (s.hand.some((c) => c.name === name)) return 'hand'
  if (s.board[ME].flat().some((c) => c.name === name)) return 'board'
  if (s.discarded.includes(name)) return 'discarded'
  return s.gone.includes(name) ? 'destroyed' : 'deck'
}

const without = (list: string[], name: string) => list.filter((n) => n !== name)

/** Puts a card from my deck in my hand, or takes it back out. */
export function draw(s: Setup, name: string): Setup {
  if (whereIs(s, name) === 'hand') return { ...s, hand: s.hand.filter((c) => c.name !== name) }
  if (s.hand.length >= HAND_LIMIT) return s
  return { ...s, hand: [...s.hand, { name, cost: null }], discarded: without(s.discarded, name), gone: without(s.gone, name) }
}

export function discard(s: Setup, name: string): Setup {
  const index = s.hand.findIndex((c) => c.name === name)
  return { ...s, hand: s.hand.filter((_, i) => i !== index), discarded: name in CARDS ? [...s.discarded, name] : s.discarded }
}

/** Puts a card on the board. If it was in my hand, it leaves it. */
export function play(s: Setup, side: Side, loc: number, name: string): Setup {
  const card: BoardCard = { name, shown: null, ...(isToken(name) ? { created: true } : {}) }
  const next = editLane(s, side, loc, (cards) => [...cards, card])
  const index = side === ME ? s.hand.findIndex((c) => c.name === name) : -1
  return {
    ...next,
    hand: s.hand.filter((_, i) => i !== index),
    last: isToken(name) ? s.last : setAt(s.last, side, name),
  }
}

export const remove = (s: Setup, side: Side, loc: number, index: number) =>
  editLane(s, side, loc, (cards) => cards.filter((_, i) => i !== index))

export function move(s: Setup, side: Side, from: number, index: number, to: number): Setup {
  const card = s.board[side][from][index]
  return editLane(remove(s, side, from, index), side, to, (cards) => [...cards, card])
}

export function destroy(s: Setup, side: Side, loc: number, index: number, power: number): Setup {
  const { name, created } = s.board[side][loc][index]
  const real = name in CARDS && !created
  return {
    ...remove(s, side, loc, index),
    destroyed: s.destroyed + 1,
    destroyedPower: s.destroyedPower + Math.max(0, power),
    gone: real && side === ME ? [...without(s.gone, name), name] : s.gone,
    seen: real && side === OPP ? [...without(s.seen, name), name] : s.seen,
  }
}

/**
 * Makes a change without freezing the Power that was typed earlier. If a card was set to 5 and
 * Blue Marvel comes down later, the game shows 6, so this does too.
 */
export function keepUp(s: Setup, change: (s: Setup) => Setup): Setup {
  const before = toTurn(s), own = new Map<BoardCard, number>()
  s.board.forEach((side, k) => side.forEach((loc, l) => loc.forEach((c, i) => {
    if (c.shown !== null) own.set(c, before.board[k][l][i].power)
  })))
  const next = change(s)
  if (next === s || !next.board.flat(2).some((c) => own.has(c))) return next
  const turn = toTurn(next)
  next.board.forEach((side, k) => side.forEach((loc, l) => loc.forEach((c, i) => {
    turn.board[k][l][i].power = own.get(c) ?? turn.board[k][l][i].power
  })))
  const game = current(next, turn)
  const board = next.board.map((side, k) => side.map((loc, l) => {
    const powers = game.powers(l)[k]
    return loc.map((c, i) => (own.has(c) && c.shown !== powers[i] ? { ...c, shown: powers[i] } : c))
  }))
  return { ...next, board }
}

const KEY = 'snap-out-of-it-deck'

export function loadDeck(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((name) => name in CARDS).slice(0, DECK_SIZE) : []
  } catch {
    return []
  }
}

export function saveDeck(deck: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(deck))
  } catch {
    // same as the board: it still works until the tab closes
  }
}
