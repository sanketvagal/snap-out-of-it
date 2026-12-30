/** Makes a picture for a card or location out of its name, so the same name always looks the same. */
import { Luck } from './engine/luck.ts'

export interface Art {
  hue: number // main color, in degrees
  second: number // color it fades to
  shapes: string // an SVG path in a 100 by 100 box
  lines: boolean // draw the path as lines instead of filling it
}

function hash(text: string): number {
  let h = 2166136261
  for (const letter of text) h = Math.imul(h ^ letter.codePointAt(0)!, 16777619)
  return h
}

const point = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`
const around = (x: number, y: number, r: number, angle: number) => point(x + r * Math.cos(angle), y + r * Math.sin(angle))
const TURN = Math.PI * 2

type Draw = (luck: Luck) => string
const between = (luck: Luck, low: number, high: number) => low + luck.random() * (high - low)
const times = (count: number, draw: (i: number) => string) => Array.from({ length: count }, (_, i) => draw(i)).join('')

const rays: Draw = (luck) => {
  const x = between(luck, 20, 80), y = between(luck, 25, 75), count = Math.floor(between(luck, 7, 13)), start = luck.random()
  return times(count, (i) => {
    const angle = start + (i / count) * TURN
    return `M${point(x, y)}L${around(x, y, 150, angle)}L${around(x, y, 150, angle + TURN / count / 2)}Z`
  })
}
const shards: Draw = (luck) => times(7, () => {
  const x = between(luck, 0, 100), y = between(luck, 0, 100), angle = luck.random() * TURN, long = between(luck, 25, 60)
  return `M${around(x, y, long, angle)}L${around(x, y, 9, angle + TURN / 4)}L${around(x, y, long / 2, angle + TURN / 2)}L${around(x, y, 9, angle - TURN / 4)}Z`
})
const skyline: Draw = (luck) => times(9, (i) => {
  const top = between(luck, 25, 80)
  return `M${point(i * 12 - 3, 100)}V${top.toFixed(1)}h9V100Z`
})
const rings: Draw = (luck) => {
  const x = between(luck, 25, 75), y = between(luck, 25, 75), gap = between(luck, 9, 14)
  return times(8, (i) => {
    const r = ((i + 1) * gap).toFixed(1)
    return `M${point(x - +r, y)}a${r} ${r} 0 1 0 ${+r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`
  })
}
const waves: Draw = (luck) => {
  const tall = between(luck, 6, 16), wide = between(luck, 18, 34)
  return times(9, (i) => `M-10 ${i * 13}q${point(wide / 2, -tall)} ${point(wide, 0)}${`t${point(wide, 0)}`.repeat(6)}`)
}
const bolts: Draw = (luck) => times(5, (i) => {
  let x = i * 22 + between(luck, -6, 10)
  return `M${point(x, -5)}` + times(6, (step) => `L${point((x += between(luck, -14, 14)), step * 20 + 12)}`)
})

const FILLED = [rays, shards, skyline]
const LINES = [rings, waves, bolts]

export function artFor(name: string): Art {
  const luck = new Luck(hash(name))
  const hue = Math.floor(luck.random() * 360)
  const second = (hue + Math.floor(between(luck, 35, 110))) % 360
  const draw = luck.choice([...FILLED, ...LINES])
  return { hue, second, shapes: draw(luck), lines: LINES.includes(draw) }
}
