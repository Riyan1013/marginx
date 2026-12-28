import { useEffect, useRef, useState } from "react"
import { type RateState, loadLatestRate } from "@/lib/studio/latest-rate"
import type { QuotePair } from "@/lib/studio/quote"
import { type RateOrigin, localToday, longDate, originText, rateWarnings } from "@/lib/studio/rates"
import type { LatestRate } from "@/types/rates"
import { Icon } from "./ui"

/**
 * Asks for the latest rate when the user presses the button, and hands it over
 * only if nothing it depends on changed meanwhile (`guard`: the pair and the
 * rate in the field), so a slow answer never overwrites newer typing.
 */
export function useTakeLatest(pair: QuotePair | null, guard: string, onTake: (latest: LatestRate) => void) {
  const [checking, setChecking] = useState(false)
  const current = useRef({ guard, onTake })
  useEffect(() => {
    current.current = { guard, onTake }
  })
  const take = async () => {
    if (!pair || checking) return
    setChecking(true)
    const latest = await loadLatestRate(pair)
    setChecking(false)
    if (latest && current.current.guard === guard) current.current.onTake(latest)
  }
  return { checking, take }
}

export function UseLatestRateButton({ id, checking, disabled, onClick }: { id?: string; checking: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={checking}
      className="rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium text-accent hover:bg-accent-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
    >
      {checking ? "Checking…" : "Use latest rate"}
    </button>
  )
}

interface RateInfoProps {
  id: string
  /** The rate as shown in the field; blank shows no origin. */
  shown: string
  /** The rate as a number, or null while it is not one. */
  rate: number | null
  origin: RateOrigin | undefined
  pair: QuotePair | null
  state: RateState | null
  /** Extra things to say about this form's rate. */
  notes?: string[]
  /** One sentence on why the real rate is usually worse. */
  advice: string
}

/** Under the exchange rate: where it came from, its date, and anything worth checking. */
export function RateInfo({ id, shown, rate, origin, pair, state, notes = [], advice }: RateInfoProps) {
  const latest = state?.kind === "ready" ? state.latest : null
  const warnings = pair ? rateWarnings({ origin, rate, pair, latest, today: localToday() }) : []
  return (
    <div id={id} className="flex flex-col gap-1 text-[13px] leading-[18px]">
      <div role="status" className="flex flex-col gap-1">
        {shown.trim() !== "" && <p className="text-ink-2">{originText(origin)}</p>}
        {warnings.map((text) => (
          <p key={text} className="flex items-start gap-1.5 text-warn">
            <Icon.Warning className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {text}
          </p>
        ))}
        {notes.map((text) => (
          <p key={text} className="text-ink-2">
            {text}
          </p>
        ))}
        {state?.kind === "unavailable" && (
          <p className="text-ink-2">The latest rate is not available right now. You can still type a rate.</p>
        )}
        {latest?.status === "last_good" && (
          <p className="text-ink-2">
            The latest rate could not be fetched. The last one we have from {latest.source} is for {longDate(latest.rateDate)}.
          </p>
        )}
      </div>
      <p className="text-ink-3">{advice}</p>
    </div>
  )
}
