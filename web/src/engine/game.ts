/** The rules for one final turn. A port of coach/engine.py: tests/engine.test.ts compares them. */
import { ON_REVEAL } from './effects.ts'
import { Chance, combinations, Luck } from './luck.ts'
import { ACTIVE, allows, capacity, CARDS, costOf, held, NO_ABILITY, ONGOING, price } from './rules.ts'
import type { Held, Play, Reply, Side, Totals, Turn } from './types.ts'
import { HAND_LIMIT, ME, OPP, SLOTS } from './types.ts'

const LOCS = [0, 1, 2]
const SIDES: Side[] = [ME, OPP]
const TEAM_BOOSTS = new Set(['Blue Marvel', 'Ka-Zar', 'Patriot', 'Captain America'])
const FLAT_POWER: Record<string, number> = {
  Xandar: 1, Nidavellir: 5, Necrosha: -2, 'Negative Zone': -3, 'Sewer System': -1,
}
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

export class Unit {
  name: string
  power: number
  cost: number | null
  revealed: boolean
  text: string
  base: number
  constructor(name: string, power: number, cost?: number | null, revealed = true, text?: string | null, base?: number | null) {
    const card = CARDS[name]
    this.name = name
    this.power = power
    this.cost = cost ?? card?.[0] ?? null
    this.revealed = revealed
    this.text = text ?? name
    this.base = base ?? card?.[1] ?? power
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
  gone = new Set<number>()
  used: Set<number>
  destroyed: number
  destroyedPower: number

  constructor(turn: Turn, chance: Chance, reply: Reply) {
    this.turn = turn
    this.chance = chance
    this.luck = new Luck(reply.seed)
    this.board = turn.board.map((side) =>
      side.map((loc) => loc.map((u) => new Unit(u.name, u.power, u.cost, true, u.text, u.base))))
    this.hands = [turn.hand.map((c) => held(turn, c)), [...reply.hand]]
    this.piles = [turn.discarded.map((c) => held(turn, c)), [...turn.oppDiscarded]]
    this.discards = [turn.discards, turn.oppDiscards]
    this.last = [turn.last, turn.oppLast].map((name, side) => this.board[side].flat().find((u) => u.name === name) ?? null)
    this.destroyed = turn.destroyed
    this.destroyedPower = turn.destroyedPower
    this.used = new Set(turn.used.map(([side, loc]) => side * 3 + loc))
    for (const side of SIDES)
      for (const loc of LOCS) if (this.board[side][loc].length >= SLOTS) this.used.add(side * 3 + loc) // a full Clubhouse was already used
  }

  // --- basics ---
  place(loc: number) {
    return this.turn.locations[loc]
  }
  room(side: Side, loc: number) {
    return !this.gone.has(loc) && this.board[side][loc].length < capacity(this.turn, loc)
  }
  seen(side: Side, loc: number) {
    return this.board[side][loc].filter((u) => u.revealed)
  }
  everyone(side: Side): [number, Unit][] {
    return LOCS.flatMap((loc) => this.seen(side, loc).map((u): [number, Unit] => [loc, u]))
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
    const hand = this.hands[side]
    const [card] = hand.splice(index, 1)
    const [name, cost, power] = card
    this.discards[side]++
    const open = LOCS.filter((l) => this.room(side, l))
    if (name === 'Apocalypse') hand.push([name, cost, power + 4])
    else if (name === 'Weapon H') hand.push([name, Math.max(cost - 2, 0), power])
    else if (name === 'Proxima Midnight' && open.length) {
      const totals = open.map((l) => sum(this.powers(l)[side]))
      this.add(side, open[totals.indexOf(Math.min(...totals))], name, power, cost)
    } else {
      this.piles[side].push(card)
      if (name === 'Swarm') for (let i = 0; i < 2 && hand.length < HAND_LIMIT; i++) hand.push([name, 0, power])
    }
    return true
  }
  /** Put a copy of a card into hand, at its printed cost and Power. */
  draw(side: Side, unit: Unit) {
    const [cost, power] = CARDS[unit.name] ?? [unit.cost ?? 0, unit.base]
    if (this.hands[side].length < HAND_LIMIT) this.hands[side].push([unit.name, cost, power])
  }
  destroy(side: Side, loc: number, unit: Unit) {
    if (this.place(loc) === 'Wakanda' || this.ongoing('Armor', ME, loc) || this.ongoing('Armor', OPP, loc)) return
    const at = this.board[side][loc].indexOf(unit)
    if (at < 0) return
    this.board[side][loc].splice(at, 1)
    this.destroyed++
    this.destroyedPower += unit.power
  }
  /** Put a card here without playing it, so its On Reveal doesn't happen. */
  add(side: Side, loc: number, name: string, power: number, cost: number | null = 1, text?: string) {
    if (!this.room(side, loc)) return
    this.board[side][loc].push(new Unit(name, power, cost, true, text))
    this.filled(side, loc)
  }
  move(side: Side, loc: number, unit: Unit, to: number) {
    const at = this.board[side][loc].indexOf(unit)
    if (this.place(loc) === 'Island Prison' || !this.room(side, to) || at < 0) return
    this.board[side][loc].splice(at, 1)
    this.board[side][to].push(unit)
    if (this.place(to) === 'Fisk Tower') unit.power -= 4
    if (this.place(to) === "K'un-Lun") unit.power += 2
    this.filled(side, to)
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
      for (const [other, unit] of this.everyone(side)) if (other !== loc) unit.power++
    } else if (this.place(loc) === 'Our Lady of Saints') {
      this.board[side][loc] = [new Unit('Symbiote', sum(this.board[side][loc].map((u) => u.power)))]
    }
  }

  // --- revealing ---
  /** Run a card's On Reveal, as many times as it repeats here. */
  trigger(side: Side, loc: number, unit: Unit) {
    const place = this.place(loc)
    if (place === 'Knowhere' || place === 'Deep Space') return
    const times = 1 + (place === 'Kamar-Taj' ? 1 : 0) + this.ongoing('Wong', side, loc)
    for (let i = 0; i < times; i++) {
      if (this.ongoing('Cosmo', ME, loc) || this.ongoing('Cosmo', OPP, loc)) return
      ON_REVEAL[unit.text]?.(this, side, loc, unit)
    }
  }
  reveal(side: Side, loc: number, unit: Unit, playedHere: number) {
    const place = this.place(loc)
    unit.revealed = true
    if (place === 'Proscenium' || (place === "Josie's" && playedHere >= 2)) unit.power += 2
    this.filled(side, loc)
    this.trigger(side, loc, unit)
    this.last[side] = unit
    if (this.board[side][loc].includes(unit)) this.afterPlay(side, loc, unit)
  }
  afterPlay(side: Side, loc: number, unit: Unit) {
    const place = this.place(loc)
    const here = this.board[side][loc]
    const take = () => here.splice(here.indexOf(unit), 1)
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
        unit.power *= 2
        break
      case 'Quantum Realm':
        unit.power = 2
        break
      case "Luke's Bar":
        take()
        this.draw(side, unit)
        break
      case 'Cloning Vats':
        this.draw(side, unit)
        break
      case 'Bar Sinister':
        while (this.room(side, loc)) here.push(new Unit(unit.name, unit.power, unit.cost))
        break
      case 'Crimson Citadel':
        if (this.once(side, loc)) {
          const enemies = this.everyone((1 - side) as Side)
          if (enemies.length) {
            this.chance.pick(enemies)[1].power -= 2
            unit.power += 2
          }
        }
        break
      case 'Castle Zemo':
        if (this.once(side, loc) && this.room((1 - side) as Side, loc)) {
          take()
          this.board[1 - side][loc].push(unit)
        }
        break
      case 'Sinister London': {
        const spots = this.elsewhere(side, loc)
        if (spots.length) {
          const to = this.chance.pick(spots)
          this.board[side][to].push(new Unit(unit.name, unit.power, unit.cost))
          this.filled(side, to)
        }
        break
      }
      case 'Spider Island': case "Aunt May's":
        if (place === 'Spider Island' || this.once(side, loc)) {
          if (place === "Aunt May's") unit.power += 3
          const spots = this.elsewhere(side, loc)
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
      if (place === 'Muir Island') for (const u of here) u.power++
      else if (place === 'Jotunheim') for (const u of here) u.power--
      else if (place === 'Boardwalk') here.forEach((u, i) => (u.power += shown[i] === low ? 1 : 0))
      else if (place === 'Madripoor' && here.length) {
        const top = Math.max(...here.map((u) => this.knownCost(u)))
        for (const u of here) if (u.cost === top) u.power += 2
      } else if (place === 'Warrior Falls' && here.length > 1) {
        const mine = this.board[ME][loc].length
        here.forEach((u, i) => shown[i] === low && this.destroy(i < mine ? ME : OPP, loc, u))
      } else if (place === 'Yggdrasil') {
        const other = this.chance.pick(LOCS.filter((l) => l !== loc))
        for (const side of SIDES) for (const u of this.board[side][other]) u.power++
      } else if (place === 'Great Web') {
        const side = this.chance.pick(SIDES)
        const movable = this.everyone(side).filter(([l]) => l !== loc && this.place(l) !== 'Island Prison')
        if (movable.length && this.room(side, loc)) {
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
    for (const side of SIDES)
      for (const [loc, unit] of this.everyone(side)) {
        if (!['Isca the Unbeaten', 'Adam Warlock', 'Attuma'].includes(unit.text)) continue
        const totals = this.powers(loc).map(sum)
        const ahead = totals[side] - totals[1 - side]
        if (unit.text === 'Isca the Unbeaten') {
          if (ahead < 0) unit.power *= 2
        } else if (unit.text === 'Adam Warlock') {
          if (ahead <= 0) unit.power++
        } else {
          const shown = this.shown(side, loc)
          const own = shown.find(([u]) => u === unit)?.[1] ?? -Infinity // another Attuma may have destroyed this one
          const weaker = shown.filter(([, p]) => p < own).map(([u]) => u)
          if (weaker.length) this.destroy(side, loc, this.pick(side, weaker))
        }
      }
    for (const side of SIDES)
      for (let left = this.hands[side].filter(([c]) => c === 'Black Cat').length; left > 0; left--)
        this.discard(side, this.hands[side].findIndex(([c]) => c === 'Black Cat'))
  }
  endOfGame() {
    for (const side of SIDES)
      for (const [loc, unit] of this.everyone(side)) {
        const hand = this.hands[side]
        if (unit.text !== 'Dracula' || this.place(loc) === 'Deep Space' || !hand.length) continue
        const i = this.pick(side, [...hand.keys()])
        const power = hand[i][2]
        if (this.discard(side, i)) unit.power += power
      }
  }

  // --- scoring ---
  knownCost(unit: Unit): number {
    if (unit.cost === null) throw new Error(`These locations need the cost of ${unit.name}`)
    return unit.cost
  }
  /** Shown Power of each revealed card here: [mine, theirs]. */
  powers(loc: number): number[][] {
    const place = this.place(loc)
    const cards = [this.seen(ME, loc), this.seen(OPP, loc)]
    let rows = SIDES.map((side) => {
      const here = cards[side], enemies = cards[1 - side].length
      const inHand = this.hands[side].length
      let blue = 0, kazar = 0, patriot = 0, captain = 0
      if (this.board[side].some((l) => l.some((u) => TEAM_BOOSTS.has(u.text)))) {
        blue = this.ongoingAnywhere('Blue Marvel', side)
        kazar = this.ongoingAnywhere('Ka-Zar', side)
        patriot = this.ongoingAnywhere('Patriot', side)
        captain = this.ongoing('Captain America', side, loc)
      }
      let bonus = (FLAT_POWER[place] ?? 0) + 2 * this.ongoing('Red Skull', (1 - side) as Side, loc)
      if (place === 'Atlantis' && here.length === 1) bonus += 5
      if (place === 'Smithsonian Museum') bonus += here.filter((u) => this.isOngoing(u)).length
      return here.map((unit) => {
        let power = unit.power + bonus + blue + (unit.cost === 1 ? kazar : 0)
        if (unit.text === 'Blue Marvel') power -= this.ongoingTimes(side, loc, unit)
        if (patriot && (NO_ABILITY.has(unit.name) || !unit.text)) power += 2 * patriot
        if (captain && this.isOngoing(unit) && unit.text !== 'Captain America') power += 2 * captain
        const own = this.selfBoost(side, unit.text, here.length, enemies, inHand)
        if (own) power += own * this.ongoingTimes(side, loc, unit)
        if (place === 'Lake Hellas' && this.knownCost(unit) === 1) power += 2
        if (place === 'Washington D.C.' && NO_ABILITY.has(unit.name)) power += 3
        return power
      })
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
  selfBoost(side: Side, text: string, here: number, enemies: number, held: number): number {
    switch (text) {
      case 'Morbius': return 2 * this.discards[side]
      case 'Knull': return this.destroyedPower
      case 'Devil Dinosaur': return 2 * held
      case 'Punisher': return enemies
      case 'Strong Guy': return held <= 1 ? 6 : 0
      case 'Namor': return here === 1 ? 6 : 0
      case 'Ant Man': return here === SLOTS ? 4 : 0
      case 'Lizard': return enemies === SLOTS ? -4 : 0
    }
    return 0
  }
  totals(): Totals {
    const rows = LOCS.map((loc) => this.powers(loc))
    const base = rows.map((row) => row.map(sum))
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

/** Play the whole turn and return the finished game. */
export function resolve(turn: Turn, plays: Play[], reply: Reply, chance: Chance): Game {
  const game = new Game(turn, chance, reply)
  const ahead = leader(game.totals(), turn.locations) // whoever is winning reveals first
  const queue: [number, Unit][][] = [[], []]
  for (const [name, loc] of plays) {
    game.hands[ME].splice(game.hands[ME].findIndex(([c]) => c === name), 1)
    const unit = new Unit(name, held(turn, name)[2], costOf(turn, name), false)
    game.board[ME][loc].push(unit)
    queue[ME].push([loc, unit])
  }
  for (const [name, power, loc, cost] of reply.cards)
    if (game.room(OPP, loc)) {
      const unit = new Unit(name, power, cost, false)
      game.board[OPP][loc].push(unit)
      queue[OPP].push([loc, unit])
    }
  const first: Side = ahead ? (ahead > 0 ? ME : OPP) : queue[ME].length && queue[OPP].length ? chance.pick(SIDES) : ME
  for (const side of [first, (1 - first) as Side]) {
    for (const [loc, unit] of queue[side])
      if (game.board[side][loc].includes(unit)) game.reveal(side, loc, unit, queue[side].filter(([l]) => l === loc).length)
    if (side === OPP) game.discards[OPP] += reply.discards
  }
  game.endOfTurn()
  game.endOfGame()
  return game
}

/** Locations with room where this card can be played. solver.ts checks Energy and Morag. */
export function openSpots(turn: Turn, side: Side, card: Held): number[] {
  const [name, , power] = card
  if (name === 'The Infinaut' && (side === OPP || turn.lastTurn.length)) return [] // assume they played last turn
  const cost = price(turn, side, card, turn.destroyed)
  const found = LOCS.filter((l) =>
    turn.board[side][l].length < capacity(turn, l) &&
    allows(turn, l, cost, power) &&
    !(name === 'Giganto' && l > 0) &&
    !(side === ME && turn.locations[l] === 'Brooklyn Bridge' && turn.lastTurn.includes(l)))
  if (name !== 'Crossbones' || !found.length) return found
  const now = new Game(turn, new Chance(), NOTHING).totals()
  return found.filter((l) => now[l][side] > now[l][1 - side])
}

export const NOTHING: Reply = { name: 'nothing', cards: [], discards: 0, hand: [], seed: 0 }
