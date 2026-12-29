import type { Predictor } from '../engine/predictor.ts'

export function Guess({ predictor, shown, error }: { predictor: Predictor | null; shown: string[]; error: string }) {
  const guesses = predictor && shown.length ? predictor.predict(shown).slice(0, 8) : []
  return (
    <section class="guess">
      <h2>The rest of their deck</h2>
      {error ? <p role="alert">{error}</p>
        : !shown.length ? <p>Add the cards they've played and I'll guess the others.</p>
        : !predictor ? <p>Loading decks…</p>
        : (
          <ul>
            {guesses.map(([name, chance]) => (
              <li key={name}>
                <span>{name}</span>
                <span class="bar"><i style={{ width: `${chance * 100}%` }} /></span>
                <b>{Math.round(chance * 100)}%</b>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
