import type { ComponentChildren } from 'preact'
import { CARDS } from '../engine/rules.ts'
import { CardFace } from './Card.tsx'

const TILT = 4 // degrees between neighbors in the fan
const DIP = 3 // how far the outer cards drop, in pixels

interface Props {
  cards: { name: string; cost: number; playable: boolean }[]
  selected: string | null
  select: (name: string | null) => void
  grab: (name: string, cost: number) => (e: PointerEvent) => void // starts dragging a card
  dragged: string | null
  message?: ComponentChildren // shown above the cards
  add?: () => void // lets any card be added
}

export function Hand({ cards, selected, select, grab, dragged, message, add }: Props) {
  return (
    <section class="hand" aria-label="Your hand">
      <div class="about">{message ?? (selected ? 'Now choose a location.' : 'Drag a card to a location, or tap it to read it.')}</div>
      <div class="fan">
        {cards.map(({ name, cost, playable }, i) => {
          const off = i - (cards.length - 1) / 2
          return (
            <button
              key={`${name}${i}`}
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
        {add && <button class="held plus" onClick={add} aria-label="Add card to your hand">+</button>}
      </div>
    </section>
  )
}
