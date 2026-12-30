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
import { destroy, discard, draw, loadDeck, move, play, remove, saveDeck, whereIs } from '../live.ts'
import { lostMatch } from '../match.ts'
import {
  current, editLane, EMPTY, energyOf, fromTurn, load, loadPlays, questions, save, setAt, shownByThem, theirEnergyOf, theirHandOf,
  byChoice, toTurn, unknownCards, type HandCard, type Setup,
} from '../setup.ts'
import { confirm, edit, fit, handLeft, place, takeBack, type Plan } from '../plan.ts'
import { stillness } from '../reveal.ts'
import { answer, solve, type Solution } from '../solver/pool.ts'
import { describe, energyLeft, threatsTo, typed, type Shown } from '../view.ts'

const HANDS = 1000
const LIKELY = 12 // cards to offer from the predictor
const PLAUSIBLE = 60 // guesses that come first in a search
const UNDO = 50
const LOCS = [0, 1, 2]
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
  from: 'hand' | 'chip' // the hand or board, or a button in the drawer
  order: number | null // set when I already put it down this turn
}

export function YourTurn() {
  const [{ plan, past }, setState] = useState(() => {
    const setup = load()
    return { plan: { setup, plays: fit(toTurn(setup), loadPlays()), advice: false } as Plan, past: [] as Plan[] }
  })
  const { setup, plays, advice } = plan
  const [deck, setDeck] = useState(loadDeck)
  const [holding, setHolding] = useState<{ side: Side; name: string } | null>(null)
  const [reading, setReading] = useState<Shown | null>(null) // a card from the solver's play
  const [open, setOpen] = useState<Open>(null)
  const [predictor, setPredictor] = useState<Predictor | null>(null)
  const [error, setError] = useState('') // from the solver
  const [deckError, setDeckError] = useState('')
  const [work, setWork] = useState<string | null>(null)
  const [answered, setAnswered] = useState<{ setup: Setup; solution: Solution; beliefs: Belief[] } | null>(null)
  const found = answered?.setup === setup ? answered : null // any change to the match makes the answer wrong
  useEffect(() => save(setup, advice ? [] : plays), [setup, plays, advice])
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

  /** Every change goes through here, so Undo can take it back. Null means nothing changed. */
  function act(next: (plan: Plan) => Plan | null) {
    setState((old) => {
      const plan = next(old.plan)
      return plan ? { plan, past: [...old.past.slice(-UNDO), old.plan] } : old
    })
    settle()
  }
  function settle() {
    setError('')
    setHolding(null)
    setReading(null)
  }
  const change = (update: (s: Setup) => Setup) => act((plan) => edit(plan, update))
  const suggest = (plays: Play[]) => act((plan) => ({ ...plan, plays, advice: true }))
  const pickMenu = (update: (s: Setup) => Setup) => { change(update); menu.current!.open = false }
  const undo = () => {
    setState(({ plan, past }) => ({ plan: past.at(-1) ?? plan, past: past.slice(0, -1) }))
    settle()
  }
  const set = (part: Partial<Setup>) => change((s) => ({ ...s, ...part }))

  const changeHand = (update: (cards: HandCard[]) => HandCard[]) => change((s) => ({ ...s, hand: update(s.hand) }))

  const board = useMemo(() => typed(game, turn, plays), [game, turn, plays])
  const canPlay = (name: string, loc: number, order: number | null = null) => place(plan, name, loc, order) !== null
  const hasRoom = (loc: number) => setup.board[OPP][loc].length < SLOTS
  const hand = handLeft(setup, plays).map((card) => ({ ...card, cost: costOf(turn, card.name), playable: LOCS.some((loc) => canPlay(card.name, loc)) }))
  const mine = holding?.side === ME ? hand.find(({ name }) => name === holding.name) : undefined
  const drag = useDrag<Dragged>(({ name, side, from, order }, target) => {
    if (target === null || work !== null) return false
    if (target === 'hand') {
      if (order) act((plan) => takeBack(plan, order))
      else if (side === OPP || from === 'hand' || whereIs(setup, name) === 'hand' || setup.hand.length >= HAND_LIMIT) return false
      else change((s) => draw(s, name))
      return true
    }
    if (side === OPP ? !hasRoom(+target) : !canPlay(name, +target, order)) return false
    if (side === OPP) change((s) => play(s, OPP, +target, name))
    else act((plan) => place(plan, name, +target, order))
    if (from === 'chip') setDrawer(false) // to see where it landed
    return true
  })
  const dragged = drag.held?.item ?? null

  const put = (loc: number) => {
    if (holding?.side === OPP) change((s) => play(s, OPP, loc, holding.name))
    else if (holding) act((plan) => place(plan, holding.name, loc))
  }
  /** A card from my hand is only put down. Any other card goes straight on the board, to copy in a match. */
  const addMine = (name: string, loc: number) => act((plan) =>
    handLeft(plan.setup, plan.plays).some((c) => c.name === name) ? place(plan, name, loc) : edit(plan, (s) => play(s, ME, loc, name)))
  const blocked = (cost: number) => cost > energyLeft(turn, plays)
    ? "You don't have enough Energy. If that's wrong, change the Cost here or your Energy in Details."
    : "You can't play this card now."
  const hold = (side: Side, name: string) => setHolding(holding?.side === side && holding.name === name ? null : { side, name })
  const addCard = (side: Side, loc: number) => holding?.side === side ? put(loc) : setOpen({
    kind: 'pick', title: `${side === ME ? 'Your' : 'Their'} cards, ${PLACE[loc].toLowerCase()}`, choices: side === ME ? BOARD_CHOICES.filter(({ name }) => !hand.some((c) => c.name === name) || canPlay(name, loc)) : BOARD_CHOICES,
    first: side === ME ? [...hand.filter((c) => canPlay(c.name, loc)).map((c) => c.name), ...deck] : guesses.slice(0, PLAUSIBLE).map(([name]) => name),
    room: 1, // usually one card lands at a time
    pick: (name) => (side === ME ? addMine(name, loc) : change((s) => play(s, OPP, loc, name))),
  })
  const addName = (key: NameList, title: string) => setOpen({
    kind: 'pick', title, choices: DECK_CHOICES, room: 12, pick: (name) => change((s) => ({ ...s, [key]: [...s[key], name] })),
  })
  const names = (key: NameList, label: string) => (
    <Names label={label} names={setup[key]} add={() => addName(key, label)} remove={(i) => set({ [key]: setup[key].filter((_, j) => j !== i) })} />
  )

  async function findBest() {
    settle()
    const solving = setup
    try {
      setWork('Guessing their hand')
      const model = predictor ?? (await getDecks())
      const hands = model.hands(shown, theirHandOf(solving), HANDS, new Luck(1))
      const beliefs = await answer(turn, hands, theirEnergyOf(solving), (p) => setWork(`Working out replies, ${Math.round(p * 100)}%`))
      const solution = await solve(turn, beliefs, (p) => setWork(`Trying plays, ${Math.round(p * 100)}%`))
      setAnswered({ setup, solution, beliefs })
      suggest(solution.ranked[0].plays)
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
            grab: drag.start({ name, side: OPP, from: 'chip', order: null }),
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
            const where = plays.some(([p]) => p === name) ? 'board' : whereIs(setup, name)
            const disabled = where === 'board' || (where !== 'hand' && setup.hand.length >= HAND_LIMIT)
            return {
              name, note: where === 'deck' ? `${CARDS[name][0]} Cost` : NOTE[where],
              pressed: where === 'hand', disabled,
              grab: disabled ? undefined : drag.start({ name, side: ME, from: 'chip', order: null }),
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
            name={mine.name} cost={mine.cost} power={CARDS[mine.name][1]} focus={false} close={() => setHolding(null)} note={mine.playable ? undefined : blocked(mine.cost)}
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
        {reading && !dragged && <Detail name={reading.name} cost={CARDS[reading.name]?.[0]} power={reading.power} focus close={() => setReading(null)}
          takeBack={reading.order ? () => act((plan) => takeBack(plan, reading.order!)) : undefined} />}

        <Board
          spots={board} locations={setup.locations} side={dragged ? dragged.side : holding?.side} over={drag.over}
          canPlace={(loc) => {
            const card = dragged ?? holding
            return card !== null && (card.side === OPP ? hasRoom(loc) : canPlay(card.name, loc, dragged?.order))
          }}
          grab={({ name, order }) => drag.start({ name, side: ME, from: 'hand', order: order! })} dragged={dragged?.order}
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
            grab={(name) => drag.start({ name, side: ME, from: 'hand', order: null })} dragged={dragged?.side === ME && !dragged.order ? dragged.name : null}
            message={work ?? (holding?.side === OPP
              ? <>Where did they play {holding.name}? <button onClick={() => setHolding(null)}>Cancel</button></>
              : error ? <span role="alert">{error}</span>
              : plays.length ? <>
                {advice ? 'The solver would play this.' : `${plays.length} card${plays.length > 1 ? 's' : ''} put down.`}{' '}
                <button onClick={() => act(confirm)}>Confirm</button>
                {found && <button onClick={() => answerRef.current?.scrollIntoView({ behavior: stillness() ? 'auto' : 'smooth' })}>See why</button>}
              </>
              : !hand.length ? 'Add the cards in your hand.' : undefined)}
            add={setup.hand.length < HAND_LIMIT ? () => setOpen({
              kind: 'pick', title: 'Your hand', choices: HAND_CHOICES, first: deck, room: HAND_LIMIT - setup.hand.length,
              pick: (name) => changeHand((cards) => [...cards, { name, cost: null }]),
            }) : undefined}
          />
          <TurnBar
            energy={energyLeft(turn, plays)} undo={past.length ? undo : undefined}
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
            <Results solution={found.solution} replies={found.beliefs.length} current={plays} show={suggest} />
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
