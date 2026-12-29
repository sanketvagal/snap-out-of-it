import { CARDS } from '../engine/rules.ts'
import { CARD_TEXT } from '../match.ts'
import { CardFace } from './Card.tsx'

interface Props {
  cards: { name: string; cost: number; playable: boolean }[]
  energy: number
  selected: string | null
  select: (name: string | null) => void
}

export function Hand({ cards, energy, selected, select }: Props) {
  const picked = cards.find(({ name }) => name === selected)
  return (
    <section class="hand" aria-label="Your hand">
      <p class="energy"><b>{energy}</b> Energy left. {!picked ? 'Pick a card to play.' : picked.playable ? 'Now choose a location.' : "You can't play this card now."}</p>
      <div class="row">
        {cards.map(({ name, cost, playable }) => (
          <button
            key={name}
            class={playable ? 'held' : 'held stuck'}
            aria-pressed={selected === name}
            aria-label={`${name}, costs ${cost}, ${CARDS[name][1]} Power${playable ? '' : ", can't be played now"}`}
            onClick={() => select(selected === name ? null : name)}
          >
            <CardFace name={name} cost={cost} power={CARDS[name][1]} />
          </button>
        ))}
      </div>
      <p class="about" aria-live="polite">{picked && <><strong>{picked.name}</strong> {CARD_TEXT[picked.name]}</>}</p>
    </section>
  )
}
