/** Dragging with a mouse, finger or pen. Drop spots are elements with a data-drop attribute. */
import { useEffect, useRef, useState } from 'preact/hooks'

const SLOP = 8 // pixels to move before a tap becomes a drag
const CARD = [72, 96] // size of a card dragged out of a button
const SPRING = 180 // milliseconds to fly back after a bad drop

interface Held<T> {
  item: T
  box: { left: string; top: string; width: string; height: string } // where it was picked up, as CSS
}

/** `drop` says whether the item can stay where it was let go. If not, it springs back. */
export function useDrag<T>(drop: (item: T, target: string | null) => boolean) {
  const [held, setHeld] = useState<Held<T> | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const latest = useRef(drop)
  latest.current = drop
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const start = (item: T) => (down: PointerEvent) => {
    if (down.button !== 0 || !down.isPrimary || stop.current) return
    const from = down.currentTarget as HTMLElement
    let going = false
    let shift = 'translate(0, 0)'

    const move = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return
      const x = e.clientX - down.clientX, y = e.clientY - down.clientY
      if (!going) {
        if (Math.hypot(x, y) < SLOP) return
        going = true
        ghost.current?.getAnimations().forEach((a) => a.cancel()) // the last card may still be flying back
        const isCard = from.offsetHeight > from.offsetWidth // or a button with a card's name on it
        const around = isCard ? from.getBoundingClientRect() : new DOMRect(down.clientX, down.clientY, 0, 0) // bigger than the card when it is tilted
        const width = isCard ? from.offsetWidth : CARD[0], height = isCard ? from.offsetHeight : CARD[1]
        setHeld({ item, box: {
          left: `${around.x + (around.width - width) / 2}px`, top: `${around.y + (around.height - height) / 2}px`,
          width: `${width}px`, height: `${height}px`,
        } })
      }
      shift = `translate(${x}px, ${y}px)`
      if (ghost.current) ghost.current.style.transform = shift
      setOver(targetAt(e))
    }
    const finish = (target: string | null) => {
      stop.current?.()
      if (!going) return
      skipClick()
      setOver(null)
      const card = ghost.current
      if (latest.current(item, target) || !card || matchMedia('(prefers-reduced-motion: reduce)').matches) return setHeld(null)
      card.animate([{ transform: shift }, { transform: 'translate(0, 0)' }], { duration: SPRING, easing: 'ease-out', fill: 'forwards' })
        .onfinish = () => setHeld(null)
    }
    const up = (e: PointerEvent) => { if (e.pointerId === down.pointerId) finish(targetAt(e)) }
    const cancel = () => finish(null)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel() }

    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', cancel)
    addEventListener('keydown', key)
    stop.current = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', cancel)
      removeEventListener('keydown', key)
      stop.current = null
    }
  }
  return { held, over, ghost, start }
}

const targetAt = (e: PointerEvent) =>
  document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]')?.dataset.drop ?? null

/** Letting go of a drag also fires a click, which would pick the card. */
function skipClick() {
  const skip = (e: Event) => { e.stopPropagation(); e.preventDefault() }
  addEventListener('click', skip, { capture: true, once: true })
  setTimeout(() => removeEventListener('click', skip, { capture: true }), 0)
}
