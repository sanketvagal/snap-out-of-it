import { useMemo, useState } from 'preact/hooks'
import { Board } from './components/Board.tsx'
import { Hand } from './components/Hand.tsx'
import { Results } from './components/Results.tsx'
import { Verdict } from './components/Verdict.tsx'
import { costOf } from './engine/rules.ts'
import type { Play } from './engine/types.ts'
import type { Match } from './match.ts'
import { solve, type Solution } from './solver/pool.ts'
import { energyLeft, finish, legality, planned, type Ending } from './view.ts'

const LOCS = [0, 1, 2]

export function App({ match }: { match: Match }) {
  const { turn, beliefs, reply } = match
  const [plays, setPlays] = useState<Play[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [ending, setEnding] = useState<Ending | null>(null)
  const [solution, setSolution] = useState<Solution | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')

  const legal = useMemo(() => legality(turn), [turn])
  const board = useMemo(() => ending?.board ?? planned(turn, plays), [turn, plays, ending])
  const canAdd = (name: string, loc: number) => legal([...plays, [name, loc]])
  const hand = turn.hand
    .filter((name) => !plays.some(([p]) => p === name))
    .map((name) => ({ name, cost: costOf(turn, name), playable: !ending && LOCS.some((l) => canAdd(name, l)) }))

  function change(next: Play[]) {
    setPlays(legal(next) ? next : [])
    setSelected(null)
    setEnding(null)
  }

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
    <main>
      <header>
        <h1>Snap Out of It</h1>
        <p>I lost this Marvel Snap match on the last turn. Win two of the three locations to do better than I did.</p>
      </header>

      <div class="table">
        <Board
          spots={board}
          locations={turn.locations}
          texts={match.places}
          canPlace={(loc) => !ending && selected !== null && canAdd(selected, loc)}
          place={(loc) => change([...plays, [selected!, loc]])}
          takeBack={(order) => change(plays.filter((_, i) => i !== order - 1))}
        />
        {ending ? (
          <Verdict ending={ending} replyText={match.replyText} again={() => change([])} />
        ) : (
          <>
            <Hand cards={hand} energy={energyLeft(turn, plays)} selected={selected} select={setSelected} />
            <div class="actions">
              <button class="main" onClick={() => { setSelected(null); setEnding(finish(turn, plays, reply, beliefs)) }}>End turn</button>
              <button onClick={() => change(match.played)}>Show what I played</button>
            </div>
          </>
        )}
      </div>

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
          </section>
        )}
      </aside>

      <footer>
        <p>
          <a href="https://github.com/sanketvagal/snap-out-of-it">See the code</a>. This is a fan project with no connection to Marvel, Second Dinner or Nuverse.
        </p>
      </footer>
    </main>
  )
}
