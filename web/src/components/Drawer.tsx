import type { ComponentChildren } from 'preact'
import { useRef } from 'preact/hooks'

export interface Tab {
  id: string
  title: string
  body: ComponentChildren
}

interface Props {
  tabs: Tab[]
  tab: string
  open: boolean // only matters on phones, where the drawer slides up. On desktop it's always there.
  away: boolean // out of the way while a card from it is dragged
  disabled: boolean
  show: (tab: string, open: boolean) => void
}

/** The tools for typing in a match: a panel beside the board, or a drawer below it on a phone. */
export function Drawer({ tabs, tab, open, away, disabled, show }: Props) {
  const list = useRef<HTMLDivElement>(null)
  function step(e: KeyboardEvent) {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!by) return
    const next = (tabs.findIndex((t) => t.id === tab) + by + tabs.length) % tabs.length
    show(tabs[next].id, open)
    ;(list.current?.children[next] as HTMLElement).focus()
  }
  return (
    <fieldset
      class={`drawer ${open ? 'open' : ''} ${away ? 'gone' : ''}`} disabled={disabled}
      onKeyDown={(e) => e.key === 'Escape' && show(tab, false)}
    >
      <legend class="hidden">Match details</legend>
      <div class="tabs" role="tablist" ref={list} onKeyDown={step}>
        {tabs.map(({ id, title }) => (
          <button
            key={id} role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`} aria-selected={id === tab} tabIndex={id === tab ? 0 : -1}
            onClick={() => show(id, id !== tab || !open)}
          >{title}</button>
        ))}
      </div>
      {tabs.map(({ id, body }) => (
        <div class="tab-body" key={id} role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={id !== tab}>{body}</div>
      ))}
    </fieldset>
  )
}
