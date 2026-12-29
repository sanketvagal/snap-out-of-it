import { CARDS } from '../engine/rules.ts'
import { ME, OPP, SLOTS } from '../engine/types.ts'
import type { Shown, Spot } from '../view.ts'
import { CardFace, Picture } from './Card.tsx'

const SIDE = ['left', 'middle', 'right']

function Placed({ card, onRemove }: { card: Shown; onRemove?: () => void }) {
  const face = <CardFace name={card.name} cost={CARDS[card.name]?.[0]} power={card.power} />
  return onRemove ? (
    <button class="slot fresh" onClick={onRemove} title={card.name} aria-label={`Take back ${card.name}, played ${card.order}`}>{face}</button>
  ) : (
    <div class="slot" role="img" title={card.name} aria-label={`${card.name}, ${card.power} Power`}>{face}</div>
  )
}

/** Unused card spots. The first one says where a picked card would land. */
const empty = (count: number, open = false) => Array.from({ length: Math.max(0, count) }, (_, i) => (
  <div class="slot empty" key={`empty${i}`} aria-hidden="true">{open && i === 0 && 'Play here'}</div>
))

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
    <section class="arena" aria-label="Board">
      {spots.map(({ cards, totals: [mine, theirs] }, loc) => {
        const open = canPlace(loc)
        return (
          <div class={open ? 'zone open' : 'zone'} key={loc}>
            <div class="slots theirs" role="group" aria-label={`Their cards, ${SIDE[loc]}`}>
              {cards[OPP].map((card, i) => <Placed key={i} card={card} />)}
              {empty(SLOTS - cards[OPP].length)}
            </div>
            <div class={`tile ${mine > theirs ? 'ahead' : mine < theirs ? 'behind' : ''}`}>
              <span class="score them" role="img" aria-label={`They have ${theirs}`}>{+theirs.toFixed(1)}</span>
              <div class="scene">
                <Picture name={locations[loc]} />
                <h2>{locations[loc]}</h2>
                <p>{texts[loc]}</p>
              </div>
              <span class="score me" role="img" aria-label={`You have ${mine}`}>{+mine.toFixed(1)}</span>
            </div>
            <div class="slots mine" role="group" aria-label={`Your cards, ${SIDE[loc]}`}>
              {cards[ME].map((card, i) => (
                <Placed key={i} card={card} onRemove={card.order ? () => takeBack(card.order!) : undefined} />
              ))}
              {empty(SLOTS - cards[ME].length, open)}
            </div>
            {open && <button class="target" onClick={() => place(loc)} aria-label={`Play it ${SIDE[loc]}`} />}
          </div>
        )
      })}
    </section>
  )
}
