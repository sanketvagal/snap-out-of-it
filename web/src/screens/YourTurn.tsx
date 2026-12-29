import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { CardEditor } from '../components/CardEditor.tsx'
import { EditBoard } from '../components/EditBoard.tsx'
import { Check, Names, NumberField } from '../components/Fields.tsx'
import { Guess } from '../components/Guess.tsx'
import { BOARD_CHOICES, DECK_CHOICES, HAND_CHOICES, LOCATION_CHOICES, Picker, type Choice } from '../components/Picker.tsx'
import { Results } from '../components/Results.tsx'
import { Threats } from '../components/Threats.tsx'
import { loadPredictor } from '../decks.ts'
import { Luck } from '../engine/luck.ts'
import type { Predictor } from '../engine/predictor.ts'
import { costOf } from '../engine/rules.ts'
import type { Belief, Play, Side } from '../engine/types.ts'
import { HAND_LIMIT, ME, OPP, SLOTS } from '../engine/types.ts'
import { lostMatch } from '../match.ts'
import {
  current, editLane, EMPTY, energyOf, fromTurn, isToken, load, questions, save, setAt, shownByThem, theirEnergyOf, theirHandOf,
  byChoice, toTurn, unknownCards, type Setup,
} from '../setup.ts'
import { answer, solve, type Solution } from '../solver/pool.ts'
import { describe, threatsTo } from '../view.ts'

const HANDS = 1000
const PLACE = ['Left', 'Middle', 'Right']

type Open =
  | { kind: 'pick'; title: string; choices: Choice[]; room: number; pick: (name: string) => void }
  | { kind: 'card'; side: Side; loc: number; index: number }
  | null
type NameList = 'discarded' | 'oppDiscarded' | 'seen'

export function YourTurn() {
  const [setup, setSetup] = useState(load)
  const [open, setOpen] = useState<Open>(null)
  const [predictor, setPredictor] = useState<Predictor | null>(null)
  const [error, setError] = useState('')
  const [work, setWork] = useState<string | null>(null)
  const [found, setFound] = useState<{ solution: Solution; beliefs: Belief[] } | null>(null)
  const [plays, setPlays] = useState<Play[]>([])
  const answerRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (found) answerRef.current?.scrollIntoView({ block: 'nearest' }) }, [found])

  const getDecks = () => loadPredictor().then((p) => { setPredictor(p); return p })
  useEffect(() => { getDecks().catch((e: Error) => setError(e.message)) }, [])

  const turn = useMemo(() => toTurn(setup), [setup])
  const game = useMemo(() => current(setup, turn), [setup, turn])
  const shown = useMemo(() => shownByThem(setup), [setup])
  const threats = useMemo(() => (found ? threatsTo(turn, plays, found.beliefs) : []), [turn, plays, found])
  const ask = questions(setup), unknown = unknownCards(setup), choices = byChoice(setup)

  /** Any change makes the old answer wrong, so it goes away. */
  function change(update: (s: Setup) => Setup) {
    setSetup((old) => {
      const next = update(old)
      save(next)
      return next
    })
    setFound(null)
    setPlays([])
  }
  const set = (part: Partial<Setup>) => change((s) => ({ ...s, ...part }))

  const addCard = (side: Side, loc: number) => setOpen({
    kind: 'pick', title: `${side === ME ? 'Your' : 'Their'} cards, ${PLACE[loc].toLowerCase()}`, choices: BOARD_CHOICES,
    room: SLOTS - setup.board[side][loc].length,
    pick: (name) => change((s) => ({
      ...editLane(s, side, loc, (cards) => [...cards, { name, shown: null, ...(isToken(name) ? { created: true } : {}) }]),
      last: isToken(name) ? s.last : setAt(s.last, side, name),
    })),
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

  const editing = open?.kind === 'card' ? setup.board[open.side][open.loc][open.index] : undefined

  return (
    <>
      <p class="intro">Copy your last turn in here before you play it. The solver guesses the opponent's hand and ranks your plays.</p>
      <fieldset class="table" disabled={work !== null}>
        <legend class="hidden">Your board</legend>
        <div class="actions">
          <button onClick={() => change(() => fromTurn(lostMatch.turn))}>Load an example</button>
          <button onClick={() => change(() => EMPTY)}>Clear the board</button>
        </div>
        <EditBoard
          setup={setup} game={game} preview={plays} add={addCard}
          edit={(side, loc, index) => setOpen({ kind: 'card', side, loc, index })}
          setLocation={(loc) => setOpen({
            kind: 'pick', title: `${PLACE[loc]} location`, choices: LOCATION_CHOICES, room: 1,
            pick: (name) => change((s) => ({ ...s, locations: setAt(s.locations, loc, name), used: s.used.filter(([, l]) => l !== loc) })),
          })}
        />

        <section class="panel">
          <h2>Your hand</h2>
          <p>Keep the cards in the same order as in the game.</p>
          <div class="hand-list">
            {setup.hand.map((card, i) => (
              <div class="hand-card" key={i}>
                <strong>{card.name}</strong>
                <NumberField label="Cost" value={costOf(turn, card.name)} set={(cost) => set({ hand: setAt(setup.hand, i, { ...card, cost }) })} />
                <button aria-label={`Remove ${card.name} from your hand`} onClick={() => set({ hand: setup.hand.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
          </div>
          {setup.hand.length < HAND_LIMIT && (
            <button class="add" onClick={() => setOpen({
              kind: 'pick', title: 'Your hand', choices: HAND_CHOICES, room: HAND_LIMIT - setup.hand.length,
              pick: (name) => change((s) => ({ ...s, hand: [...s.hand, { name, cost: null }] })),
            })}>Add card to hand</button>
          )}
        </section>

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
          {names('discarded', 'Cards you discarded')}
          {names('oppDiscarded', 'Cards they discarded')}
          {names('seen', "Other cards you've seen from them")}
        </section>
      </fieldset>

      <aside>
        <Guess predictor={predictor} shown={shown} error={error} />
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
            <button class="main" onClick={findBest} disabled={work !== null || !setup.hand.length}>{work ?? 'Find my best play'}</button>
            {!setup.hand.length && <p>Add the cards in your hand first.</p>}
          </section>
        )}
      </aside>

      {open?.kind === 'pick' && <Picker key={open.title} {...open} close={() => setOpen(null)} />}
      {open?.kind === 'card' && editing && (
        <CardEditor
          card={editing}
          power={game.powers(open.loc)[open.side][open.index]}
          theirs={open.side === OPP}
          last={setup.last[open.side] === editing.name}
          set={(card) => change((s) => editLane(s, open.side, open.loc, (cards) => setAt(cards, open.index, card)))}
          setLast={(on) => set({ last: setAt(setup.last, open.side, on ? editing.name : null) })}
          remove={() => {
            setOpen(null)
            change((s) => editLane(s, open.side, open.loc, (cards) => cards.filter((_, i) => i !== open.index)))
          }}
          close={() => setOpen(null)}
        />
      )}
    </>
  )
}
