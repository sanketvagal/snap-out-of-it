/** Same generator as coach/luck.py, so both engines make the same random choices. */
export class Luck {
  state: number
  constructor(seed: number) {
    this.state = seed | 0
  }
  random(): number {
    this.state = (this.state + 0x6d2b79f5) | 0
    let t = this.state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  seed(): number {
    return Math.floor(this.random() * 2 ** 32)
  }
  choice<T>(options: T[]): T {
    return options[Math.floor(this.random() * options.length)]
  }
  sample<T>(options: T[], count: number): T[] {
    const pool = [...options]
    return Array.from({ length: count }, () => pool.splice(Math.floor(this.random() * pool.length), 1)[0])
  }
}

/** Replays one path through my random choices and records how many options each had. */
export class Chance {
  path: number[]
  widths: number[] = []
  constructor(path: number[] = []) {
    this.path = path
  }
  pick<T>(options: T[]): T {
    if (options.length === 1) return options[0]
    const i = this.widths.length
    this.widths.push(options.length)
    return options[i < this.path.length ? this.path[i] : 0]
  }
}

/** Picks at random instead of replaying a path. */
class Dice extends Chance {
  luck: Luck
  constructor(luck: Luck) {
    super()
    this.luck = luck
  }
  pick<T>(options: T[]): T {
    return options.length === 1 ? options[0] : this.luck.choice(options)
  }
}

/** Every way the random choices can go, with its probability. Past `limit` ways, a random sample of them. */
export function outcomes<T>(run: (chance: Chance) => T, limit = Infinity): [number, T][] {
  const found: [number, T][] = []
  const stack: number[][] = [[]]
  while (stack.length) {
    if (found.length + stack.length > limit) {
      const luck = new Luck(1)
      return Array.from({ length: limit }, () => [1 / limit, run(new Dice(luck))])
    }
    const path = stack.pop()!
    const chance = new Chance(path)
    const result = run(chance)
    found.push([chance.widths.reduce((p, w) => p / w, 1), result])
    const taken = [...path, ...Array(chance.widths.length - path.length).fill(0)]
    for (let i = path.length; i < taken.length; i++)
      for (let k = 1; k < chance.widths[i]; k++) stack.push([...taken.slice(0, i), k])
  }
  return found
}

/** All ways to choose `count` of these, in the order Python's itertools gives them. */
export function combinations<T>(options: T[], count: number): T[][] {
  if (!count) return [[]]
  return options.flatMap((first, i) => combinations(options.slice(i + 1), count - 1).map((rest) => [first, ...rest]))
}
