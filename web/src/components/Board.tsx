import { CARDS } from '../engine/rules.ts'
import { ME, OPP, SLOTS } from '../engine/types.ts'
import type { Shown, Spot } from '../view.ts'
import { CardFace, Picture } from './Card.tsx'

const SIDE = ['left', 'middle', 'right']

function Placed({ card, read, grab, away }: { card: Shown; read: () => void; grab?: (e: PointerEvent) => void; away?: boolean }) {
  return (
    <button
      class={`slot ${card.order ? 'fresh' : ''} ${away ? 'away' : ''}`} title={card.name} onClick={read} onPointerDown={grab}
      aria-label={card.order ? `${card.name}, played ${card.order}` : `${card.name}, ${card.power} Power`}
    >
      <CardFace name={card.name} cost={CARDS[card.name]?.[0]} power={card.power} />
    </button>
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
  read: (card: Shown) => void // opens the large version
  grab: (card: Shown) => (e: PointerEvent) => void // starts dragging a card placed this turn
  dragged: number | null // the order of the placed card being dragged
  over: string | null // the location a dragged card is above
}

export function Board({ spots, locations, texts, canPlace, place, read, grab, dragged, over }: Props) {
  return (
    <section class="arena" aria-label="Board">
      {spots.map(({ cards, totals: [mine, theirs] }, loc) => {
        const open = canPlace(loc)
        return (
          <div class={`zone ${open ? 'open' : ''} ${open && over === String(loc) ? 'over' : ''}`} key={loc} data-drop={loc}>
            <div class="slots theirs" role="group" aria-label={`Their cards, ${SIDE[loc]}`}>
              {cards[OPP].map((card, i) => <Placed key={i} card={card} read={() => read(card)} />)}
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
                <Placed
                  key={i} card={card} away={!!card.order && card.order === dragged}
                  read={() => read(card)} grab={card.order ? grab(card) : undefined}
                />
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
