interface Props {
  energy: number
  undo?: () => void // missing when there is nothing to undo
  action: string // what the main button says
  act?: () => void // missing when it can't be pressed
}

/** Undo, Energy and the main button, in the places a Snap player looks for them. */
export function TurnBar({ energy, undo, action, act }: Props) {
  return (
    <div class="turn-bar">
      <button onClick={undo} disabled={!undo}>Undo</button>
      <p class="energy"><b>{energy}</b> <span>Energy left</span></p>
      <button class="main" onClick={act} disabled={!act}>{action}</button>
    </div>
  )
}
