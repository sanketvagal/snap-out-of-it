import { useState } from 'preact/hooks'
import { DECK_SIZE, readDeck } from '../live.ts'
import { Dialog } from './Dialog.tsx'

export function DeckDialog({ deck, save, close }: { deck: string[]; save: (deck: string[]) => void; close: () => void }) {
  const [text, setText] = useState(deck.join('\n'))
  const { cards, missing } = readDeck(text)
  return (
    <Dialog title="Your deck" done="Save deck" finish={() => save(cards)} close={close}>
      <label class="select">
        <span>Copy your deck in the game and paste it here, or type one card on each line.</span>
        <textarea rows={12} value={text} onInput={(e) => setText(e.currentTarget.value)} autoFocus spellcheck={false} />
      </label>
      <p role="status">{cards.length} of {DECK_SIZE} cards found.{missing.length > 0 && ` I don't know ${missing.slice(0, 5).join(', ')}.`}</p>
    </Dialog>
  )
}
