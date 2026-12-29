import { replies } from '../engine/opponent.ts'
import { score } from '../engine/solver.ts'
import type { Belief, Held, Play, Turn } from '../engine/types.ts'

export type Job =
  | { kind: 'start'; turn: Turn; beliefs: Belief[]; few: Belief[] }
  | { kind: 'score'; plays: Play[][]; quick: boolean }
  | { kind: 'reply'; turn: Turn; hands: Held[][]; energy: number; first: number }

let turn: Turn, beliefs: Belief[], few: Belief[]

self.onmessage = ({ data }: MessageEvent<Job>) => {
  if (data.kind === 'start') ({ turn, beliefs, few } = data)
  else if (data.kind === 'score') self.postMessage(data.quick ? score(turn, data.plays, few, 8) : score(turn, data.plays, beliefs))
  else self.postMessage(replies(data.turn, data.hands, data.energy, 0, data.first))
}
