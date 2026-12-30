import { useEffect, useRef, useState } from 'preact/hooks'
import { stillness } from '../reveal.ts'

const TIME = 400

/** A number that counts to its new value. */
export function Count({ value, moving }: { value: number; moving: boolean }) {
  const [shown, setShown] = useState(value)
  const now = useRef(value)
  useEffect(() => {
    const from = now.current
    const set = (v: number) => { now.current = v; setShown(v) }
    if (!moving || from === value || stillness()) return set(value)
    let frame = 0
    const start = performance.now()
    const tick = (time: number) => {
      const done = Math.min(1, Math.max(0, time - start) / TIME)
      set(done < 1 ? Math.round(from + (value - from) * done) : value)
      if (done < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value, moving])
  return <>{+(moving ? shown : value).toFixed(1)}</>
}
