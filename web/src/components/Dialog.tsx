import type { ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'

interface Props {
  title: string
  done?: string // the button's text
  finish?: () => void // runs only when they press the button, not when they back out
  close: () => void
  children: ComponentChildren
}

export function Dialog({ title, done = 'Done', finish, close, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} aria-label={title} onClose={close} onClick={(e) => e.target === ref.current && close()}>
      <div class="sheet">
        <h2>{title}</h2>
        {children}
        <button class="main" onClick={() => { finish?.(); close() }}>{done}</button>
      </div>
    </dialog>
  )
}
