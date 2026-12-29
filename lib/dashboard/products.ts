/**
 * What the dashboard says about a product. It only reads the engine's own
 * results: it picks, counts and sorts them, and never works out a figure.
 */

import { type RateOrigin, MAX_AGE_DAYS, daysBetween, longDate } from "../studio/rates"
import type { StudioAnalysisResponse } from "../../types/studio"

export type Standing =
  /** Base loses money. */
  | "loses_now"
  /** Base does not, the worst case does. */
  | "loses_worst"
  | "breaks_even"
  | "profitable"

export function standingOf({ scenarios }: StudioAnalysisResponse): Standing {
  if (scenarios.base.status === "LOSS") return "loses_now"
  if (scenarios.worst.status === "LOSS") return "loses_worst"
  return scenarios.base.status === "BREAK_EVEN" ? "breaks_even" : "profitable"
}

/** A worst case left empty is calculated with the Base inputs, so it says nothing of its own. */
export const hasWorstCase = ({ scenarios }: StudioAnalysisResponse) => scenarios.worst.changedFields.length > 0

/** Base and worst case in one line: a product is never just "profitable" when its worst case is not. */
export function verdictOf(data: StudioAnalysisResponse): string {
  const { base, worst } = data.scenarios
  if (base.status === "LOSS") return "Loses money now"
  const now = base.status === "BREAK_EVEN" ? "Breaks even now" : "Profitable now"
  if (!hasWorstCase(data)) return `${now}, no worst case entered`
  if (worst.status === "LOSS") return `${now}, loses money in worst case`
  if (worst.status === "BREAK_EVEN") return `${now}, breaks even in worst case`
  return `${now}, profitable in worst case`
}

/** When the exchange rate is from, for a product's small print. */
export function rateDateText(origin: RateOrigin | undefined, today: string): string {
  if (origin?.kind === "example") return "Example rate, not a current one"
  if (!origin || origin.date === "") return "Rate date not recorded"
  const age = daysBetween(origin.date, today)
  const old = age !== null && age > MAX_AGE_DAYS ? `, ${age} days old` : ""
  return `${origin.kind === "reference" ? "Rate from" : "Rate typed on"} ${longDate(origin.date)}${old}`
}
