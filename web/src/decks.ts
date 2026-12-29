/** Downloads the known decks once, the first time they are needed. */
import { Predictor } from './engine/predictor.ts'

let loading: Promise<Predictor> | null = null

export function loadPredictor(): Promise<Predictor> {
  loading ??= fetch(`${import.meta.env.BASE_URL}decks.bin`)
    .then((r) => {
      if (!r.ok || !r.body) throw new Error('The deck list did not download')
      return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    })
    .then((file) => new Predictor(file))
    .catch((e) => {
      loading = null // so the next try downloads again
      throw e
    })
  return loading
}
