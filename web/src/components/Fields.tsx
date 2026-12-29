import type { ComponentChildren } from 'preact'

interface NumberProps {
  label: string
  value: number
  set: (value: number) => void
  min?: number
  max?: number
}

export function NumberField({ label, value, set, min = 0, max = 99 }: NumberProps) {
  const change = (next: number) => set(Math.max(min, Math.min(max, next)))
  return (
    <div class="number">
      <label>
        <span>{label}</span>
        <input
          type="number" inputMode="numeric" min={min} max={max} value={value}
          onChange={(e) => { if (e.currentTarget.value !== '') change(Math.round(+e.currentTarget.value)) }}
        />
      </label>
      <button aria-label={`${label}: one less`} disabled={value <= min} onClick={() => change(value - 1)}>−</button>
      <button aria-label={`${label}: one more`} disabled={value >= max} onClick={() => change(value + 1)}>+</button>
    </div>
  )
}

export function Check({ checked, set, children }: { checked: boolean; set: (on: boolean) => void; children: ComponentChildren }) {
  return (
    <label class="check">
      <input type="checkbox" checked={checked} onChange={(e) => set(e.currentTarget.checked)} />
      <span>{children}</span>
    </label>
  )
}

/** A list of card names with a way to add and remove them. */
export function Names({ label, names, add, remove }: { label: string; names: string[]; add: () => void; remove: (index: number) => void }) {
  return (
    <div class="names">
      <span>{label}</span>
      <div>
        {names.map((name, i) => (
          <button key={i} aria-label={`Remove ${name}`} onClick={() => remove(i)}>{name} <span aria-hidden="true">×</span></button>
        ))}
        <button class="add" onClick={add} aria-label={`Add to ${label.toLowerCase()}`}>Add card</button>
      </div>
    </div>
  )
}
