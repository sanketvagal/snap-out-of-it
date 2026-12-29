/** Splits the solver's work across a few threads so the page never freezes. */
import { merge } from '../engine/opponent.ts'
import { compare, legalPlays, placement, type Ranked } from '../engine/solver.ts'
import type { Belief, Held, Reply, Turn } from '../engine/types.ts'
import type { Job } from './worker.ts'
import SolverWorker from './worker.ts?worker'

export interface Solution {
  ranked: Ranked[]
  tried: number
  ms: number
}
type Progress = (done: number) => void

const BIG = 400_000 // above this many plays times replies, try every play on a sample first
const SAMPLE = 200_000
const KEEP = 60

class Pool {
  workers = Array.from({ length: Math.min(8, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)) }, () => new SolverWorker())

  tell(job: Job) {
    for (const worker of this.workers) worker.postMessage(job)
  }

  /** Runs every job and returns the answers in order. */
  map<T>(jobs: Job[], progress: Progress): Promise<T[]> {
    const answers: T[] = []
    let next = 0, done = 0
    return new Promise((resolve, reject) => {
      if (!jobs.length) resolve(answers)
      for (const worker of this.workers) {
        let current = 0
        const feed = () => {
          if (next < jobs.length) worker.postMessage(jobs[(current = next++)])
        }
        worker.onerror = (event) => reject(new Error(event.message || 'The solver could not start'))
        worker.onmessage = ({ data }: MessageEvent<T>) => {
          answers[current] = data
          progress(++done / jobs.length)
          if (done === jobs.length) resolve(answers)
          else feed()
        }
        feed()
      }
    })
  }

  close() {
    for (const worker of this.workers) worker.terminate()
  }
}

const batches = <T>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

async function using<T>(work: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = new Pool()
  try {
    return await work(pool)
  } finally {
    pool.close()
  }
}

/** What the opponent would do with each of these hands. */
export const answer = (turn: Turn, hands: Held[][], energy: number, progress: Progress): Promise<Belief[]> =>
  using(async (pool) => {
    const jobs = batches(hands, 25).map((part, i): Job => ({ kind: 'reply', turn, hands: part, energy, first: i * 25 }))
    return merge((await pool.map<Reply[]>(jobs, progress)).flat())
  })

/** Ranks every legal play. */
export const solve = (turn: Turn, beliefs: Belief[], progress: Progress): Promise<Solution> =>
  using(async (pool) => {
    const start = performance.now()
    let plays = legalPlays(turn)
    const tried = plays.length, big = tried * beliefs.length > BIG
    const step = big ? Math.ceil((tried * beliefs.length) / SAMPLE) : 1
    const few = beliefs.filter((_, i) => i % step === 0)
    pool.tell({ kind: 'start', turn, beliefs, few })

    const run = async (quick: boolean, from: number, to: number) => {
      const jobs = batches(plays, big && quick ? 25 : 4).map((part): Job => ({ kind: 'score', plays: part, quick }))
      const best = new Map<string, Ranked>()
      for (const found of (await pool.map<Ranked[]>(jobs, (p) => progress(from + p * (to - from)))).flat()) {
        const key = placement(found.plays), old = best.get(key)
        if (!old || compare(found, old) < 0) best.set(key, found)
      }
      return [...best.values()].sort(compare)
    }
    if (big) plays = (await run(true, 0, 0.5)).slice(0, KEEP).map((r) => r.plays)
    return { ranked: await run(false, big ? 0.5 : 0, 1), tried, ms: performance.now() - start }
  })
