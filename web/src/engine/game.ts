/** The rules for one final turn. A port of coach/engine.py: tests/engine.test.ts compares them. */
import { ON_REVEAL } from './effects.ts'
import { Chance, combinations, Luck } from './luck.ts'
import { AFTER_PLAY, END_OF_GAME, END_OF_TURN, ON_DESTROY, ON_DISCARD, ON_MOVE, type Here } from './triggers.ts'
import { ACTIVE, allows, capacity, CARDS, costOf, HAS_REVEAL, held, NO_ABILITY, ONGOING, price } from './rules.ts'
import type { Held, Play, Reply, Side, Totals, Turn } from './types.ts'
import { HAND_LIMIT, ME, OPP, SLOTS } from './types.ts'

const LOCS = [0, 1, 2]
const SIDES: Side[] = [ME, OPP]
const TEAM_BOOSTS = new Set(['Blue Marvel', 'Ka-Zar', 'Patriot', 'Captain America', 'Cerebro', 'Ozymandias'])
const LOCAL = new Set(['Typhoid Mary', 'Man-Thing', 'U.S. Agent', 'Jack Flag', 'Diamondback'])
export const UNKNOWN: Held = ['Unknown card', 3, 3] // stands in for a card nobody can predict
const NEXT_CARD = new Set(['Forge', 'Stick', 'Shuri', 'Zero']) // they change the next card their owner plays
const FLAT_POWER: Record<string, number> = {
  Xandar: 1, Nidavellir: 5, Necrosha: -2, 'Negative Zone': -3, 'Sewer System': -1,
}
const foe = (side: Side) => (1 - side) as Side
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

export class Unit {
  name: string
  power: number
  cost: number | null
  revealed: boolean
  text: string
  base: number
  created: boolean
  side: Side
  fresh = false // played this turn
  moved = false // moved this turn
  spent = false // has used something it can only do once
  constructor(
    name: string, power: number, side: Side, cost?: number | null, revealed = true,
    text?: string | null, base?: number | null, created = false,
  ) {
    const card = CARDS[name]
    this.name = name
    this.power = power
    this.cost = cost ?? card?.[0] ?? null
    this.revealed = revealed
    this.text = text ?? name
    this.base = base ?? card?.[1] ?? power
    this.created = created || !card
    this.side = side
  }
}

export class Game {
  turn: Turn
  chance: Chance
  luck: Luck
  board: Unit[][][]
  hands: Held[][]
  piles: Held[][]
  discards: number[]
  last: (Unit | null)[]
  waiting: (Unit | null)[] // the cards played just before this turn
  gone = new Set<number>()
  used: Set<number>
  destroyed: number
  destroyedPower: number
  unspent: number[]
  moves = [0, 0] // for Hydra Stomper
  nextBonus = [0, 0] // Forge and Stick
  nextDouble: (number | null)[] = [null, null] // Shuri: the location where it counts
  nextBlank = [false, false] // Zero
  repeating: Unit[] = [] // cards whose On Reveal is running
  played = [0, 0] // cards played this turn

  constructor(turn: Turn, chance: Chance, reply: Reply) {
    this.turn = turn
    this.chance = chance
    this.luck = new Luck(reply.seed)
    this.board = SIDES.map((side) =>
      turn.board[side].map((loc) => loc.map((u) => new Unit(u.name, u.power, side, u.cost, true, u.text, u.base, u.created))))
    this.unspent = [turn.energy, reply.unspent]
    this.hands = [turn.hand.map((c) => held(turn, c)), [...reply.hand]]
    this.piles = [turn.discarded.map((c) => held(turn, c)), [...turn.oppDiscarded]]
    this.discards = [turn.discards, turn.oppDiscards]
    this.last = [turn.last, turn.oppLast].map((name, side) => this.board[side].flat().find((u) => u.name === name) ?? null)
    this.destroyed = turn.destroyed
    this.destroyedPower = turn.destroyedPower
    this.used = new Set(turn.used.map(([side, loc]) => side * 3 + loc))
    for (const side of SIDES)
      for (const loc of LOCS) if (this.board[side][loc].length >= SLOTS) this.used.add(side * 3 + loc) // a full Clubhouse was already used
    this.waiting = [...this.last]
    for (const side of SIDES)
      for (const loc of LOCS)
        for (const u of this.board[side][loc]) if (u === this.last[side] && NEXT_CARD.has(u.text)) this.trigger(side, loc, u)
  }

  // --- basics ---
  place(loc: number) {
    return this.turn.locations[loc]
  }
  /** Is there an empty slot? Enough to play or move a card here. */
  space(side: Side, loc: number) {
    return !this.gone.has(loc) && this.board[side][loc].length < capacity(this.turn, loc)
  }
  /** Can a card be added here in some other way? */
  room(side: Side, loc: number) {
    return this.space(side, loc) && !this.locked(loc) && !this.ongoingAnywhere('Stardust', ME) && !this.ongoingAnywhere('Stardust', OPP)
  }
  locked(loc: number) {
    return this.ongoing('Professor X', ME, loc) + this.ongoing('Professor X', OPP, loc) > 0
  }
  /** Give a card Power, or take it away. */
  boost(unit: Unit, amount: number) {
    if (amount > 0) {
      if (unit.text === 'Superior Iron Man') amount *= 2
      if (unit.text === 'Sebastian Shaw') amount += 2
      for (const loc of this.board[unit.side]) for (const u of loc) if (u.text === 'Venus' && u.revealed && u !== unit) amount++
    } else if (amount < 0) {
      if (unit.text === 'Colossus') return
      amount *= 2 ** this.ongoingAnywhere('Scorpion Brand New Day', foe(unit.side))
    }
    unit.power += amount
  }
  lead(side: Side, loc: number) {
    const totals = this.powers(loc).map(sum)
    return totals[side] - totals[1 - side]
  }
  /** Does this player have the card with the highest Power? */
  hasStrongest(side: Side) {
    const top = SIDES.map((s) => Math.max(-99, ...LOCS.flatMap((loc) => this.powers(loc)[s])))
    return top[side] > top[1 - side]
  }
  seen(side: Side, loc: number) {
    return this.board[side][loc].filter((u) => u.revealed)
  }
  everyone(side: Side): [number, Unit][] {
    const found: [number, Unit][] = []
    for (const loc of LOCS) for (const u of this.board[side][loc]) if (u.revealed) found.push([loc, u])
    return found
  }
  cost(side: Side, card: Held) {
    return price(this.turn, side, card, this.destroyed)
  }
  /** A random choice made by one side's card. Mine are all played out, theirs come from the seed. */
  pick<T>(side: Side, options: T[]): T {
    return side === ME ? this.chance.pick(options) : this.luck.choice(options)
  }
  pickSome<T>(side: Side, options: T[], most: number): T[] {
    const count = Math.min(most, options.length)
    if (side === OPP) return this.luck.sample(options, count)
    return count ? this.chance.pick(combinations(options, count)) : []
  }
  /** How often this card's Ongoing applies here. */
  ongoingTimes(side: Side, loc: number, unit: Unit) {
    const place = this.place(loc)
    if (place === 'Deep Space' || place === 'Isle of Silence') return 0
    let times = 1
    for (const u of this.board[side][loc]) if (u.text === 'Onslaught' && u.revealed && u !== unit) times++
    return place === "Onslaught's Citadel" ? 2 * times : times
  }
  /** How often this Ongoing applies here in total, for one side. */
  ongoing(text: string, side: Side, loc: number) {
    let times = 0
    for (const u of this.board[side][loc]) if (u.text === text && u.revealed) times += this.ongoingTimes(side, loc, u)
    return times
  }
  ongoingAnywhere(text: string, side: Side) {
    return this.ongoing(text, side, 0) + this.ongoing(text, side, 1) + this.ongoing(text, side, 2)
  }
  isOngoing(unit: Unit) {
    return ONGOING.has(unit.text)
  }
  shown(side: Side, loc: number): [Unit, number][] {
    const powers = this.powers(loc)[side]
    return this.seen(side, loc).map((u, i) => [u, powers[i]])
  }

  // --- actions ---
  /** Discard one card from hand. False if nothing can be discarded. */
  discard(side: Side, index: number): boolean {
    if (this.turn.locations.includes('Tokyo 2099')) return false
    const [card] = this.hands[side].splice(index, 1)
    this.discards[side]++
    const effect = ON_DISCARD[card[0]]
    if (effect) effect(this, side, card)
    else this.piles[side].push(card)
    return true
  }
  /** Add a card to hand. */
  take(side: Side, card: Held) {
    if (this.hands[side].length < HAND_LIMIT) this.hands[side].push(card)
  }
  boostHand(side: Side, amount: number) {
    this.hands[side] = this.hands[side].map(([name, cost, power]) => [name, cost, power + amount])
  }
  /** Put a copy of a card into hand, at its printed cost and Power. */
  draw(side: Side, unit: Unit) {
    this.take(side, [unit.name, ...(CARDS[unit.name] ?? [unit.cost ?? 0, unit.base])])
  }
  /** Take a card off the board. False if it wasn't here. */
  leave(side: Side, loc: number, unit: Unit): boolean {
    const at = this.board[side][loc].indexOf(unit)
    if (at >= 0) this.board[side][loc].splice(at, 1)
    return at >= 0
  }
  /** Return a card to its owner's hand. False if the hand is full. */
  pullBack(side: Side, loc: number, unit: Unit): boolean {
    if (this.hands[side].length >= HAND_LIMIT || !this.leave(side, loc, unit)) return false
    this.hands[side].push([unit.name, unit.cost ?? 0, unit.power])
    return true
  }
  destroy(side: Side, loc: number, unit: Unit) {
    if (
      this.place(loc) === 'Wakanda' || this.locked(loc) || this.ongoing('Armor', ME, loc) || this.ongoing('Armor', OPP, loc) ||
      unit.text === 'Colossus' || ((unit.cost === 1 || unit.cost === 6) && this.ongoingAnywhere('Caiera', side)) ||
      !this.leave(side, loc, unit)
    ) return
    this.destroyed++
    this.destroyedPower += unit.power
    if (this.works(loc)) ON_DESTROY[unit.text]?.(this, side, loc, unit)
  }
  /** Put a card here without playing it, so its On Reveal doesn't happen. */
  add(side: Side, loc: number, name: string, power: number, cost: number | null = 1, text?: string, created = true) {
    if (!this.room(side, loc)) return
    this.board[side][loc].push(new Unit(name, power, side, cost, true, text, null, created))
    this.filled(side, loc)
  }
  copy(unit: Unit) {
    return new Unit(unit.name, unit.power, unit.side, unit.cost, true, unit.text, unit.base, true)
  }
  move(side: Side, loc: number, unit: Unit, to: number) {
    if (
      this.place(loc) === 'Island Prison' || !this.space(side, to) || unit.text === 'Colossus' ||
      this.ongoing('Mercury', foe(side), loc) || !this.leave(side, loc, unit)
    ) return
    this.board[side][to].push(unit)
    unit.moved = true
    this.moves[side]++
    if (this.place(to) === 'Fisk Tower') this.boost(unit, -4)
    if (this.place(to) === "K'un-Lun") this.boost(unit, 2)
    if (unit.revealed && this.works(to)) ON_MOVE[unit.text]?.(this, side, loc, unit, to)
    for (const either of SIDES)
      for (const watcher of this.seen(either, to)) {
        if (watcher.text === 'Kraven' && watcher !== unit) this.boost(watcher, 2)
        else if (watcher.text === 'Kingpin' && either !== side) this.boost(unit, -2)
      }
    this.filled(side, to)
  }
  switchSides(loc: number, unit: Unit) {
    const side = unit.side
    if (!this.room(foe(side), loc) || !this.leave(side, loc, unit)) return
    this.board[foe(side)][loc].push(unit)
    unit.side = foe(side)
  }
  /** Does card text work here? Ongoing and On Reveal check more places than this. */
  works(loc: number) {
    return this.place(loc) !== 'Deep Space'
  }
  /** Locations a card here could move to. */
  exits(side: Side, loc: number) {
    return LOCS.filter((l) => l !== loc && this.space(side, l))
  }
  elsewhere(side: Side, loc: number) {
    return LOCS.filter((l) => l !== loc && this.room(side, l))
  }
  once(side: Side, loc: number) {
    if (this.used.has(side * 3 + loc)) return false
    this.used.add(side * 3 + loc)
    return true
  }
  filled(side: Side, loc: number) {
    if (this.seen(side, loc).length < SLOTS) return
    if (this.place(loc) === 'Clubhouse' && this.once(side, loc)) {
      for (const [other, unit] of this.everyone(side)) if (other !== loc) this.boost(unit, 1)
    } else if (this.place(loc) === 'Our Lady of Saints') {
      this.board[side][loc] = [new Unit('Symbiote', sum(this.board[side][loc].map((u) => u.power)), side)]
    }
  }

  // --- revealing ---
  /** Run a card's On Reveal, as many times as it repeats here. */
  trigger(side: Side, loc: number, unit: Unit) {
    const place = this.place(loc)
    if (place === 'Knowhere' || place === 'Deep Space' || this.repeating.includes(unit)) return // Odin and Misery would repeat each other forever
    this.repeating.push(unit)
    const times = 1 + (place === 'Kamar-Taj' ? 1 : 0) + this.ongoing('Wong', side, loc) +
      (unit.cost === 1 ? this.ongoing('Joaquin Torres Falcon II', side, loc) : 0)
    for (let i = 0; i < times; i++) {
      if (this.ongoing('Cosmo', ME, loc) || this.ongoing('Cosmo', OPP, loc)) break
      ON_REVEAL[unit.text]?.(this, side, loc, unit)
    }
    this.repeating.splice(this.repeating.indexOf(unit), 1)
  }
  reveal(side: Side, loc: number, unit: Unit, playedHere: number) {
    const place = this.place(loc)
    unit.revealed = true
    if (place === 'Proscenium' || (place === "Josie's" && playedHere >= 2)) this.boost(unit, 2)
    const bonus = this.nextBonus[side]
    this.nextBonus[side] = 0
    this.boost(unit, bonus)
    if (this.nextBlank[side]) unit.text = ''
    if (this.nextDouble[side] === loc) this.boost(unit, unit.power)
    this.nextBlank[side] = false
    this.nextDouble[side] = null
    for (const at of LOCS)
      for (const ally of this.board[side][at]) {
        if (!ally.revealed || ally === unit) continue
        if (ally.text === 'Jeff the Baby Dolphin!?' && at === loc) this.boost(unit, 1)
        else if (ally.text === 'Galacta' && at !== loc && !ally.spent) {
          ally.spent = true
          this.boost(unit, 2)
        }
      }
    if (unit.text === 'Scorpion Brand New Day') // reductions they already have are doubled too
      for (const [, enemy] of this.everyone(foe(side)))
        enemy.power -= Math.max(0, enemy.base - enemy.power) * this.ongoingTimes(side, loc, unit)
    this.filled(side, loc)
    this.trigger(side, loc, unit)
    this.last[side] = unit
    const watchers: [Side, number, Unit][] = []
    for (const s of SIDES)
      for (const at of LOCS) for (const u of this.board[s][at]) if (u !== unit && u.revealed && AFTER_PLAY[u.text]) watchers.push([s, at, u])
    for (const [s, at, u] of watchers)
      if (this.works(at) && this.board[s][at].includes(u)) AFTER_PLAY[u.text]?.(this, s, at, u, loc, unit)
    if (this.board[side][loc].includes(unit)) this.afterPlay(side, loc, unit)
  }
  afterPlay(side: Side, loc: number, unit: Unit) {
    const place = this.place(loc)
    const here = this.board[side][loc]
    switch (place) {
      case 'Altar of Death': case "Death's Domain":
        this.destroy(side, loc, unit)
        break
      case 'Vormir':
        if (this.once(side, loc)) this.destroy(side, loc, unit)
        break
      case 'Danger Room':
        if (this.chance.pick([0, 1, 2, 3]) === 0) this.destroy(side, loc, unit)
        break
      case "Shuri's Lab":
        this.boost(unit, unit.power)
        break
      case 'Quantum Realm':
        unit.power = 2
        break
      case "Luke's Bar":
        this.leave(side, loc, unit)
        this.draw(side, unit)
        break
      case 'Cloning Vats':
        this.draw(side, unit)
        break
      case 'Bar Sinister':
        while (this.room(side, loc)) here.push(this.copy(unit))
        break
      case 'Crimson Citadel':
        if (this.once(side, loc)) {
          const enemies = this.everyone(foe(side))
          if (enemies.length) {
            this.boost(this.chance.pick(enemies)[1], -2)
            this.boost(unit, 2)
          }
        }
        break
      case 'Castle Zemo':
        if (this.once(side, loc)) this.switchSides(loc, unit)
        break
      case 'Sinister London': {
        const spots = this.elsewhere(side, loc)
        if (spots.length) {
          const to = this.chance.pick(spots)
          this.board[side][to].push(this.copy(unit))
          this.filled(side, to)
        }
        break
      }
      case 'Spider Island': case "Aunt May's":
        if (place === 'Spider Island' || this.once(side, loc)) {
          if (place === "Aunt May's") this.boost(unit, 3)
          const spots = this.exits(side, loc)
          if (spots.length) this.move(side, loc, unit, this.chance.pick(spots))
        }
    }
    for (const to of LOCS)
      if (this.place(to) === 'Asteroid M' && to !== loc && this.board[side][loc].includes(unit) && [3, 4].includes(this.knownCost(unit))) {
        this.move(side, loc, unit, to)
        break
      }
  }

  // --- end of turn and end of game ---
  endOfTurn() {
    for (const loc of LOCS) {
      const place = this.place(loc)
      if (!ACTIVE.has(place)) continue
      const here = [...this.board[ME][loc], ...this.board[OPP][loc]]
      const shown = this.powers(loc).flat()
      const low = Math.min(...shown)
      if (place === 'Muir Island') for (const u of here) this.boost(u, 1)
      else if (place === 'Jotunheim') for (const u of here) this.boost(u, -1)
      else if (place === 'Boardwalk') here.forEach((u, i) => shown[i] === low && this.boost(u, 1))
      else if (place === 'Madripoor' && here.length) {
        const top = Math.max(...here.map((u) => this.knownCost(u)))
        for (const u of here) if (u.cost === top) this.boost(u, 2)
      } else if (place === 'Warrior Falls' && here.length > 1) {
        const mine = this.board[ME][loc].length
        here.forEach((u, i) => shown[i] === low && this.destroy(i < mine ? ME : OPP, loc, u))
      } else if (place === 'Yggdrasil') {
        const other = this.chance.pick(LOCS.filter((l) => l !== loc))
        for (const side of SIDES) for (const u of this.board[side][other]) this.boost(u, 1)
      } else if (place === 'Great Web') {
        const side = this.chance.pick(SIDES)
        const movable = this.everyone(side).filter(([l]) => l !== loc && this.place(l) !== 'Island Prison')
        if (movable.length && this.space(side, loc)) {
          const [start, unit] = this.chance.pick(movable)
          this.move(side, start, unit, loc)
        }
      } else if (place === 'Ta Lo')
        for (const side of SIDES) {
          const hand = this.hands[side]
          if (!hand.length) continue
          const i = this.pick(side, [...hand.keys()])
          hand[i] = [hand[i][0], hand[i][1], hand[i][2] + 1]
        }
    }
    this.run(END_OF_TURN)
    for (const side of SIDES)
      for (let left = this.hands[side].filter(([c]) => c === 'Black Cat').length; left > 0; left--)
        this.discard(side, this.hands[side].findIndex(([c]) => c === 'Black Cat'))
    for (const side of SIDES)
      for (const card of this.hands[side].filter(([c]) => c === 'Makkari')) {
        const open = LOCS.filter((l) => this.room(side, l))
        if (!open.length) continue
        this.hands[side].splice(this.hands[side].indexOf(card), 1)
        this.add(side, this.pick(side, open), card[0], card[2], card[1], undefined, false)
      }
  }
  endOfGame() {
    this.run(END_OF_GAME)
  }
  run(table: Here) {
    for (const side of SIDES) {
      if (!this.board[side].some((here) => here.some((u) => table[u.text]))) continue
      for (const [loc, unit] of this.everyone(side))
        if (this.works(loc) && this.board[side][loc].includes(unit)) table[unit.text]?.(this, side, loc, unit)
    }
  }

  // --- scoring ---
  knownCost(unit: Unit): number {
    if (unit.cost === null) throw new Error(`These locations need the cost of ${unit.name}`)
    return unit.cost
  }
  /** Shown Power of each revealed card here: [mine, theirs]. */
  powers(loc: number, cerebro = true): number[][] {
    const place = this.place(loc)
    const cards = [this.seen(ME, loc), this.seen(OPP, loc)]
    const local: { source: Unit; times: number }[] = []
    for (const side of SIDES)
      for (const u of cards[side]) if (LOCAL.has(u.text)) local.push({ source: u, times: this.ongoingTimes(side, loc, u) })
    let rows = SIDES.map((side) => {
      const here = cards[side], enemies = cards[1 - side].length
      let blue = 0, kazar = 0, patriot = 0, captain = 0, brains = 0, rocks = 0
      if (this.board[side].some((l) => l.some((u) => TEAM_BOOSTS.has(u.text)))) {
        blue = this.ongoingAnywhere('Blue Marvel', side)
        kazar = this.ongoingAnywhere('Ka-Zar', side)
        patriot = this.ongoingAnywhere('Patriot', side)
        captain = this.ongoing('Captain America', side, loc)
        brains = cerebro ? this.ongoingAnywhere('Cerebro', side) : 0
        rocks = 3 * this.ongoingAnywhere('Ozymandias', side)
      }
      let bonus = (FLAT_POWER[place] ?? 0) + 2 * this.ongoing('Red Skull', foe(side), loc)
      if (place === 'Atlantis' && here.length === 1) bonus += 5
      if (place === 'Smithsonian Museum') bonus += here.filter((u) => this.isOngoing(u)).length
      const row = here.map((unit) => {
        let power = unit.power + bonus + blue + (unit.cost === 1 ? kazar : 0)
        if (unit.text === 'Blue Marvel') power -= this.ongoingTimes(side, loc, unit)
        if (patriot && (NO_ABILITY.has(unit.name) || !unit.text)) power += 2 * patriot
        if (captain && this.isOngoing(unit) && unit.text !== 'Captain America') power += 2 * captain
        const own = this.selfBoost(side, unit, here.length, enemies)
        if (own) power += own * this.ongoingTimes(side, loc, unit)
        if (place === 'Lake Hellas' && this.knownCost(unit) === 1) power += 2
        if (place === 'Washington D.C.' && NO_ABILITY.has(unit.name)) power += 3
        if (unit.name === 'Rock') power += rocks
        for (const { source, times } of local) power += times * this.localBoost(source, unit)
        if (unit.text === 'Superior Iron Man') power += Math.max(0, power - unit.power) * this.ongoingTimes(side, loc, unit)
        return power
      })
      if (!brains) return row
      const team = LOCS.flatMap((l) => {
        const plain = this.powers(l, false)[side]
        return this.seen(side, l).map((u, i): [Unit, number] => [u, plain[i]])
      }).filter(([u]) => u.text !== 'Cerebro')
      const top = Math.max(...team.map(([, p]) => p))
      return row.map((p, i) => (team.some(([u, q]) => u === here[i] && q === top) ? p + 3 * brains : p))
    })
    const both = rows.flat()
    if (!both.length) return rows
    if (place === 'Monster Metropolis' || place === 'Throne Room') {
      const top = Math.max(...both)
      rows = rows.map((row) => row.map((p) => (p !== top ? p : place === 'Throne Room' ? 2 * p : p + 3)))
    } else if (place === 'Throne of Doom') {
      const top = Math.max(...cards.flat().map((u) => this.knownCost(u)))
      rows = rows.map((row, side) => row.map((p, i) => (cards[side][i].cost === top ? p + 5 : p)))
    }
    return rows
  }
  /** What a card like Typhoid Mary adds to another card at its location. */
  localBoost(source: Unit, unit: Unit): number {
    const ally = source.side === unit.side && source !== unit
    switch (source.text) {
      case 'Typhoid Mary': return ally ? -2 : 0
      case 'Man-Thing': return unit.cost !== null && unit.cost <= 3 ? -2 : 0
      case 'U.S. Agent': return unit.cost !== null && unit.cost >= 4 ? -3 : 0
      case 'Jack Flag': return ally && unit.power > unit.base ? 2 : 0
      case 'Diamondback': return source.side !== unit.side && unit.power < unit.base ? -2 : 0
    }
    return 0
  }
  /** What a card's own Ongoing adds to it. */
  selfBoost(side: Side, unit: Unit, here: number, enemies: number): number {
    const held = this.hands[side].length
    switch (unit.text) {
      case 'Morbius': return 2 * this.discards[side]
      case 'Knull': return this.destroyedPower
      case 'Devil Dinosaur': return 2 * held
      case 'Punisher': return enemies
      case 'Strong Guy': return held <= 1 ? 6 : 0
      case 'Namor': return here === 1 ? 6 : 0
      case 'Ant Man': return here === SLOTS ? 4 : 0
      case 'Lizard': return enemies === SLOTS ? -4 : 0
      case 'Gorr the God Butcher': return 2 * [...this.everyone(ME), ...this.everyone(OPP)].filter(([, u]) => HAS_REVEAL.has(u.text)).length
      case 'Dazzler': return 2 * this.board[side].filter((l) => l.length === SLOTS).length
      case 'Ronan the Accuser': return 2 * this.hands[1 - side].length
      case 'Darkhawk': return 2 * Math.max(0, 9 - this.turn.number) // 12 cards, 3 drawn first, then 1 a turn
      case 'Hydra Stomper': return this.moves[side]
      case 'Goliath': return this.everyone(side).filter(([, u]) => u !== unit && this.isOngoing(u)).length
      case 'Orka': return here === 1 ? 7 : 0
      case 'Mojo': return here === SLOTS && enemies === SLOTS ? 6 : 0
      case 'Ajax': return [...this.everyone(ME), ...this.everyone(OPP)].filter(([, u]) => u.power < u.base).length
    }
    return 0
  }
  totals(): Totals {
    const rows = LOCS.map((loc) => this.powers(loc))
    const base = rows.map((row) => row.map(sum))
    const plain = base.map((b) => [...b])
    LOCS.forEach((loc) => {
      const [mine, theirs] = rows[loc].map((r) => r.length)
      if (this.place(loc) === 'Mojoworld' && mine !== theirs) base[loc][mine > theirs ? ME : OPP] += 100
    })
    for (const side of SIDES) {
      const fantastic = LOCS.map((l) => this.ongoing('Mister Fantastic', side, l))
      const klaw = LOCS.map((l) => this.ongoing('Klaw', side, l))
      for (const loc of LOCS) {
        base[loc][side] += 3 * ((fantastic[loc - 1] ?? 0) + (fantastic[loc + 1] ?? 0)) + 6 * (klaw[loc - 1] ?? 0)
        base[loc][side] *= 2 ** this.ongoing('Iron Man', side, loc)
      }
      if (!this.ongoingAnywhere('Starbrand', foe(side)) && !this.ongoingAnywhere('Omega Red', side)) continue
      const brand = LOCS.map((l) => this.ongoing('Starbrand', foe(side), l))
      for (const loc of LOCS) {
        base[loc][side] += 3 * (sum(brand) - brand[loc])
        for (const other of LOCS)
          if (other !== loc && plain[other][side] > plain[other][1 - side]) base[loc][side] += 3 * this.ongoing('Omega Red', side, other)
      }
    }
    const final = base.map((b) => [...b])
    for (const loc of LOCS) {
      const place = this.place(loc)
      for (const other of LOCS) {
        if (other === loc) continue
        if (place === 'The Nexus') for (const side of SIDES) final[other][side] += base[loc][side]
        else if ((place === 'Baxter Building' || (place === 'Crown City' && Math.abs(other - loc) === 1)) && base[loc][ME] !== base[loc][OPP])
          final[other][base[loc][ME] > base[loc][OPP] ? ME : OPP] += 4
      }
    }
    for (const side of SIDES)
      if (this.ongoingAnywhere('The Living Tribunal', side)) {
        const share = sum(final.map((f) => f[side])) / 3
        for (const f of final) f[side] = share
      }
    return final.map((f, loc) => (this.gone.has(loc) ? [0, 0] : [f[0], f[1]]))
  }
}

/** 1 if I am winning, -1 if they are, 0 if it is a true tie. */
export function leader(result: Totals, places: string[]): number {
  let won = 0, lead = 0
  result.forEach(([m, o], i) => {
    if (places[i] === 'Cancun') return
    won += Math.sign(m - o) * (places[i] === 'Bar With No Name' ? -1 : 1)
    lead += m - o
  })
  return Math.sign(won || lead)
}

/** My lead at my second safest location, because two locations win the game. */
export function cushion(result: Totals, places: string[]): number {
  const leads = result
    .flatMap(([m, o], i) => (places[i] === 'Cancun' ? [] : [(m - o) * (places[i] === 'Bar With No Name' ? -1 : 1)]))
    .sort((a, b) => a - b)
  return leads.length > 1 ? leads[leads.length - 2] : leads[0]
}

/** Called before the first reveal, after each one, and when the turn is over. It must not change the game. */
export type Watch = (game: Game, kind: 'start' | 'reveal' | 'end', unit: Unit | null) => void

/** Play the whole turn and return the finished game. */
export function resolve(turn: Turn, plays: Play[], reply: Reply, chance: Chance, watch?: Watch): Game {
  const game = new Game(turn, chance, reply)
  const ahead = leader(game.totals(), turn.locations) // whoever is winning reveals first
  const queue: [number, Unit][][] = [[], []]
  for (const [name, loc] of plays) {
    game.hands[ME].splice(game.hands[ME].findIndex(([c]) => c === name), 1)
    const unit = new Unit(name, held(turn, name)[2], ME, costOf(turn, name), false)
    unit.fresh = true
    game.unspent[ME] -= unit.cost!
    game.board[ME][loc].push(unit)
    queue[ME].push([loc, unit])
  }
  for (const [name, power, loc, cost] of reply.cards)
    if (game.space(OPP, loc)) {
      const unit = new Unit(name, power, OPP, cost, false)
      unit.fresh = true
      game.board[OPP][loc].push(unit)
      queue[OPP].push([loc, unit])
    }
  game.played = queue.map((q) => q.length)
  const first: Side = ahead ? (ahead > 0 ? ME : OPP) : queue[ME].length && queue[OPP].length ? chance.pick(SIDES) : ME
  watch?.(game, 'start', null)
  for (const side of [first, (1 - first) as Side]) {
    let shown: Unit | null = null // reported late, so their discards show up with their last card
    for (const [loc, unit] of queue[side]) {
      if (shown) watch?.(game, 'reveal', shown)
      shown = null
      const now = game.board[side].findIndex((here) => here.includes(unit)) // Juggernaut may have moved it
      if (now < 0) continue
      game.reveal(side, now, unit, queue[side].filter(([l]) => l === loc).length)
      shown = unit
    }
    if (side === OPP) game.discards[OPP] += reply.discards
    if (shown) watch?.(game, 'reveal', shown)
  }
  game.endOfTurn()
  game.endOfGame()
  watch?.(game, 'end', null)
  return game
}

/** Locations with room where this card can be played. solver.ts checks Energy and Morag. */
export function openSpots(turn: Turn, side: Side, card: Held): number[] {
  const [name, , power] = card
  if (name === 'The Infinaut' && (side === OPP || turn.lastTurn.length)) return [] // assume they played last turn
  if (name === 'Ebony Maw') return [] // never after turn 3
  const space = LOCS.filter((l) => turn.board[side][l].length < capacity(turn, l))
  const has = (either: number, l: number, text: string) => turn.board[either][l].some((u) => (u.text ?? u.name) === text)
  if (LOCS.some((l) => has(side, l, 'War Machine'))) return space
  const cost = price(turn, side, card, turn.destroyed)
  const found = space.filter((l) =>
    allows(turn, l, cost, power) &&
    !(name === 'Giganto' && l > 0) &&
    !(side === ME && turn.locations[l] === 'Brooklyn Bridge' && turn.lastTurn.includes(l)) &&
    !(name === 'Sentry' && l === 2) &&
    !(name === 'Cull Obsidian' && !turn.board[side][l].some((u) => (u.cost ?? CARDS[u.name]?.[0]) === 1)) &&
    !(name === 'Ikari' && !turn.board[1 - side][l].some((u) => u.power < (u.base ?? CARDS[u.name]?.[1] ?? u.power))) &&
    !has(side, l, 'Ebony Maw') &&
    !SIDES.some((s) => has(s, l, 'Professor X') || (cost >= 4 && has(s, l, 'Goose'))))
  if (name !== 'Crossbones' || !found.length) return found
  const now = new Game(turn, new Chance(), NOTHING).totals()
  return found.filter((l) => now[l][side] > now[l][1 - side])
}

export const NOTHING: Reply = { name: 'nothing', cards: [], discards: 0, hand: [], seed: 0, unspent: 0 }
