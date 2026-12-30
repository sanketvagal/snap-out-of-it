import type { ComponentChildren } from 'preact'

export interface Chip {
  name: string
  note?: string
  pressed: boolean
  disabled?: boolean
  grab?: (e: PointerEvent) => void // starts dragging it
}

/** A block of cards that take one tap each. */
export function Tray({ chips, tap, children }: { chips: Chip[]; tap: (name: string) => void; children?: ComponentChildren }) {
  return (
    <div class="tray">
      {children}
      {chips.length > 0 && (
        <div class="chips">
          {chips.map(({ name, note, pressed, disabled, grab }) => (
            <button key={name} class={grab && 'grabs'} aria-pressed={pressed} disabled={disabled} onClick={() => tap(name)} onPointerDown={grab}>
              <span>{name}</span>{note && <small>{note}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
