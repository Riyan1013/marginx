/**
 * Which costs an estimate counts, for the list under the Quick estimate /
 * Full costs switch. It only describes what the form will send: nothing is
 * calculated here.
 */

import { readStoredNumber } from "../studio/number-input"
import { type FullForm, type NumericKey, convertsPayout, isIndia } from "./form"

export type EstimateMode = "quick" | "full"

export const COSTS = [
  { key: "product", label: "Product" },
  { key: "shipping", label: "Shipping" },
  { key: "other", label: "Other costs" },
  { key: "fees", label: "Percentage fees" },
  { key: "tax", label: "Tax" },
  { key: "duty", label: "Duty" },
  { key: "conversion", label: "Conversion fees" },
  { key: "returns", label: "Returns" },
  { key: "advertising", label: "Advertising" },
] as const

export type CostKey = (typeof COSTS)[number]["key"]

/** Counted now; counted as soon as it is entered; or left out of this estimate. */
export type CostState = "included" | "optional" | "excluded"

export interface Coverage {
  states: Readonly<Record<CostKey, CostState>>
  /** Why a cost is left out, shown after its name: "Duty: buyer pays". */
  notes: Partial<Record<CostKey, string>>
  /** The costs that are in the calculation. */
  included: readonly CostKey[]
  /** One or two short sentences: what is counted, and why something is not. */
  summary: string
}

const coverage = (states: Record<CostKey, CostState>, summary: string, notes: Coverage["notes"] = {}): Coverage => ({
  states,
  notes,
  summary,
  included: COSTS.map((cost) => cost.key).filter((key) => states[key] === "included"),
})

export const QUICK_COVERAGE = coverage(
  {
    product: "included", shipping: "included", other: "included", fees: "included",
    tax: "excluded", duty: "excluded", conversion: "excluded", returns: "excluded", advertising: "excluded",
  },
  "Counts product, shipping, other costs and percentage fees, in three scenarios.",
)

/** Everything Full costs keeps apart from product, delivery, duty and fees. */
const OTHER_COSTS: readonly NumericKey[] = ["otherCosts", "packaging", "insurance", "insurancePercent", "brokeragePerShipment"]

/** What Full costs counts for the chosen way of selling and the figures typed so far. */
export function fullCoverage(form: FullForm, values: Record<NumericKey, string>): Coverage {
  const method = form.method
  if (!method) {
    return coverage(
      {
        product: "included", shipping: "included", other: "included", fees: "included",
        tax: "optional", duty: "optional", conversion: "optional", returns: "optional", advertising: "optional",
      },
      "Can also count tax, duty, conversion fees, returns and advertising. Choose how you sell to see which apply.",
    )
  }
  const india = isIndia(method)
  const converts = convertsPayout(form)
  // A cost gets its check only when a figure above 0 for it is in the form. Product, shipping
  // and percentage fees keep theirs: without them there is no result at all.
  const entered = (key: NumericKey) => (readStoredNumber(values[key]) ?? 0) > 0
  const onceEntered = (...keys: NumericKey[]): CostState => (keys.some(entered) ? "included" : "optional")

  const states: Record<CostKey, CostState> = {
    product: "included",
    shipping: "included",
    fees: "included",
    other: onceEntered(...OTHER_COSTS),
    tax: india ? "excluded" : onceEntered("vatRatePercent"), // US sales tax is never calculated
    duty: method !== "IN_US_DDP" ? "excluded" : entered("customsValue") && entered("dutyRatePercent") ? "included" : "optional",
    // A UK payout is converted only if another currency is chosen under More costs.
    // "The rate includes the fee" counts it through the rate itself.
    conversion: converts ? onceEntered(form.rateIncludesMargin ? "exchangeRate" : "fxFeePercent") : "optional",
    returns: onceEntered("returnRatePercent"),
    advertising: onceEntered("advertisingPerUnit", "advertisingPercent"),
  }
  const notes: Coverage["notes"] = india
    ? { tax: "not calculated", ...(method === "IN_US_DAP" ? { duty: "buyer pays" } : {}) }
    : { duty: "does not apply" }

  const parts: string[] = []
  if (india) {
    parts.push(`${method === "IN_US_DDP" ? "You pay" : "The buyer pays"} import duty. US sales tax is not calculated.`)
  } else {
    if (states.tax === "included") parts.push(method === "GB_GB_SELLER_VAT" ? "You pay the VAT." : "The marketplace pays the VAT.")
    parts.push("UK stock has no import duty.")
  }
  const { returns, advertising } = states
  if (returns === "optional" && advertising === "optional") parts.push("Returns and advertising count once entered.")
  else if (returns === "optional") parts.push("Returns count once you enter a return rate.")
  else if (advertising === "optional") parts.push("Advertising counts once entered.")
  return coverage(states, parts.join(" "), notes)
}
