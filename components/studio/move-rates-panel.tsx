import type { ScenarioKey } from "@/types/studio"
import type { MoveOffer, RateChange, Rates } from "@/lib/studio/move-rates"
import { type NumberStyle, toStyle } from "@/lib/studio/number-input"
import { SCENARIO_META, joinNames } from "./scenario-meta"
import { Button, Icon } from "./ui"

const ORDER: readonly ScenarioKey[] = ["base", "best", "worst"]

function Changes({ from, to, numberStyle }: { from: Rates; to: Rates; numberStyle: NumberStyle }) {
  return (
    <ul className="flex flex-col gap-1">
      {ORDER.filter((key) => from[key] !== to[key]).map((key) => (
        <li key={key} className="flex flex-wrap items-baseline gap-x-2">
          <span className="w-12 font-medium text-ink">{SCENARIO_META[key].name}</span>
          <span className="font-mono tabular-nums text-ink-2">
            {from[key].trim() === "" ? "blank" : toStyle(from[key], numberStyle)}
            <span aria-hidden="true"> → </span>
            <span className="sr-only"> becomes </span>
            <span className="text-ink">{toStyle(to[key], numberStyle)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

interface MoveRatesPanelProps {
  offer: MoveOffer
  numberStyle: NumberStyle
  onChoose: (move: boolean) => void
  onCancel: () => void
}

/** Asks what Best and Worst should do before Base takes the latest rate. Nothing has changed yet. */
export function MoveRatesPanel({ offer, numberStyle, onChoose, onCancel }: MoveRatesPanelProps) {
  const names = joinNames(offer.scenarios)
  const one = offer.scenarios.length === 1
  return (
    <div
      role="group"
      aria-labelledby="move-rates-heading"
      className="flex flex-col gap-3 rounded-[10px] border border-accent bg-raised p-3 text-[13px] leading-[18px]"
    >
      <p id="move-rates-heading" className="font-medium text-ink">
        {names} {one ? "has its own rate. Move it too?" : "have their own rates. Move them too?"}
      </p>
      <Changes from={offer.from} to={offer.moved} numberStyle={numberStyle} />
      <div className="flex flex-col gap-2">
        <Button variant="primary" onClick={() => onChoose(true)}>
          Move {names} by the same percentage
        </Button>
        <Button onClick={() => onChoose(false)}>{one ? "Keep it as it is" : "Keep them as they are"}</Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p className="text-ink-2">Base takes the latest rate either way. Nothing changes until you choose.</p>
    </div>
  )
}

/** What taking the latest rate changed, with a way back. */
export function RateChangeUndo({ change, numberStyle, onUndo }: { change: RateChange; numberStyle: NumberStyle; onUndo: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-[10px] border border-line bg-raised p-3 text-[13px] leading-[18px]">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-medium text-ink">Rates changed</p>
        <Changes from={change.before} to={change.after} numberStyle={numberStyle} />
      </div>
      <Button onClick={onUndo}>Undo</Button>
    </div>
  )
}

/** Best below Base, or Worst above it: said, never blocked or reordered. */
export function OrderWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null
  return (
    <ul className="flex flex-col gap-1.5 rounded-card border border-line bg-raised px-5 py-3 text-[13px] text-warn">
      {warnings.map((text) => (
        <li key={text} className="flex items-start gap-2">
          <Icon.Warning className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {text}
        </li>
      ))}
    </ul>
  )
}
