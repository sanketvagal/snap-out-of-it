import { useEffect, useRef } from 'preact/hooks'
import TEXT from '../data/text.json' with { type: 'json' }
import { NO_ABILITY } from '../engine/rules.ts'
import { CardFace } from './Card.tsx'

const text = (name: string) => (TEXT as Record<string, string>)[name]
  ?? (NO_ABILITY.has(name) ? 'This card has no ability.' : "I don't have this card's text.")

interface Props {
  name: string
  cost?: number
  power: number
  note?: string
  focus: boolean // move the keyboard here, for cards opened from the board
  takeBack?: () => void
  close: () => void
}

/** A large card with what it does. It covers only the opponent's side, so you can still choose a location. */
export function Detail({ name, cost, power, note, focus, takeBack, close }: Props) {
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!focus) return
    const opener = document.activeElement as HTMLElement | null
    first.current?.focus({ preventScroll: true })
    return () => { if (opener?.isConnected) opener.focus({ preventScroll: true }) }
  }, [focus, name])
  return (
    <div class="detail-place">
      <section class="detail" aria-label={name} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div class="big"><CardFace name={name} cost={cost} power={power} /></div>
        <div class="says" aria-live="polite">
          <h2>{name}</h2>
          <p>{text(name)}</p>
          {note && <p class="stop">{note}</p>}
          <div class="actions">
            {takeBack && <button class="take" onClick={takeBack}>Take back</button>}
            <button class="close" ref={first} onClick={close}>Close</button>
          </div>
        </div>
      </section>
    </div>
  )
}
