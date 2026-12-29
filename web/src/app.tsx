import { useEffect, useState } from 'preact/hooks'
import { lostMatch } from './match.ts'
import { LostMatch } from './screens/LostMatch.tsx'
import { YourTurn } from './screens/YourTurn.tsx'

const YOURS = '#your-turn'

export function App() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  const yours = hash === YOURS
  return (
    <main>
      <header>
        <h1>Snap Out of It</h1>
        <nav>
          <a href="#" aria-current={yours ? undefined : 'page'}>The match I lost</a>
          <a href={YOURS} aria-current={yours ? 'page' : undefined}>Your own turn</a>
        </nav>
      </header>
      {yours ? <YourTurn /> : <LostMatch match={lostMatch} />}
      <footer>
        <p>
          <a href="https://github.com/sanketvagal/snap-out-of-it">See the code</a>. This is a fan project with no connection to Marvel, Second Dinner or Nuverse.
        </p>
      </footer>
    </main>
  )
}
