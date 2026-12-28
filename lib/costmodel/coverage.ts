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

export interface Coverage {
  included: readonly CostKey[]
  /** One or two short sentences: what is counted, and why something is not. */
  summary: string
}

const ALWAYS: readonly CostKey[] = ["product", "shipping", "other", "fees"]

export const QUICK_COVERAGE: Coverage = {
  included: ALWAYS,
  summary: "Counts product, shipping, other costs and percentage fees, in three scenarios.",
}

/** What Full costs counts for the chosen way of selling and the figures typed so far. */
export function fullCoverage(form: FullForm, values: Record<NumericKey, string>): Coverage {
  const method = form.method
  if (!method) {
    return {
      included: ALWAYS,
      summary: "Can also count tax, duty, conversion fees, returns and advertising. Choose how you sell to see which apply.",
    }
  }
  const entered = (key: NumericKey) => (readStoredNumber(values[key]) ?? 0) > 0
  const converts = convertsPayout(form)
  const returns = entered("returnRatePercent")
  const advertising = entered("advertisingPerUnit") || entered("advertisingPercent")

  const included: CostKey[] = [...ALWAYS]
  if (!isIndia(method)) included.push("tax") // US sales tax is never calculated
  if (method === "IN_US_DDP") included.push("duty") // DAP: the buyer pays it. UK stock: there is none
  if (converts) included.push("conversion")
  if (returns) included.push("returns")
  if (advertising) included.push("advertising")

  const parts: string[] = []
  if (isIndia(method)) {
    parts.push(`${method === "IN_US_DDP" ? "You pay" : "The buyer pays"} import duty. US sales tax is not calculated.`)
  } else {
    parts.push(method === "GB_GB_SELLER_VAT" ? "You pay the VAT." : "The marketplace pays the VAT.")
    parts.push(`UK stock has no import duty${converts ? "" : " and no currency conversion"}.`)
  }
  if (!returns && !advertising) parts.push("Returns and advertising count once entered.")
  else if (!returns) parts.push("Returns count once you enter a return rate.")
  else if (!advertising) parts.push("Advertising counts once entered.")
  return { included, summary: parts.join(" ") }
}
