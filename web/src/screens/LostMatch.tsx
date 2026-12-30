import { useMemo, useState } from 'preact/hooks'
import { Board } from '../components/Board.tsx'
import { CardFace } from '../components/Card.tsx'
import { Detail } from '../components/Detail.tsx'
import { Hand } from '../components/Hand.tsx'
import { Results } from '../components/Results.tsx'
import { TurnBar } from '../components/TurnBar.tsx'
import { Verdict } from '../components/Verdict.tsx'
import { useDrag } from '../drag.ts'
import { CARDS, costOf } from '../engine/rules.ts'
import type { Play } from '../engine/types.ts'
import type { Match } from '../match.ts'
import { boardAt, useReveal, winnerOf } from '../reveal.ts'
import { solve, type Solution } from '../solver/pool.ts'
import { energyLeft, finish, legality, planned, type Ending, type Shown } from '../view.ts'

const LOCS = [0, 1, 2]

interface Dragged {
  name: string
  cost: number
  power: number
  order: number | null // set when it was already placed this turn
}

export function LostMatch({ match }: { match: Match }) {
  const { turn, beliefs, reply } = match
  const [plays, setPlays] = useState<Play[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [reading, setReading] = useState<Shown | null>(null) // a card on the board
  const [ending, setEnding] = useState<Ending | null>(null)
  const [solution, setSolution] = useState<Solution | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')

  const legal = useMemo(() => legality(turn), [turn])
  const { at, play, stop } = useReveal(ending?.steps)
  const board = useMemo(
    () => (!ending ? planned(turn, plays) : at === null || at >= ending.steps.length ? ending.board : boardAt(ending.steps, at)),
    [turn, plays, ending, at],
  )
  const flipped = ending && at !== null ? board.flatMap((spot) => spot.cards.flat()).find((card) => card.mark === 'flip') : undefined
  const canAdd = (name: string, loc: number) => legal([...plays, [name, loc]])
  const hand = turn.hand
    .filter((name) => !plays.some(([p]) => p === name))
    .map((name) => ({ name, cost: costOf(turn, name), playable: !ending && LOCS.some((l) => canAdd(name, l)) }))

  function change(next: Play[]) {
    setPlays(legal(next) ? next : [])
    setSelected(null)
    setReading(null)
    setEnding(null)
    stop()
  }

  /** The plays after putting a dragged card at a location, or null if that isn't allowed. */
  function dropped({ name, order }: Dragged, loc: number): Play[] | null {
    if (order && plays[order - 1][1] === loc) return null
    const next: Play[] = order ? plays.map((play, i) => (i === order - 1 ? [name, loc] : play)) : [...plays, [name, loc]]
    return legal(next) ? next : null
  }
  const drag = useDrag<Dragged>((card, target) => {
    if (target === null) return false
    if (target === 'hand') {
      if (card.order) takeBack(card.order)
      return card.order !== null
    }
    const next = dropped(card, +target)
    if (next) change(next)
    return next !== null
  })
  const dragged = drag.held?.item ?? null
  const picked = hand.find(({ name }) => name === selected)
  const select = (name: string | null) => { setSelected(name); setReading(null) }
  const takeBack = (order: number) => change(plays.filter((_, i) => i !== order - 1))

  async function findBest() {
    setError('')
    setProgress(0)
    try {
      setSolution(await solve(turn, beliefs, setProgress))
    } catch (e) {
      setError(`The solver stopped: ${(e as Error).message}`)
    }
    setProgress(null)
  }

  return (
    <>
      <p class="intro">I lost this Marvel Snap match on the last turn. Win two of the three locations to do better than I did.</p>
      <div class="table match">
        {!dragged && picked && (
          <Detail
            name={picked.name} cost={picked.cost} power={CARDS[picked.name][1]} focus={false} close={() => select(null)}
            note={picked.playable ? undefined : "You can't play this card now."}
          />
        )}
        {!dragged && reading && (
          <Detail
            name={reading.name} cost={CARDS[reading.name]?.[0]} power={reading.power} focus close={() => setReading(null)}
            takeBack={reading.order && !ending ? () => takeBack(reading.order!) : undefined}
          />
        )}
        <Board
          spots={board}
          locations={turn.locations}
          texts={match.places}
          canPlace={(loc) => (dragged ? dropped(dragged, loc) !== null : !ending && selected !== null && canAdd(selected, loc))}
          place={(loc) => change([...plays, [selected!, loc]])}
          read={(card) => { if (at !== null) return; setSelected(null); setReading(card) }}
          grab={({ name, power, order }) => drag.start({ name, power, cost: costOf(turn, name), order: order! })}
          dragged={dragged?.order ?? null}
          over={drag.over}
          step={at}
          winners={ending && (at === null || at >= ending.steps.length) ? board.map((spot, loc) => winnerOf(spot.totals, turn.locations[loc])) : null}
        />
        {ending && at !== null ? (
          <div class="dock playing">
            <p class="about" aria-live="polite">{flipped ? `${flipped.name} is revealed` : at === 0 ? 'Revealing the cards' : 'The turn ends'}</p>
            <button>Skip</button>
          </div>
        ) : ending ? (
          <Verdict ending={ending} replyText={match.replyText} again={() => change([])} />
        ) : (
          <div class="dock" data-drop="hand">
            <Hand
              cards={hand} selected={selected} select={select}
              grab={(name, cost) => drag.start({ name, cost, power: CARDS[name][1], order: null })}
              dragged={dragged && !dragged.order ? dragged.name : null}
            />
            <TurnBar
              energy={energyLeft(turn, plays)}
              undo={plays.length ? () => change(plays.slice(0, -1)) : undefined}
              action="End turn"
              act={() => { select(null); setEnding(finish(turn, plays, reply, beliefs)); play() }}
            />
          </div>
        )}
      </div>

      {drag.held && (
        <div class="ghost" ref={drag.ghost} style={drag.held.box} aria-hidden="true">
          <CardFace name={drag.held.item.name} cost={drag.held.item.cost} power={drag.held.item.power} />
        </div>
      )}

      <aside>
        {solution ? (
          <Results solution={solution} replies={beliefs.length} played={match.played} current={plays} show={change} />
        ) : (
          <section class="ask">
            <h2>Stuck?</h2>
            <p>The solver tries every legal play against {beliefs.length} things the opponent could do. It runs in your browser.</p>
            <button onClick={findBest} disabled={progress !== null}>
              {progress === null ? 'Find the best play' : `Solving, ${Math.round(progress * 100)}%`}
            </button>
            {error && <p role="alert">{error}</p>}
            <button onClick={() => change(match.played)}>Show what I played</button>
          </section>
        )}
      </aside>
    </>
  )
}
