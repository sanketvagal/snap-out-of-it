import { placement } from '../engine/solver.ts'
import type { Play } from '../engine/types.ts'
import type { Solution } from '../solver/pool.ts'
import { describe, percent } from '../view.ts'

interface Props {
  solution: Solution
  replies: number
  played?: Play[] // what really happened, to mark in the list
  current: Play[]
  show: (plays: Play[]) => void
}

export function Results({ solution: { ranked, tried, ms }, replies, played, current, show }: Props) {
  const mine = played ? ranked.findIndex((r) => placement(r.plays) === placement(played)) : -1
  const rows = [0, 1, 2, 3, 4].filter((i) => i < ranked.length)
  if (mine >= rows.length) rows.push(mine)
  return (
    <section class="results" aria-live="polite">
      <h2>Best plays</h2>
      <p>Tried {tried} plays against {replies} possible replies in {(ms / 1000).toFixed(1)} seconds.</p>
      <ol>
        {rows.map((i) => (
          <li key={i} value={i + 1}>
            <button aria-pressed={placement(ranked[i].plays) === placement(current)} onClick={() => show(ranked[i].plays)}>
              <span class="rank">{i + 1}</span>
              <span class="what">{describe(ranked[i].plays)}{i === mine && <em> (what I played)</em>}</span>
              <span class="bar"><i style={{ width: `${ranked[i].chance * 100}%` }} /></span>
              <b>{percent(ranked[i].chance)}</b>
            </button>
          </li>
        ))}
      </ol>
      <p class="note">The percentages come from a deck predictor and a simplified opponent, so they run high. The order matters more than the exact number.</p>
    </section>
  )
}
