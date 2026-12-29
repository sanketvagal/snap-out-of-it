/** The rules for one final turn. A port of coach/engine.py: tests/engine.test.ts compares them. */
import { ON_REVEAL } from './effects.ts'
import { Chance, Luck } from './luck.ts'
import { capacity, CARDS, costOf, NO_ABILITY, ONGOING, ACTIVE } from './rules.ts'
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
  hand: string[]
  pile: string[]
  handPower: Record<string, number>
  oppHand: Held[]
  oppPile: Held[]
  oppLast: Unit | null = null
  myLast: Unit | null = null
  gone = new Set<number>()
  used: Set<number>
  destroyed: number
  destroyedPower: number
  oppDiscards: number

  constructor(turn: Turn, chance: Chance, reply: Reply) {
    this.turn = turn
    this.chance = chance
    this.luck = new Luck(reply.seed)
    this.board = turn.board.map((side) =>
      side.map((loc) => loc.map((u) => new Unit(u.name, u.power, u.cost, true, u.text, u.base))))
    this.hand = [...turn.hand]
    this.pile = [...turn.discarded]
    this.handPower = { ...turn.handPower }
    this.oppHand = [...reply.hand]
    this.oppPile = [...turn.oppDiscarded]
    this.oppLast = this.board[OPP].flat().find((u) => u.name === turn.oppLast) ?? null
    this.destroyed = turn.destroyed
    this.destroyedPower = turn.destroyedPower
    this.oppDiscards = turn.oppDiscards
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
  cost(name: string) {
    return costOf(this.turn, name, this.destroyed)
  }
  power(name: string) {
    return CARDS[name][1] + (this.handPower[name] ?? 0)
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
  /** Discard one of these hand positions at random. Returns the card's name. */
  discard(options: number[]): string | null {
    if (!options.length || this.turn.locations.includes('Tokyo 2099')) return null
    const [name] = this.hand.splice(this.chance.pick(options), 1)
    this.pile.push(name)
    return name
  }
  discardHighest(value: (name: string) => number) {
    if (!this.hand.length) return
    const values = this.hand.map(value)
    const top = Math.max(...values)
    this.discard(values.flatMap((v, i) => (v === top ? [i] : [])))
  }
  revive(name: string, loc: number) {
    this.pile.splice(this.pile.indexOf(name), 1)
    this.board[ME][loc].push(new Unit(name, this.power(name)))
    this.filled(ME, loc)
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
  /** The opponent discards one card from hand. */
  oppDiscard(held: Held): boolean {
    const at = this.oppHand.indexOf(held)
    if (at < 0 || this.turn.locations.includes('Tokyo 2099')) return false
    const [name, cost, power] = held
    this.oppHand.splice(at, 1)
    this.oppDiscards++
    const open = LOCS.filter((l) => this.room(OPP, l))
    if (name === 'Apocalypse') this.oppHand.push([name, cost, power + 4])
    else if (name === 'Weapon H') this.oppHand.push([name, Math.max(cost - 2, 0), power])
    else if (name === 'Proxima Midnight' && open.length) {
      const totals = open.map((l) => sum(this.powers(l)[OPP]))
      this.add(OPP, open[totals.indexOf(Math.min(...totals))], name, power, cost)
    } else {
      this.oppPile.push(held)
      if (name === 'Swarm') for (let i = 0; i < 2 && this.oppHand.length < HAND_LIMIT; i++) this.oppHand.push([name, 0, power])
    }
    return true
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
  /** What my own cards do. The opponent's are in effects.ts. */
  onReveal(text: string, loc: number) {
    if (text === 'Blade') this.discard(this.hand.length ? [this.hand.length - 1] : [])
    else if (text === 'Sword Master') this.discardHighest((c) => this.power(c))
    else if (text === 'Lady Sif') this.discardHighest((c) => this.cost(c))
    else if (text === 'Gambit') {
      const enemies = this.everyone(OPP)
      if (this.discard(this.hand.map((_, i) => i)) && enemies.length) {
        const [at, enemy] = this.chance.pick(enemies)
        this.destroy(OPP, at, enemy)
      }
    } else if (text === 'Ghost Rider') {
      if (this.pile.length && this.room(ME, loc)) this.revive(this.chance.pick(this.pile), loc)
    } else if (text === 'Hela') {
      const byCost = new Map<number, string[]>()
      for (const card of this.pile) byCost.set(this.cost(card), [...(byCost.get(this.cost(card)) ?? []), card])
      for (const cost of [...byCost.keys()].sort((a, b) => a - b)) {
        const card = this.chance.pick(byCost.get(cost)!)
        const open = LOCS.filter((l) => this.room(ME, l))
        if (open.length) this.revive(card, this.chance.pick(open))
      }
    }
  }
  /** Run a card's On Reveal, as many times as it repeats here. */
  trigger(side: Side, loc: number, unit: Unit) {
    const place = this.place(loc)
    if (place === 'Knowhere' || place === 'Deep Space') return
    const times = 1 + (place === 'Kamar-Taj' ? 1 : 0) + this.ongoing('Wong', side, loc)
    for (let i = 0; i < times; i++) {
      if (this.ongoing('Cosmo', ME, loc) || this.ongoing('Cosmo', OPP, loc)) return
      if (side === ME) this.onReveal(unit.text, loc)
      else ON_REVEAL[unit.text]?.(this, loc, unit)
    }
  }
  reveal(side: Side, loc: number, unit: Unit, playedHere: number) {
    const place = this.place(loc)
    unit.revealed = true
    if (place === 'Proscenium' || (place === "Josie's" && playedHere >= 2)) unit.power += 2
    this.filled(side, loc)
    this.trigger(side, loc, unit)
    if (side === ME) this.myLast = unit
    else this.oppLast = unit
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
        if (side === ME) this.hand.push(unit.name)
        break
      case 'Cloning Vats':
        if (side === ME) this.hand.push(unit.name)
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
      } else if (place === 'Ta Lo' && this.hand.length) {
        const name = this.chance.pick(this.hand)
        this.handPower[name] = (this.handPower[name] ?? 0) + 1
      }
    }
    for (const [loc, unit] of this.everyone(OPP)) {
      if (!['Isca the Unbeaten', 'Adam Warlock', 'Attuma'].includes(unit.text)) continue
      const [mine, theirs] = this.powers(loc).map(sum)
      if (unit.text === 'Isca the Unbeaten') {
        if (theirs < mine) unit.power *= 2
      } else if (unit.text === 'Adam Warlock') {
        if (theirs <= mine) unit.power++
      } else {
        const shown = this.shown(OPP, loc)
        const own = shown.find(([u]) => u === unit)?.[1] ?? -Infinity
        const weaker = shown.filter(([u, p]) => u !== unit && p < own).map(([u]) => u)
        if (weaker.length) this.destroy(OPP, loc, this.luck.choice(weaker))
      }
    }
    for (let left = this.hand.filter((c) => c === 'Black Cat').length; left > 0; left--) this.discard([this.hand.indexOf('Black Cat')])
  }
  endOfGame() {
    for (const [loc, unit] of this.everyone(ME))
      if (unit.text === 'Dracula' && this.place(loc) !== 'Deep Space') {
        const eaten = this.discard(this.hand.map((_, i) => i))
        if (eaten) unit.power += this.power(eaten)
      }
    for (const [loc, unit] of this.everyone(OPP))
      if (unit.text === 'Dracula' && this.place(loc) !== 'Deep Space' && this.oppHand.length) {
        const eaten = this.luck.choice(this.oppHand)
        if (this.oppDiscard(eaten)) unit.power += eaten[2]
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
      const held = side === ME ? this.hand.length : this.oppHand.length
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
        const own = this.selfBoost(unit.text, here.length, enemies, held)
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
  selfBoost(text: string, here: number, enemies: number, held: number): number {
    switch (text) {
      case 'Morbius': return 2 * this.oppDiscards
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
    game.hand.splice(game.hand.indexOf(name), 1)
    const unit = new Unit(name, game.power(name), costOf(turn, name), false)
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
    if (side === OPP) game.oppDiscards += reply.discards
  }
  game.endOfTurn()
  game.endOfGame()
  return game
}
