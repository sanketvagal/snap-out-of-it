interface Props {
  energy: number
  undo?: () => void // missing when there is nothing to undo
  end: () => void
}

/** Undo, Energy and End turn, in the places a Snap player looks for them. */
export function TurnBar({ energy, undo, end }: Props) {
  return (
    <div class="turn-bar">
      <button onClick={undo} disabled={!undo}>Undo</button>
      <p class="energy"><b>{energy}</b> <span>Energy left</span></p>
      <button class="main" onClick={end}>End turn</button>
    </div>
  )
}
