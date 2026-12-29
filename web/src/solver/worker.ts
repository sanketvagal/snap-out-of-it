import { score } from '../engine/solver.ts'
import type { Belief, Play, Turn } from '../engine/types.ts'

export type Job = { start: { turn: Turn; beliefs: Belief[] } } | { plays: Play[][] }

let setup: { turn: Turn; beliefs: Belief[] }

self.onmessage = ({ data }: MessageEvent<Job>) => {
  if ('start' in data) setup = data.start
  else self.postMessage(score(setup.turn, data.plays, setup.beliefs))
}
