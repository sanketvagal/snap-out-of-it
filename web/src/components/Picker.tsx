import { useState } from 'preact/hooks'
import { ACTIVE, CARDS, DONE, KNOWN, UNSUPPORTED } from '../engine/rules.ts'
import { onlyReveals, printed, TOKENS } from '../setup.ts'
import { Dialog } from './Dialog.tsx'

export interface Choice {
  name: string
  detail?: string
  note?: string
  disabled?: boolean
}

const card = (name: string): Choice => ({
  name,
  detail: `${CARDS[name]?.[0] ?? 1} Cost, ${printed(name)} Power`,
})
const names = Object.keys(CARDS)

/** For hands, any missing text matters. On the board, On Reveal cards are already done. */
export const HAND_CHOICES: Choice[] = names.map((n) => ({ ...card(n), note: KNOWN.has(n) ? undefined : 'Power only' }))
export const BOARD_CHOICES: Choice[] = [
  ...names.map((n) => ({ ...card(n), note: KNOWN.has(n) || onlyReveals(n) ? undefined : 'Power only' })),
  ...Object.keys(TOKENS).map((n) => ({ ...card(n), detail: `Token, ${TOKENS[n]} Power` })),
]
export const DECK_CHOICES: Choice[] = names.map(card)
export const LOCATION_CHOICES: Choice[] = [
  ...[...ACTIVE, ...DONE].sort().map((name) => ({ name })),
  ...Object.keys(UNSUPPORTED).sort().map((name) => ({ name, note: 'Not supported', detail: UNSUPPORTED[name], disabled: true })),
]

const simple = (text: string) => text.toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]/g, '')

/** Matches at the start of the name first, then the start of any word, then anywhere. Shorter names win ties. */
function search(choices: Choice[], query: string): Choice[] {
  const q = simple(query)
  if (!q) return choices
  const rank = ({ name }: Choice) => {
    if (simple(name).startsWith(q)) return 0
    if (name.split(/[\s-]+/).some((word) => simple(word).startsWith(q))) return 1
    return simple(name).includes(q) ? 2 : 3
  }
  return choices
    .map((c) => ({ c, rank: rank(c), length: simple(c.name).length }))
    .filter((m) => m.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.length - b.length)
    .map((m) => m.c)
}

interface Props {
  title: string
  choices: Choice[]
  room: number // closes after this many picks
  pick: (name: string) => void
  close: () => void
}

export function Picker({ title, choices, room, pick, close }: Props) {
  const [query, setQuery] = useState('')
  const [added, setAdded] = useState<string[]>([])
  const found = search(choices, query)
  function choose(choice?: Choice) {
    if (!choice || choice.disabled) return
    pick(choice.name)
    if (added.length + 1 >= room) return close()
    setAdded([...added, choice.name])
    setQuery('')
  }
  return (
    <Dialog title={title} close={close}>
      <form onSubmit={(e) => { e.preventDefault(); if (query) choose(found[0]) }}>
        <input
          type="search" placeholder="Search by name" aria-label="Search by name" autoFocus autoComplete="off"
          value={query} onInput={(e) => setQuery(e.currentTarget.value)}
        />
      </form>
      {added.length > 0 && <p role="status">Added {added.join(', ')}</p>}
      <ul class="choices">
        {found.slice(0, 40).map((c) => (
          <li key={c.name}>
            <button disabled={c.disabled} onClick={() => choose(c)}>
              <span>{c.name}{c.detail && <small>{c.detail}</small>}</span>
              {c.note && <em>{c.note}</em>}
            </button>
          </li>
        ))}
        {!found.length && <li><p>No match for "{query}".</p></li>}
      </ul>
    </Dialog>
  )
}
