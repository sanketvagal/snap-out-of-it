import { ME, OPP } from '../engine/types.ts'
import type { Shown, Spot } from '../view.ts'

const SIDE = ['left', 'middle', 'right']

function Row({ card, onRemove }: { card: Shown; onRemove?: () => void }) {
  const inside = (
    <>
      <span class="name">{card.name}</span>
      <b>{card.power}</b>
    </>
  )
  return onRemove ? (
    <button class="card placed" onClick={onRemove} aria-label={`Take back ${card.name}, played ${card.order}`}>
      {inside}
    </button>
  ) : (
    <div class="card">{inside}</div>
  )
}

interface Props {
  spots: Spot[]
  locations: string[]
  texts: string[]
  canPlace: (loc: number) => boolean
  place: (loc: number) => void
  takeBack: (order: number) => void
}

export function Board({ spots, locations, texts, canPlace, place, takeBack }: Props) {
  return (
    <section class="board" aria-label="Board">
      {spots.map(({ cards, totals: [mine, theirs] }, loc) => (
        <div class="lane" key={loc}>
          <div class="cards theirs" aria-label={`Their cards, ${SIDE[loc]}`}>
            {cards[OPP].map((card, i) => <Row key={i} card={card} />)}
          </div>
          <div class={`place ${mine > theirs ? 'ahead' : mine < theirs ? 'behind' : ''}`}>
            <span class="total" aria-label={`They have ${theirs}`}>{theirs}</span>
            <h2>{locations[loc]}</h2>
            <p>{texts[loc]}</p>
            <span class="total" aria-label={`You have ${mine}`}>{mine}</span>
          </div>
          <div class="cards mine" aria-label={`Your cards, ${SIDE[loc]}`}>
            {cards[ME].map((card, i) => (
              <Row key={i} card={card} onRemove={card.order ? () => takeBack(card.order!) : undefined} />
            ))}
            {canPlace(loc) && (
              <button class="drop" onClick={() => place(loc)} aria-label={`Play it ${SIDE[loc]}`}>
                Play here
              </button>
            )}
          </div>
        </div>
      ))}
    </section>
  )
}
