/** Splits the solver's work across a few threads so the page never freezes. */
import { compare, legalPlays, placement, type Ranked } from '../engine/solver.ts'
import type { Belief, Turn } from '../engine/types.ts'
import SolverWorker from './worker.ts?worker'

export interface Solution {
  ranked: Ranked[]
  tried: number
  ms: number
}

const BATCH = 6

export function solve(turn: Turn, beliefs: Belief[], progress: (done: number) => void): Promise<Solution> {
  const start = performance.now()
  const options = legalPlays(turn)
  const best = new Map<string, Ranked>()
  const size = Math.min(8, Math.max(1, (navigator.hardwareConcurrency || 4) - 1))
  const workers = Array.from({ length: size }, () => new SolverWorker())
  let next = 0, done = 0

  return new Promise<Solution>((resolve, reject) => {
    for (const worker of workers) {
      let sent = 0
      const feed = () => {
        const plays = options.slice(next, next + BATCH)
        next += sent = plays.length
        if (sent) worker.postMessage({ plays })
      }
      worker.onerror = (event) => reject(new Error(event.message || 'The solver could not start'))
      worker.onmessage = ({ data }: MessageEvent<Ranked[]>) => {
        for (const found of data) {
          const key = placement(found.plays), old = best.get(key)
          if (!old || compare(found, old) < 0) best.set(key, found)
        }
        done += sent
        progress(done / options.length)
        if (done === options.length)
          resolve({ ranked: [...best.values()].sort(compare), tried: options.length, ms: performance.now() - start })
        else feed()
      }
      worker.postMessage({ start: { turn, beliefs } })
      feed()
    }
  }).finally(() => workers.forEach((w) => w.terminate()))
}
