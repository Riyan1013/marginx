import { useState } from "react"
import { analyse } from "@/lib/studio/api"
import { type FieldErrors, type StudioForm, buildRequest, withRate } from "@/lib/studio/form"
import { formatMoney } from "@/lib/studio/format"
import { loadLatestRate } from "@/lib/studio/latest-rate"
import { type NumberStyle, toStyle } from "@/lib/studio/number-input"
import { type QuotePair, rateSentence } from "@/lib/studio/quote"
import { longDate, originOf, originText, storedRate } from "@/lib/studio/rates"
import type { LatestRate } from "@/types/rates"
import type { StudioAnalysisResponse } from "@/types/studio"
import { SCENARIO_META } from "./scenario-meta"
import { Button, Card, STATUS_TEXT, cx } from "./ui"

type Comparison =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "failed"; message: string }
  /** `key`: the inputs it was worked out from; once they change it is no longer shown. */
  | { kind: "ready"; key: string; latest: LatestRate; before: StudioAnalysisResponse; after: StudioAnalysisResponse }

interface CompareRateProps {
  /** The analysis on screen, stored-format text. */
  values: StudioForm
  /** Its Base rate as the field shows it. */
  shownRate: string
  inputErrors: FieldErrors
  pair: QuotePair
  numberStyle: NumberStyle
  isSaved: boolean
  onAccept: (latest: LatestRate) => void
}

/**
 * For an opened saved analysis: what its profit would be at the latest rate.
 * Both columns come from the engine. The analysis itself is not touched until
 * the user accepts, and the saved copy not until they save.
 */
export function CompareRate({ values, shownRate, inputErrors, pair, numberStyle, isSaved, onAccept }: CompareRateProps) {
  const [state, setState] = useState<Comparison>({ kind: "idle" })
  /** The rate the user accepted here, until it is saved or changed. */
  const [accepted, setAccepted] = useState<string | null>(null)
  const built = buildRequest(values, null, inputErrors)
  const key = built.kind === "ok" ? JSON.stringify(built.request) : null
  const sentence = (rate: string) =>
    rateSentence(values.exchangeRateQuote, values.sourceCurrency, values.targetCurrency, rate)

  const compare = async () => {
    if (built.kind !== "ok" || key === null) return
    setState({ kind: "checking" })
    const latest = await loadLatestRate(pair)
    if (!latest) {
      setState({ kind: "failed", message: "The latest rate is not available right now. Nothing has changed." })
      return
    }
    const other = buildRequest(withRate(values, storedRate(latest), originOf(latest)), null, inputErrors)
    const [before, after] = await Promise.all([
      analyse(built.request),
      other.kind === "ok" ? analyse(other.request) : Promise.resolve({ kind: "unreachable" as const }),
    ])
    setState(
      before.kind === "ok" && after.kind === "ok"
        ? { kind: "ready", key, latest, before: before.data, after: after.data }
        : { kind: "failed", message: "The comparison could not be calculated. Nothing has changed." },
    )
  }

  const shown = state.kind === "ready" && state.key === key ? state : null
  const ownRate = (["best", "worst"] as const).filter((scenario) => values[scenario].exchangeRate.trim() !== "")

  return (
    <Card aria-labelledby="compare-rate-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="compare-rate-heading" className="text-base font-semibold tracking-[-0.01em]">
            This analysis uses {sentence(shownRate)}
          </h2>
          <p role="status" className="text-[13px] text-ink-2">
            {originText(values.rateOrigin)}
            {accepted === values.base.exchangeRate && !isSaved && ". Save changes to keep this rate."}
          </p>
        </div>
        {!shown && (
          <Button onClick={compare} disabled={key === null || state.kind === "checking"} aria-busy={state.kind === "checking"}>
            {state.kind === "checking" ? "Comparing…" : "Compare with latest rate"}
          </Button>
        )}
      </div>

      <div role="status" className="contents">
        {state.kind === "failed" && <p className="text-[13px] text-ink-2">{state.message}</p>}
        {shown && (
          <>
            <p className="text-[13px] text-ink-2">
              {shown.latest.status === "last_good"
                ? "The latest rate could not be fetched, so this uses the last one we have: "
                : "Latest reference rate: "}
              {sentence(toStyle(storedRate(shown.latest), numberStyle))}, {shown.latest.source}, {longDate(shown.latest.rateDate)}.
            </p>
            <table className="w-full max-w-xl border-collapse text-[13px]">
              <caption className="sr-only">Profit per unit at the current and the latest exchange rate</caption>
              <thead>
                <tr className="border-b border-line text-ink-2">
                  <th scope="col" className="py-2 pr-3 text-left font-medium">Profit per unit</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Now</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Latest rate</th>
                </tr>
              </thead>
              <tbody>
                {(["base", "best", "worst"] as const).map((scenario) => (
                  <tr key={scenario} className="border-b border-line last:border-0">
                    <th scope="row" className="py-2 pr-3 text-left font-medium">{SCENARIO_META[scenario].name}</th>
                    {[shown.before, shown.after].map((result, index) => (
                      <td
                        key={index}
                        className={cx(
                          "py-2 text-right font-mono tabular-nums",
                          index === 0 ? "px-3" : "pl-3",
                          STATUS_TEXT[result.scenarios[scenario].status],
                        )}
                      >
                        {formatMoney(result.scenarios[scenario].netProfit, result.targetCurrency)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {ownRate.length > 0 && (
              <p className="text-[13px] text-ink-2">
                {ownRate.map((scenario) => SCENARIO_META[scenario].name).join(" and ")}{" "}
                {ownRate.length === 1 ? "has its own rate, which stays" : "have their own rates, which stay"} the same.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => {
                  setState({ kind: "idle" })
                  setAccepted(storedRate(shown.latest))
                  onAccept(shown.latest)
                }}>
                Use the latest rate
              </Button>
              <Button onClick={() => setState({ kind: "idle" })}>Keep this rate</Button>
              <span className="text-[13px] text-ink-3">Nothing changes until you choose.</span>
            </div>
          </>
        )}
      </div>
    </Card>
  )
}
