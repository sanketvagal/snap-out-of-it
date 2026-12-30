import { useMemo } from 'preact/hooks'
import { artFor } from '../art.ts'

/** The only place that decides what the picture on a card is. */
export function Picture({ name }: { name: string }) {
  const { hue, second, shapes, lines } = useMemo(() => artFor(name), [name])
  return (
    <svg
      class={lines ? 'picture lines' : 'picture'} viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true"
      style={{ background: `linear-gradient(160deg, hsl(${hue} 65% 46%), hsl(${second} 60% 20%))` }}
    >
      <path d={shapes} />
    </svg>
  )
}

/** The back of a card that hasn't been revealed. */
export const CardBack = () => <span class="face back"><span>?</span></span>

/** What is printed on a card. The button or div around it gives it a size. */
export function CardFace({ name, cost, power }: { name: string; cost?: number; power: number }) {
  return (
    <span class="face">
      <Picture name={name} />
      {cost !== undefined && <span class="gem cost" aria-hidden="true">{cost}</span>}
      <span class="gem power" aria-hidden="true">{+power.toFixed(1)}</span>
      <span class="title" aria-hidden="true">{name}</span>
    </span>
  )
}
