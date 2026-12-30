import { CARDS, KNOWN, ONGOING } from '../engine/rules.ts'
import type { BoardCard } from '../setup.ts'
import { CardFace } from './Card.tsx'
import { cardText } from './Detail.tsx'
import { Dialog } from './Dialog.tsx'
import { Check, NumberField } from './Fields.tsx'

interface Props {
  card: BoardCard
  power: number
  theirs: boolean
  last: boolean
  set: (card: BoardCard) => void
  setLast: (last: boolean) => void
  moves: { name: string; move: () => void }[] // the other locations with room
  destroy: () => void
  remove: () => void
  close: () => void
}

const COPIES = ['Mystique', 'Rogue', 'Absorbing Man']
const texts = [...ONGOING].filter((name) => KNOWN.has(name)).sort()

export function CardEditor({ card, power, theirs, last, set, setLast, moves, destroy, remove, close }: Props) {
  const copies = COPIES.includes(card.name)
  return (
    <Dialog title={card.name} close={close}>
      <div class="about-card">
        <div class="big"><CardFace name={card.name} cost={CARDS[card.name]?.[0]} power={power} /></div>
        <p>{cardText(card.name)}</p>
      </div>
      <NumberField label="Power, as the game shows it" value={power} min={-99} max={999} set={(shown) => set({ ...card, shown })} />
      {copies && (
        <label class="select">
          <span>Copied text</span>
          <select value={card.text ?? ''} onChange={(e) => set({ ...card, text: e.currentTarget.value || undefined })}>
            <option value="">None</option>
            {texts.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
      )}
      {!copies && ONGOING.has(card.name) && (
        <Check checked={card.text === ''} set={(gone) => set({ ...card, text: gone ? '' : undefined })}>Its text was removed</Check>
      )}
      <Check checked={last} set={setLast}>{theirs ? 'The last card they played' : 'The last card I played'}</Check>
      {theirs && (
        <Check checked={!!card.created} set={(created) => set({ ...card, created })}>It didn't start in their deck</Check>
      )}
      <div class="actions">
        {moves.map(({ name, move }) => <button key={name} onClick={move}>Move {name.toLowerCase()}</button>)}
        <button onClick={destroy}>It was destroyed</button>
        <button onClick={remove}>Take it off</button>
      </div>
    </Dialog>
  )
}
