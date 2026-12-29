import type { Threat } from '../view.ts'
import { describeReply, percent } from '../view.ts'

export function Threats({ threats }: { threats: Threat[] }) {
  const total = new Map<string, number>() // the same cards can come with different hands behind them
  for (const { reply, chance } of threats) total.set(describeReply(reply), (total.get(describeReply(reply)) ?? 0) + chance)
  const rows = [...total].sort((a, b) => b[1] - a[1]).slice(0, 5)
  if (!rows.length) return <p>Nothing I tried beats this play.</p>
  return (
    <ul class="threats">
      {rows.map(([name, chance]) => <li key={name}>{name} <small>{percent(chance)}</small></li>)}
    </ul>
  )
}
