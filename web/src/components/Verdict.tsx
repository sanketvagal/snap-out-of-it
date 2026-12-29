import type { Ending } from '../view.ts'
import { describeReply, percent } from '../view.ts'

export function Verdict({ ending, replyText, again }: { ending: Ending; replyText: string; again: () => void }) {
  const { result, chance, against, threats } = ending
  return (
    <section class={`verdict ${result > 0 ? 'won' : 'lost'}`} aria-live="polite">
      <h2>{result > 0 ? 'You win' : result < 0 ? 'You lose' : "It's a tie"}</h2>
      <p>{replyText}</p>
      {chance > 0 && chance < 1 && <p>This play has random effects. It beats that reply {percent(chance)} of the time.</p>}
      <p>Against everything they could have done, it wins {percent(against)} of the time.</p>
      {threats.length > 0 && (
        <details>
          <summary>What else beats it</summary>
          <ul>{threats.slice(0, 5).map(({ reply }, i) => <li key={i}>{describeReply(reply)}</li>)}</ul>
        </details>
      )}
      <button class="main" onClick={again}>Try another play</button>
    </section>
  )
}
