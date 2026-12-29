import type { Game } from '../engine/game.ts'
import { SLOTS, type Play, type Side } from '../engine/types.ts'
import { ME, OPP } from '../engine/types.ts'
import type { Setup } from '../setup.ts'

const SIDE = ['left', 'middle', 'right']

interface Props {
  setup: Setup
  game: Game
  preview: Play[] // a play from the solver, drawn on top of the board
  holding: { side: Side; name: string } | null // the next card to put down
  add: (side: Side, loc: number) => void
  edit: (side: Side, loc: number, index: number) => void
  setLocation: (loc: number) => void
}

export function EditBoard({ setup, game, preview, holding, add, edit, setLocation }: Props) {
  const totals = game.totals()
  const lane = (side: Side, loc: number) => {
    const powers = game.powers(loc)[side]
    const placed = side === ME ? preview.filter(([, l]) => l === loc) : []
    const ready = holding?.side === side
    const plus = setup.board[side][loc].length + placed.length < SLOTS && (
      <button
        class={ready ? 'drop ready' : 'drop'} onClick={() => add(side, loc)}
        aria-label={ready ? `Put ${holding.name} ${SIDE[loc]}` : `Add ${side === ME ? 'your' : 'their'} card, ${SIDE[loc]}`}
      >{ready ? 'Put here' : 'Add card'}</button>
    )
    return (
      <div class={`cards ${side === ME ? 'mine' : 'theirs'}`}>
        {side === OPP && plus}
        {setup.board[side][loc].map((card, i) => (
          <button class="card" key={i} onClick={() => edit(side, loc, i)} aria-label={`Change ${card.name}, ${powers[i]} Power`}>
            <span class="name">{card.name}</span>
            <b>{powers[i]}</b>
          </button>
        ))}
        {placed.map(([name]) => (
          <div class="card placed" key={name}><span class="name">{name}</span></div>
        ))}
        {side === ME && plus}
      </div>
    )
  }
  return (
    <section class="board" aria-label="Board">
      {setup.locations.map((name, loc) => {
        const [mine, theirs] = totals[loc]
        return (
          <div class="lane" key={loc}>
            {lane(OPP, loc)}
            <div class={`place ${mine > theirs ? 'ahead' : mine < theirs ? 'behind' : ''}`}>
              <span class="total" aria-label={`They have ${theirs}`}>{+theirs.toFixed(1)}</span>
              <button class="location" onClick={() => setLocation(loc)} aria-label={`Change ${SIDE[loc]} location, now ${name}`}>{name}</button>
              <span class="total" aria-label={`You have ${mine}`}>{+mine.toFixed(1)}</span>
            </div>
            {lane(ME, loc)}
          </div>
        )
      })}
    </section>
  )
}
