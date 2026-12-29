import { CARDS } from '../engine/rules.ts'
import { CARD_TEXT } from '../match.ts'

interface Props {
  cards: { name: string; cost: number; playable: boolean }[]
  energy: number
  selected: string | null
  select: (name: string | null) => void
}

export function Hand({ cards, energy, selected, select }: Props) {
  return (
    <section class="hand" aria-label="Your hand">
      <p class="energy"><b>{energy}</b> Energy left. {selected ? 'Now choose a location.' : 'Pick a card to play.'}</p>
      <div class="fan">
        {cards.map(({ name, cost, playable }) => (
          <button
            key={name}
            class="held"
            disabled={!playable}
            aria-pressed={selected === name}
            onClick={() => select(selected === name ? null : name)}
          >
            <span class="cost" aria-label={`Costs ${cost}`}>{cost}</span>
            <span class="power" aria-label={`Power ${CARDS[name][1]}`}>{CARDS[name][1]}</span>
            <strong>{name}</strong>
            <small>{CARD_TEXT[name]}</small>
          </button>
        ))}
      </div>
    </section>
  )
}
