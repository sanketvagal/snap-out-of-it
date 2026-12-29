import { render } from 'preact'
import { App } from './app.tsx'
import { lostMatch } from './match.ts'
import './style.css'

render(<App match={lostMatch} />, document.getElementById('app')!)
