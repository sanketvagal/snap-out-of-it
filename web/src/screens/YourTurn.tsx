import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { Board } from '../components/Board.tsx'
import { CardFace } from '../components/Card.tsx'
import { CardEditor } from '../components/CardEditor.tsx'
import { DeckDialog } from '../components/DeckDialog.tsx'
import { Detail } from '../components/Detail.tsx'
import { Drawer } from '../components/Drawer.tsx'
import { Check, Names, NumberField } from '../components/Fields.tsx'
import { Hand } from '../components/Hand.tsx'
import { BOARD_CHOICES, DECK_CHOICES, HAND_CHOICES, LOCATION_CHOICES, Picker, type Choice } from '../components/Picker.tsx'
import { Results } from '../components/Results.tsx'
import { Threats } from '../components/Threats.tsx'
import { Tray } from '../components/Tray.tsx'
import { TurnBar } from '../components/TurnBar.tsx'
import { loadPredictor } from '../decks.ts'
import { useDrag } from '../drag.ts'
import { Luck } from '../engine/luck.ts'
import type { Predictor } from '../engine/predictor.ts'
import { CARDS, costOf } from '../engine/rules.ts'
import type { Belief, Play, Side } from '../engine/types.ts'
import { HAND_LIMIT, ME, OPP, SLOTS } from '../engine/types.ts'
import { destroy, discard, draw, keepUp, loadDeck, move, play, remove, saveDeck, whereIs } from '../live.ts'
import { lostMatch } from '../match.ts'
import {
  current, editLane, EMPTY, energyOf, fromTurn, load, questions, save, setAt, shownByThem, theirEnergyOf, theirHandOf,
  byChoice, toTurn, unknownCards, type HandCard, type Setup,
} from '../setup.ts'
import { stillness } from '../reveal.ts'
import { answer, solve, type Solution } from '../solver/pool.ts'
import { describe, energyLeft, threatsTo, typed, type Shown } from '../view.ts'

const HANDS = 1000
const LIKELY = 12 // cards to offer from the predictor
const PLAUSIBLE = 60 // guesses that come first in a search
const UNDO = 50
const PLACE = ['Left', 'Middle', 'Right']
const NOTE = { hand: 'In hand', board: 'On the board', discarded: 'Discarded', destroyed: 'Destroyed' }

type Open =
  | { kind: 'pick'; title: string; choices: Choice[]; first?: string[]; room: number; pick: (name: string) => void }
  | { kind: 'card'; side: Side; loc: number; index: number }
  | { kind: 'deck' }
  | null
type NameList = 'discarded' | 'oppDiscarded' | 'seen'

interface Dragged {
  name: string
  side: Side
  from: 'hand' | 'chip' // the hand, or a button in the drawer
}

export function YourTurn() {
  const [{ setup, past }, setState] = useState(() => ({ setup: load(), past: [] as Setup[] }))
  const [deck, setDeck] = useState(loadDeck)
  const [holding, setHolding] = useState<{ side: Side; name: string } | null>(null)
  const [reading, setReading] = useState<Shown | null>(null) // a card from the solver's play
  const [open, setOpen] = useState<Open>(null)
  const [predictor, setPredictor] = useState<Predictor | null>(null)
  const [error, setError] = useState('') // from the solver
  const [deckError, setDeckError] = useState('')
  const [work, setWork] = useState<string | null>(null)
  const [found, setFound] = useState<{ solution: Solution; beliefs: Belief[] } | null>(null)
  const [plays, setPlays] = useState<Play[]>([])
  useEffect(() => save(setup), [setup])
  const answerRef = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDetailsElement>(null)
  const [tab, setTab] = useState('theirs')
  const [drawer, setDrawer] = useState(false)

  const getDecks = () => loadPredictor().then((p) => { setPredictor(p); return p })
  useEffect(() => { getDecks().catch((e: Error) => setDeckError(e.message)) }, [])

  const turn = useMemo(() => toTurn(setup), [setup])
  const game = useMemo(() => current(setup, turn), [setup, turn])
  const shown = useMemo(() => shownByThem(setup), [setup])
  const guesses = useMemo(() => predictor?.predict(shown).filter(([name]) => !shown.includes(name)) ?? [], [predictor, shown.join()])
  const threats = useMemo(() => (found ? threatsTo(turn, plays, found.beliefs) : []), [turn, plays, found])
  const ask = questions(setup), unknown = unknownCards(setup), choices = byChoice(setup)

  /** Any change makes the old answer wrong, so it goes away. */
  function show(next: (old: { setup: Setup; past: Setup[] }) => { setup: Setup; past: Setup[] }) {
    setState(next)
    setFound(null)
    setError('')
    preview([])
  }
  /** Shows a play from the solver on the board, or takes it off again. */
  function preview(next: Play[]) {
    setPlays(next)
    setHolding(null)
    setReading(null)
  }
  const change = (update: (s: Setup) => Setup) =>
    show(({ setup, past }) => ({ setup: keepUp(setup, update), past: [...past.slice(-UNDO), setup] }))
  const pickMenu = (update: (s: Setup) => Setup) => { change(update); menu.current!.open = false }
  const undo = () => plays.length ? preview([]) : show(({ setup, past }) => ({ setup: past.at(-1) ?? setup, past: past.slice(0, -1) }))
  const set = (part: Partial<Setup>) => change((s) => ({ ...s, ...part }))

  const changeHand = (update: (cards: HandCard[]) => HandCard[]) => change((s) => ({ ...s, hand: update(s.hand) }))

  const board = useMemo(() => typed(game, turn, plays), [game, turn, plays])
  const hasRoom = (side: Side, loc: number) => setup.board[side][loc].length < SLOTS
  const hand = setup.hand
    .map(({ name }, at) => ({ name, at, cost: costOf(turn, name), playable: true }))
    .filter(({ name }) => !plays.some(([p]) => p === name))
  const mine = holding?.side === ME ? hand.find(({ name }) => name === holding.name) : undefined
  const drag = useDrag<Dragged>(({ name, side, from }, target) => {
    if (target === null || work !== null) return false
    if (target === 'hand') {
      if (side === OPP || from === 'hand' || whereIs(setup, name) === 'hand' || setup.hand.length >= HAND_LIMIT) return false
      change((s) => draw(s, name))
      return true
    }
    if (!hasRoom(side, +target)) return false
    change((s) => play(s, side, +target, name))
    if (from === 'chip') setDrawer(false) // to see where it landed
    return true
  })
  const dragged = drag.held?.item ?? null

  const put = (loc: number) => holding && change((s) => play(s, holding.side, loc, holding.name))
  const hold = (side: Side, name: string) => setHolding(holding?.side === side && holding.name === name ? null : { side, name })
  const addCard = (side: Side, loc: number) => holding?.side === side ? put(loc) : setOpen({
    kind: 'pick', title: `${side === ME ? 'Your' : 'Their'} cards, ${PLACE[loc].toLowerCase()}`, choices: BOARD_CHOICES,
    first: side === ME ? [...setup.hand.map((c) => c.name), ...deck] : guesses.slice(0, PLAUSIBLE).map(([name]) => name),
    room: 1, // usually one card lands at a time
    pick: (name) => change((s) => play(s, side, loc, name)),
  })
  const addName = (key: NameList, title: string) => setOpen({
    kind: 'pick', title, choices: DECK_CHOICES, room: 12, pick: (name) => change((s) => ({ ...s, [key]: [...s[key], name] })),
  })
  const names = (key: NameList, label: string) => (
    <Names label={label} names={setup[key]} add={() => addName(key, label)} remove={(i) => set({ [key]: setup[key].filter((_, j) => j !== i) })} />
  )

  async function findBest() {
    setError('')
    preview([])
    const solving = setup
    try {
      setWork('Guessing their hand')
      const model = predictor ?? (await getDecks())
      const hands = model.hands(shown, theirHandOf(solving), HANDS, new Luck(1))
      const beliefs = await answer(turn, hands, theirEnergyOf(solving), (p) => setWork(`Working out replies, ${Math.round(p * 100)}%`))
      const solution = await solve(turn, beliefs, (p) => setWork(`Trying plays, ${Math.round(p * 100)}%`))
      setFound({ solution, beliefs })
      preview(solution.ranked[0].plays)
    } catch (e) {
      setError(`The solver stopped: ${(e as Error).message}`)
    }
    setWork(null)
  }

  const hidden = setup.discarded.length + setup.oppDiscarded.length + setup.seen.length > 0
  const editing = open?.kind === 'card' ? setup.board[open.side][open.loc][open.index] : undefined

  const tabs = [
    { id: 'theirs', title: 'Their cards', body: (
        <Tray
          tap={(name) => { hold(OPP, name); setDrawer(false) }}
          chips={shown.length ? guesses.slice(0, LIKELY).map(([name, chance]) => ({
            name, note: `${Math.round(chance * 100)}%`, pressed: holding?.side === OPP && holding.name === name,
            grab: drag.start({ name, side: OPP, from: 'chip' }),
          })) : []}
        >
          {!predictor && deckError ? <p>{deckError}</p>
            : !shown.length ? <p>Add the first card they play with a + on their side, and I'll guess the others.</p>
            : !predictor ? <p>Loading decks…</p>
            : <p>Tap or drag a card when they play it.</p>}
        </Tray>
    ) },
    { id: 'deck', title: 'Your deck', body: (
        <Tray
          tap={(name) => change((s) => draw(s, name))}
          chips={deck.map((name) => {
            const place = whereIs(setup, name)
            const disabled = place === 'board' || (place !== 'hand' && setup.hand.length >= HAND_LIMIT)
            return {
              name, note: place === 'deck' ? `${CARDS[name][0]} Cost` : NOTE[place],
              pressed: place === 'hand', disabled,
              grab: disabled ? undefined : drag.start({ name, side: ME, from: 'chip' }),
            }
          })}
        >
          <p>{deck.length ? 'Tap a card when you draw it, or drag it straight onto the board.' : 'Save your deck once, and each card you draw takes one tap.'}</p>
          <button onClick={() => setOpen({ kind: 'deck' })}>{deck.length ? 'Change deck' : 'Add your deck'}</button>
        </Tray>
    ) },
    { id: 'details', title: 'Details', body: (
        <div class="panel">
          <div class="numbers">
            <NumberField label="Turn" value={setup.number} min={6} max={7} set={(number) => set({ number })} />
            <NumberField label="Your Energy" value={energyOf(setup)} max={20} set={(energy) => set({ energy })} />
            <NumberField label="Their Energy" value={theirEnergyOf(setup)} max={20} set={(theirEnergy) => set({ theirEnergy })} />
            <NumberField label="Cards in their hand" value={theirHandOf(setup)} max={HAND_LIMIT} set={(theirHand) => set({ theirHand })} />
            {ask.destroyed && <NumberField label="Cards destroyed this game" value={setup.destroyed} set={(destroyed) => set({ destroyed })} />}
            {ask.destroyedPower && <NumberField label="Total Power destroyed" value={setup.destroyedPower} max={999} set={(destroyedPower) => set({ destroyedPower })} />}
            {ask.discards && <NumberField label="Times you discarded" value={turn.discards} set={(discards) => set({ discards })} />}
            {ask.oppDiscards && <NumberField label="Times they discarded" value={turn.oppDiscards} set={(oppDiscards) => set({ oppDiscards })} />}
          </div>
          {ask.lastTurn && (
            <div class="checks">
              <span>Where you played last turn</span>
              {PLACE.map((name, loc) => (
                <Check key={loc} checked={setup.lastTurn.includes(loc)} set={(on) => set({ lastTurn: on ? [...setup.lastTurn, loc] : setup.lastTurn.filter((l) => l !== loc) })}>{name}</Check>
              ))}
            </div>
          )}
          {ask.used.map((loc) => (
            <div class="checks" key={loc}>
              <span>{setup.locations[loc]} was already used by</span>
              {([ME, OPP] as const).map((side) => (
                <Check key={side} checked={setup.used.some(([s, l]) => s === side && l === loc)}
                  set={(on) => set({ used: on ? [...setup.used, [side, loc]] : setup.used.filter(([s, l]) => s !== side || l !== loc) })}>
                  {side === ME ? 'You' : 'Them'}
                </Check>
              ))}
            </div>
          ))}
          <details open={hidden}>
            <summary>Discarded and destroyed cards</summary>
            {names('discarded', 'Cards you discarded')}
            {names('oppDiscarded', 'Cards they discarded')}
            {names('seen', "Other cards you've seen from them")}
          </details>
          <p class="note">Keep your hand in the same order as in the game. If a total doesn't match the game, tap a card to fix its Power.</p>
        </div>
    ) },
  ]

  return (
    <>
      <div class="intro with-menu">
        <p>Add cards as they're played, or copy in a finished board. The solver guesses their hand and ranks your last turn.</p>
        <details class="menu" ref={menu} onKeyDown={(e) => { if (e.key === 'Escape') menu.current!.open = false }}>
          <summary>Match</summary>
          <div>
            <button onClick={() => pickMenu(() => EMPTY)} disabled={work !== null}>New match</button>
            <button onClick={() => pickMenu(() => fromTurn(lostMatch.turn))} disabled={work !== null}>Load an example</button>
          </div>
        </details>
      </div>
      <fieldset class="table match" disabled={work !== null}>
        <legend class="hidden">Your board</legend>
        {mine && !dragged && (
          <Detail
            name={mine.name} cost={mine.cost} power={CARDS[mine.name][1]} focus={false} close={() => setHolding(null)}
            buttons={<>
              <button onClick={() => change((s) => discard(s, mine.name))}>Discard</button>
              <button onClick={() => change((s) => ({ ...s, hand: s.hand.filter((_, i) => i !== mine.at) }))} aria-label={`Remove ${mine.name} from your hand`}>Remove</button>
            </>}
          >
            <NumberField label="Cost" value={mine.cost} set={(cost) => {
              changeHand((cards) => setAt(cards, mine.at, { ...cards[mine.at], cost }))
              setHolding(holding) // it can take a few presses, so keep the card open
            }} />
          </Detail>
        )}
        {reading && !dragged && <Detail name={reading.name} cost={CARDS[reading.name]?.[0]} power={reading.power} focus close={() => setReading(null)} />}

        <Board
          spots={board} locations={setup.locations} side={dragged ? dragged.side : holding?.side} over={drag.over}
          canPlace={(loc) => dragged ? hasRoom(dragged.side, loc) : holding !== null && hasRoom(holding.side, loc)}
          place={put} add={addCard}
          read={(card, side, loc, index) => {
            setHolding(null)
            if (card.order) setReading(card)
            else setOpen({ kind: 'card', side, loc, index })
          }}
          setLocation={(loc) => setOpen({
            kind: 'pick', title: `${PLACE[loc]} location`, choices: LOCATION_CHOICES, room: 1,
            pick: (name) => change((s) => ({ ...s, locations: setAt(s.locations, loc, name), used: s.used.filter(([, l]) => l !== loc) })),
          })}
        />

        <div class="dock" data-drop="hand">
          <Hand
            cards={hand} selected={holding?.side === ME ? holding.name : null}
            select={(name) => { setReading(null); setHolding(name ? { side: ME, name } : null) }}
            grab={(name) => drag.start({ name, side: ME, from: 'hand' })} dragged={dragged?.side === ME ? dragged.name : null}
            message={work ?? (holding?.side === OPP
              ? <>Where did they play {holding.name}? <button onClick={() => setHolding(null)}>Cancel</button></>
              : error ? <span role="alert">{error}</span>
              : plays.length ? <>{describe(plays)} <button onClick={() => answerRef.current?.scrollIntoView({ behavior: stillness() ? 'auto' : 'smooth' })}>See why</button></> : !hand.length ? 'Add the cards in your hand.' : undefined)}
            add={setup.hand.length < HAND_LIMIT ? () => setOpen({
              kind: 'pick', title: 'Your hand', choices: HAND_CHOICES, first: deck, room: HAND_LIMIT - setup.hand.length,
              pick: (name) => changeHand((cards) => [...cards, { name, cost: null }]),
            }) : undefined}
          />
          <TurnBar
            energy={energyLeft(turn, plays)} undo={past.length || plays.length ? undo : undefined}
            action={work ? 'Solving' : 'Find best play'} act={!work && setup.hand.length ? findBest : undefined}
          />
        </div>
      </fieldset>

      {drag.held && (
        <div class="ghost" ref={drag.ghost} style={drag.held.box} aria-hidden="true">
          <CardFace name={drag.held.item.name} cost={drag.held.item.side === ME ? costOf(turn, drag.held.item.name) : CARDS[drag.held.item.name][0]} power={CARDS[drag.held.item.name][1]} />
        </div>
      )}

      <aside>
        {found ? (
          <div class="answer" ref={answerRef}>
            <Results solution={found.solution} replies={found.beliefs.length} current={plays} show={preview} />
            <section class="guess">
              <h2>What beats it</h2>
              <p>{describe(plays)}</p>
              <Threats threats={threats} />
            </section>
          </div>
        ) : (
          (unknown.length > 0 || choices.length > 0) && <section class="ask">
            {unknown.length > 0 && <p class="warn">I don't have rules for {unknown.join(', ')} yet, so the solver only counts the Power.</p>}
            {choices.length > 0 && <p class="warn">You might be able to move or Activate {choices.join(', ')}. The solver only looks at playing cards.</p>}
          </section>
        )}
        <Drawer
          tabs={tabs} tab={tab} open={drawer} away={dragged?.from === 'chip'} disabled={work !== null}
          show={(id, open) => { setTab(id); setDrawer(open) }}
        />
      </aside>

      {open?.kind === 'pick' && <Picker key={open.title} {...open} close={() => setOpen(null)} />}
      {open?.kind === 'deck' && (
        <DeckDialog deck={deck} save={(cards) => { setDeck(cards); saveDeck(cards) }} close={() => setOpen(null)} />
      )}
      {open?.kind === 'card' && editing && (
        <CardEditor
          card={editing}
          power={game.powers(open.loc)[open.side][open.index]}
          theirs={open.side === OPP}
          last={setup.last[open.side] === editing.name}
          set={(card) => change((s) => editLane(s, open.side, open.loc, (cards) => setAt(cards, open.index, card)))}
          setLast={(on) => set({ last: setAt(setup.last, open.side, on ? editing.name : null) })}
          moves={PLACE.flatMap((name, to) => (to === open.loc || setup.board[open.side][to].length >= SLOTS ? []
            : [{ name, move: () => { setOpen(null); change((s) => move(s, open.side, open.loc, open.index, to)) } }]))}
          destroy={() => {
            const power = game.powers(open.loc)[open.side][open.index]
            setOpen(null)
            change((s) => destroy(s, open.side, open.loc, open.index, power))
          }}
          remove={() => {
            setOpen(null)
            change((s) => remove(s, open.side, open.loc, open.index))
          }}
          close={() => setOpen(null)}
        />
      )}
    </>
  )
}
