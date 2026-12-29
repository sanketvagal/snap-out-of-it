import { CARDS } from '../engine/rules.ts'
import { CARD_TEXT } from '../match.ts'
import { CardFace } from './Card.tsx'

const TILT = 4 // degrees between neighbors in the fan
const DIP = 3 // how far the outer cards drop, in pixels

interface Props {
  cards: { name: string; cost: number; playable: boolean }[]
  selected: string | null
  select: (name: string | null) => void
  grab: (name: string, cost: number) => (e: PointerEvent) => void // starts dragging a card
  dragged: string | null
}

export function Hand({ cards, selected, select, grab, dragged }: Props) {
  const picked = cards.find(({ name }) => name === selected)
  return (
    <section class="hand" aria-label="Your hand">
      <p class="about" aria-live="polite">
        {!picked ? 'Drag a card to a location, or tap it to read it.' : <>
          <strong>{picked.name}</strong> {CARD_TEXT[picked.name]} {!picked.playable && <em>You can't play this card now.</em>}
        </>}
      </p>
      <div class="fan">
        {cards.map(({ name, cost, playable }, i) => {
          const off = i - (cards.length - 1) / 2
          return (
            <button
              key={name}
              class={`held ${playable ? '' : 'stuck'} ${dragged === name ? 'away' : ''}`}
              style={{ '--tilt': `${off * TILT}deg`, '--dip': `${off * off * DIP}px` }}
              aria-pressed={selected === name}
              aria-label={`${name}, costs ${cost}, ${CARDS[name][1]} Power${playable ? '' : ", can't be played now"}`}
              onPointerDown={grab(name, cost)}
              onClick={() => select(selected === name ? null : name)}
            >
              <CardFace name={name} cost={cost} power={CARDS[name][1]} />
            </button>
          )
        })}
      </div>
    </section>
  )
}
