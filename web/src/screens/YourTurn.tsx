import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { CardEditor } from '../components/CardEditor.tsx'
import { DeckDialog } from '../components/DeckDialog.tsx'
import { EditBoard } from '../components/EditBoard.tsx'
import { Check, Names, NumberField } from '../components/Fields.tsx'
import { BOARD_CHOICES, DECK_CHOICES, HAND_CHOICES, LOCATION_CHOICES, Picker, type Choice } from '../components/Picker.tsx'
import { Results } from '../components/Results.tsx'
import { Threats } from '../components/Threats.tsx'
import { Tray } from '../components/Tray.tsx'
import { loadPredictor } from '../decks.ts'
import { Luck } from '../engine/luck.ts'
import type { Predictor } from '../engine/predictor.ts'
import { CARDS, costOf } from '../engine/rules.ts'
import type { Belief, Play, Side } from '../engine/types.ts'
import { HAND_LIMIT, ME, OPP, SLOTS } from '../engine/types.ts'
import { destroy, discard, draw, keepUp, loadDeck, move, play, remove, saveDeck, whereIs } from '../live.ts'
import { lostMatch } from '../match.ts'
import {
  current, editLane, EMPTY, energyOf, fromTurn, load, questions, save, setAt, shownByThem, theirEnergyOf, theirHandOf,
  byChoice, toTurn, unknownCards, type Setup,
} from '../setup.ts'
import { answer, solve, type Solution } from '../solver/pool.ts'
import { describe, threatsTo } from '../view.ts'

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

export function YourTurn() {
  const [{ setup, past }, setState] = useState(() => ({ setup: load(), past: [] as Setup[] }))
  const [deck, setDeck] = useState(loadDeck)
  const [holding, setHolding] = useState<{ side: Side; name: string } | null>(null)
  const [open, setOpen] = useState<Open>(null)
  const [predictor, setPredictor] = useState<Predictor | null>(null)
  const [error, setError] = useState('')
  const [work, setWork] = useState<string | null>(null)
  const [found, setFound] = useState<{ solution: Solution; beliefs: Belief[] } | null>(null)
  const [plays, setPlays] = useState<Play[]>([])
  useEffect(() => save(setup), [setup])
  const answerRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (found) answerRef.current?.scrollIntoView({ block: 'nearest' }) }, [found])

  const getDecks = () => loadPredictor().then((p) => { setPredictor(p); return p })
  useEffect(() => { getDecks().catch((e: Error) => setError(e.message)) }, [])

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
    setPlays([])
    setHolding(null)
  }
  const change = (update: (s: Setup) => Setup) =>
    show(({ setup, past }) => ({ setup: keepUp(setup, update), past: [...past.slice(-UNDO), setup] }))
  const undo = () => show(({ setup, past }) => ({ setup: past.at(-1) ?? setup, past: past.slice(0, -1) }))
  const set = (part: Partial<Setup>) => change((s) => ({ ...s, ...part }))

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
    const solving = setup
    try {
      setWork('Guessing their hand')
      const model = predictor ?? (await getDecks())
      const hands = model.hands(shown, theirHandOf(solving), HANDS, new Luck(1))
      const beliefs = await answer(turn, hands, theirEnergyOf(solving), (p) => setWork(`Working out replies, ${Math.round(p * 100)}%`))
      const solution = await solve(turn, beliefs, (p) => setWork(`Trying plays, ${Math.round(p * 100)}%`))
      setFound({ solution, beliefs })
      setPlays(solution.ranked[0].plays)
    } catch (e) {
      setError(`The solver stopped: ${(e as Error).message}`)
    }
    setWork(null)
  }

  const hidden = setup.discarded.length + setup.oppDiscarded.length + setup.seen.length > 0
  const editing = open?.kind === 'card' ? setup.board[open.side][open.loc][open.index] : undefined

  return (
    <>
      <p class="intro">Add cards as they're played, or copy in a finished board. On the last turn, the solver guesses the opponent's hand and ranks your plays.</p>
      <fieldset class="table" disabled={work !== null}>
        <legend class="hidden">Your board</legend>
        <div class="actions">
          <button onClick={() => change(() => EMPTY)}>New match</button>
          <button onClick={undo} disabled={!past.length}>Undo</button>
          <button onClick={() => change(() => fromTurn(lostMatch.turn))}>Load an example</button>
        </div>

        <Tray
          title="Cards they might have" tap={(name) => hold(OPP, name)}
          chips={shown.length ? guesses.slice(0, LIKELY).map(([name, chance]) => ({
            name, note: `${Math.round(chance * 100)}%`, pressed: holding?.side === OPP && holding.name === name,
          })) : []}
        >
          {error ? <p role="alert">{error}</p>
            : !shown.length ? <p>Add the first card they play and I'll guess the others.</p>
            : !predictor && <p>Loading decks…</p>}
        </Tray>

        <EditBoard
          setup={setup} game={game} preview={plays} holding={holding} add={addCard}
          edit={(side, loc, index) => setOpen({ kind: 'card', side, loc, index })}
          setLocation={(loc) => setOpen({
            kind: 'pick', title: `${PLACE[loc]} location`, choices: LOCATION_CHOICES, room: 1,
            pick: (name) => change((s) => ({ ...s, locations: setAt(s.locations, loc, name), used: s.used.filter(([, l]) => l !== loc) })),
          })}
        />

        <p class="note">If a total doesn't match the game, tap a card to fix its Power.</p>

        <section class="panel">
          <h2>Your hand</h2>
          <p>Tap a card to play it. Keep them in the same order as in the game.</p>
          <div class="hand-list">
            {setup.hand.map((card, i) => (
              <div class="hand-card" key={i}>
                <button class="name" aria-pressed={holding?.side === ME && holding.name === card.name} onClick={() => hold(ME, card.name)}>{card.name}</button>
                <NumberField label="Cost" value={costOf(turn, card.name)} set={(cost) => set({ hand: setAt(setup.hand, i, { ...card, cost }) })} />
                <button aria-label={`Remove ${card.name} from your hand`} onClick={() => set({ hand: setup.hand.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
          </div>
          {setup.hand.length < HAND_LIMIT && (
            <button class="add" onClick={() => setOpen({
              kind: 'pick', title: 'Your hand', choices: HAND_CHOICES, first: deck, room: HAND_LIMIT - setup.hand.length,
              pick: (name) => change((s) => ({ ...s, hand: [...s.hand, { name, cost: null }] })),
            })}>Add card to hand</button>
          )}
        </section>

        <Tray
          title="Your deck" tap={(name) => change((s) => draw(s, name))}
          chips={deck.map((name) => {
            const place = whereIs(setup, name)
            return {
              name, note: place === 'deck' ? `${CARDS[name][0]} Cost` : NOTE[place],
              pressed: place === 'hand', disabled: place === 'board' || (place !== 'hand' && setup.hand.length >= HAND_LIMIT),
            }
          })}
        >
          <p>{deck.length ? 'Tap a card when you draw it.' : 'Save your deck once, and each card you draw takes one tap.'}</p>
          <button onClick={() => setOpen({ kind: 'deck' })}>{deck.length ? 'Change deck' : 'Add your deck'}</button>
        </Tray>

        <section class="panel">
          <h2>Details</h2>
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
        </section>

        {holding && (
          <div class="put" role="group" aria-label={`Where ${holding.name} goes`}>
            <strong>{holding.name}</strong>
            {PLACE.map((name, loc) => (
              <button key={name} disabled={setup.board[holding.side][loc].length >= SLOTS} onClick={() => put(loc)}>{name}</button>
            ))}
            {holding.side === ME && <button onClick={() => change((s) => discard(s, holding.name))}>Discard</button>}
            <button onClick={() => setHolding(null)}>Cancel</button>
          </div>
        )}
      </fieldset>

      <aside>
        {found ? (
          <div class="answer" ref={answerRef}>
            <Results solution={found.solution} replies={found.beliefs.length} current={plays} show={setPlays} />
            <section class="guess">
              <h2>What beats it</h2>
              <p>{describe(plays)}</p>
              <Threats threats={threats} />
            </section>
          </div>
        ) : (
          <section class="ask">
            {unknown.length > 0 && <p class="warn">I don't have rules for {unknown.join(', ')} yet, so the solver only counts the Power.</p>}
            {choices.length > 0 && <p class="warn">You might be able to move or Activate {choices.join(', ')}. The solver only looks at playing cards.</p>}
            <button class={setup.hand.length ? 'main reach' : 'main'} onClick={findBest} disabled={work !== null || !setup.hand.length}>{work ?? 'Find my best play'}</button>
            {!setup.hand.length && <p>Add the cards in your hand first.</p>}
          </section>
        )}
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
