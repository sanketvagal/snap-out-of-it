import type { ComponentChildren } from 'preact'

export interface Chip {
  name: string
  note?: string
  pressed: boolean
  disabled?: boolean
}

/** A block of cards that take one tap each. */
export function Tray({ title, chips, tap, children }: { title: string; chips: Chip[]; tap: (name: string) => void; children?: ComponentChildren }) {
  return (
    <section class="tray">
      <h2>{title}</h2>
      {children}
      {chips.length > 0 && (
        <div class="chips">
          {chips.map(({ name, note, pressed, disabled }) => (
            <button key={name} aria-pressed={pressed} disabled={disabled} onClick={() => tap(name)}>
              <span>{name}</span>{note && <small>{note}</small>}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
