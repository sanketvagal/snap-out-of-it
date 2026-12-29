export const ME = 0, OPP = 1
export const SLOTS = 4, HAND_LIMIT = 7

export type Side = 0 | 1
export type Play = [name: string, loc: number]
export type Held = [name: string, cost: number, power: number]
export type Totals = [mine: number, theirs: number][]

export interface CardSpec {
  name: string
  power: number
  cost?: number | null
  text?: string | null
  base?: number | null
  created?: boolean // not from anyone's deck
}

export interface Turn {
  board: CardSpec[][][] // board[side][location]
  hand: string[]
  energy: number
  locations: string[]
  discarded: string[]
  destroyed: number
  destroyedPower: number
  discards: number // how often I discarded, for Morbius
  oppDiscards: number
  oppDiscarded: Held[]
  last: string | null // the last card I played
  oppLast: string | null
  lastTurn: number[]
  oppPlayed: number // how many cards they played last turn
  used: [side: number, loc: number][]
  handCost: Record<string, number>
  handPower: Record<string, number>
  number: number
}

export interface Reply {
  name: string
  cards: [name: string, power: number, loc: number, cost?: number][]
  discards: number
  hand: Held[]
  seed: number
  unspent: number // Energy they had left
}

export type Belief = [chance: number, reply: Reply]
