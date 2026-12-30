import { CARDS } from '../engine/rules.ts'
import { ME, OPP, SLOTS, type Side } from '../engine/types.ts'
import type { Shown, Spot } from '../view.ts'
import { CardBack, CardFace, Picture } from './Card.tsx'
import { Count } from './Count.tsx'

const SIDE = ['left', 'middle', 'right']

function Placed({ card, step, read, grab, away }: { card: Shown; step: number | null; read: () => void; grab?: (e: PointerEvent) => void; away?: boolean }) {
  return (
    <button
      class={`slot ${card.order ? 'fresh' : ''} ${away ? 'away' : ''} ${card.mark ?? ''}`} title={card.down ? undefined : card.name} onClick={read} onPointerDown={grab}
      aria-label={card.down ? 'Face-down card' : card.order ? `${card.name}, played ${card.order}` : `${card.name}, ${card.power} Power`}
    >
      {card.down ? <CardBack /> : <CardFace key={step} name={card.name} cost={CARDS[card.name]?.[0]} power={card.power} />}
    </button>
  )
}

interface Props {
  spots: Spot[]
  locations: string[]
  texts?: string[]
  side?: Side // whose card is being placed
  canPlace: (loc: number) => boolean
  place: (loc: number) => void
  read: (card: Shown, side: Side, loc: number, index: number) => void // opens the large version
  add?: (side: Side, loc: number) => void // lets empty spots take any card
  setLocation?: (loc: number) => void
  grab?: (card: Shown) => (e: PointerEvent) => void // starts dragging a card placed this turn
  dragged?: number | null // the order of the placed card being dragged
  over: string | null // the location a dragged card is above
  step?: number | null // which step of the reveal this is, so the same effect can run twice in a row
  winners?: number[] | null // who each location counts for, once the turn is over
}

export function Board({ spots, locations, texts, side: placing = ME, canPlace, place, read, add, setLocation, grab, dragged, over, step = null, winners }: Props) {
  return (
    <section class="arena" aria-label="Board">
      {spots.map(({ cards, totals: [mine, theirs] }, loc) => {
        const open = canPlace(loc)
        /** Unused card spots. The first one takes the next card. */
        const empty = (side: Side) => Array.from({ length: Math.max(0, SLOTS - cards[side].length) }, (_, i) => {
          const lit = open && side === placing
          if (add && i === 0 && !lit) return (
            <button class="slot empty plus" key="plus" onClick={() => add(side, loc)} aria-label={`Add ${side === ME ? 'your' : 'their'} card, ${SIDE[loc]}`}>+</button>
          )
          return <div class={lit ? 'slot empty lit' : 'slot empty'} key={`empty${i}`} aria-hidden="true">{lit && i === 0 && 'Play here'}</div>
        })
        return (
          <div class={`zone ${open ? 'open' : ''} ${open && over === String(loc) ? 'over' : ''}`} key={loc} data-drop={loc}>
            <div class="slots theirs" role="group" aria-label={`Their cards, ${SIDE[loc]}`}>
              {cards[OPP].map((card, i) => <Placed key={card.id ?? i} card={card} step={step} read={() => read(card, OPP, loc, i)} />)}
              {empty(OPP)}
            </div>
            <div class={`tile ${mine > theirs ? 'ahead' : mine < theirs ? 'behind' : ''}`}>
              <span class="score them" role="img" aria-label={`They have ${theirs}`}><Count value={theirs} moving={step !== null} /></span>
              <div class="scene">
                <Picture name={locations[loc]} />
                <h2>{setLocation
                  ? <button class="location" onClick={() => setLocation(loc)} aria-label={`Change ${SIDE[loc]} location, now ${locations[loc]}`}>{locations[loc]}</button>
                  : locations[loc]}</h2>
                {winners ? <p class="winner">{winners[loc] > 0 ? 'You win here' : winners[loc] < 0 ? 'They win here' : 'Nobody wins here'}</p> : texts && <p>{texts[loc]}</p>}
              </div>
              <span class="score me" role="img" aria-label={`You have ${mine}`}><Count value={mine} moving={step !== null} /></span>
            </div>
            <div class="slots mine" role="group" aria-label={`Your cards, ${SIDE[loc]}`}>
              {cards[ME].map((card, i) => (
                <Placed
                  key={card.id ?? i} card={card} step={step} away={!!card.order && card.order === dragged}
                  read={() => read(card, ME, loc, i)} grab={card.order ? grab?.(card) : undefined}
                />
              ))}
              {empty(ME)}
            </div>
            {open && <button class={placing === ME ? 'target' : 'target up-top'} onClick={() => place(loc)} aria-label={`${placing === ME ? 'Play it' : 'They played it'} ${SIDE[loc]}`} />}
          </div>
        )
      })}
    </section>
  )
}
