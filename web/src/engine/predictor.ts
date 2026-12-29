/** Guesses the opponent's hidden cards. A port of DeckMatch in predictor/models.py. */
import type { Luck } from './luck.ts'
import { CARDS } from './rules.ts'
import type { Held } from './types.ts'

const DECK = 12
const SWAP = 0.45 // share of a known deck they changed
const DOUBT = 0.1 // how much to fall back to plain popularity

const NAMES = Object.keys(CARDS)
const NUMBER = new Map(NAMES.map((name, i) => [name, i]))

export class Predictor {
  count: number
  decks: Uint16Array // DECK columns of `count` card numbers
  prior: Float64Array // log weight of each deck
  share: Float64Array // how popular each card is
  popular: Float64Array // running total of share, for picking a card

  /** File layout: deck count (uint32), 12 columns of card numbers (uint16), then weights (uint8, tenths of a halving). */
  constructor(file: ArrayBuffer) {
    this.count = new DataView(file).getUint32(0, true)
    this.decks = new Uint16Array(file, 4, this.count * DECK)
    this.prior = Float64Array.from(new Uint8Array(file, 4 + this.count * DECK * 2, this.count), (q) => (-q / 10) * Math.LN2)
    this.share = this.spread(this.prior.map(Math.exp))
    let total = 0
    this.popular = this.share.map((s) => (total += s))
  }

  /** The share of decks with each card, given a weight per deck. */
  private spread(weights: Float64Array): Float64Array {
    const found = new Float64Array(NAMES.length)
    const all = weights.reduce((a, b) => a + b, 0)
    this.decks.forEach((card, i) => (found[card] += weights[i % this.count] / all))
    return found
  }

  /** How likely it is that they started from each known deck. */
  private posterior(shown: number[]): Float64Array {
    const gain = new Float64Array(NAMES.length)
    for (const card of shown) {
      const stray = (SWAP * Math.max(this.share[card], 1e-5)) / DECK
      gain[card] = Math.log((1 - SWAP) / DECK + stray) - Math.log(stray)
    }
    const score = this.prior.slice()
    this.decks.forEach((card, i) => (score[i % this.count] += gain[card]))
    const top = score.reduce((a, b) => Math.max(a, b), -Infinity)
    return score.map((s) => Math.exp(s - top))
  }

  /** The chance that each card is still hidden in their deck, likeliest first. */
  predict(names: string[]): [name: string, chance: number][] {
    const shown = known(names)
    const match = this.spread(this.posterior(shown))
    const want = Math.max(0, DECK - shown.length)
    let chance = match.map((m, i) => (shown.includes(i) ? 0 : Math.max((1 - DOUBT) * m + DOUBT * this.share[i], 1e-6)))
    for (let i = 0; i < 20; i++) {
      const scale = want / chance.reduce((a, b) => a + b, 0)
      chance = chance.map((c) => Math.min(c * scale, 0.999))
    }
    return NAMES.map((name, i): [string, number] => [name, chance[i]]).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1])
  }

  /** Hands they could be holding. */
  hands(names: string[], size: number, count: number, luck: Luck): Held[][] {
    const shown = known(names)
    let total = 0
    const upTo = this.posterior(shown).map((w) => (total += w))
    return Array.from({ length: count }, () => {
      const deck = search(upTo, luck.random() * total)
      const cards = Array.from({ length: DECK }, (_, k) => this.decks[k * this.count + deck]).filter((c) => !shown.includes(c))
      const hidden = luck.sample(cards, Math.min(cards.length, Math.max(0, DECK - shown.length)))
      const hand = hidden.slice(0, size)
      for (let i = 0; i < hand.length; i++) {
        if (luck.random() >= DOUBT) continue
        let card: number // they swapped this one for something popular
        do card = search(this.popular, luck.random() * this.popular[this.popular.length - 1])
        while (shown.includes(card) || hidden.includes(card) || hand.includes(card))
        hand[i] = card
      }
      return hand.map((card): Held => [NAMES[card], ...CARDS[NAMES[card]]])
    })
  }
}

const known = (names: string[]) => [...new Set(names)].flatMap((name) => NUMBER.get(name) ?? []).slice(0, DECK)

/** First index whose running total is above x. */
function search(totals: Float64Array, x: number): number {
  let low = 0, high = totals.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    if (totals[mid] > x) high = mid
    else low = mid + 1
  }
  return low
}
