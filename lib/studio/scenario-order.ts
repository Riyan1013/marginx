/**
 * Says when Best makes less profit than Base, or Worst makes more, and which of
 * its own inputs cause that. Reads the engine's results; changes nothing.
 */

import type { NumericField, ScenarioResult, StudioAnalysisResponse } from "@/types/studio"
import { formatMoney } from "./format"
import { type NumberStyle, formatNumber } from "./number-input"
import { adverseDirection } from "./quote"

const NAMES: Record<NumericField, string> = {
  sellingPrice: "selling price",
  exchangeRate: "exchange rate",
  productCost: "product cost",
  otherFixedCosts: "other fixed costs",
  shippingCost: "shipping cost",
  platformFeePercent: "platform fee",
  paymentFeePercent: "payment fee",
}

/** Whether a higher value of this input leaves the seller more profit. */
function higherIsBetter(field: NumericField, result: StudioAnalysisResponse): boolean {
  if (field === "exchangeRate") return adverseDirection(result.exchangeRateQuote) === "down"
  return field === "sellingPrice"
}

/** The scenario's own inputs that push its profit the wrong way compared with Base. */
function causes(own: ScenarioResult, base: ScenarioResult, better: boolean, result: StudioAnalysisResponse): NumericField[] {
  return (Object.keys(NAMES) as NumericField[]).filter((field) => {
    const difference = own.inputs[field] - base.inputs[field]
    if (difference === 0) return false
    // Without costs in the source currency nothing is converted.
    if (field === "exchangeRate" && own.inputs.productCost + own.inputs.otherFixedCosts === 0) return false
    return difference > 0 === higherIsBetter(field, result) === better
  })
}

export function orderWarnings(result: StudioAnalysisResponse, style: NumberStyle): string[] {
  const { base } = result.scenarios
  const money = (scenario: ScenarioResult) => formatMoney(scenario.netProfit, result.targetCurrency)
  const warnings: string[] = []
  for (const key of ["best", "worst"] as const) {
    const own = result.scenarios[key]
    const better = key === "worst" // Worst is out of order when it does better, Best when it does worse
    const outOfOrder = better ? own.netProfit > base.netProfit : own.netProfit < base.netProfit
    if (!outOfOrder || money(own) === money(base)) continue // a difference nobody can see
    const start = `${key === "best" ? "Best makes less" : "Worst makes more"} profit than Base`
    const fields = causes(own, base, better, result)
    const favourable = better ? "more favourable" : "less favourable"
    if (fields.length === 0) {
      warnings.push(`${start}. Check its inputs under Scenario assumptions.`)
    } else if (fields.length === 1 && fields[0] === "exchangeRate") {
      const rate = (scenario: ScenarioResult) => formatNumber(scenario.inputs.exchangeRate, "rate", style)
      warnings.push(`${start}, because its own exchange rate (${rate(own)}) is ${favourable} than Base's (${rate(base)}).`)
    } else {
      const names = fields.map((field) => NAMES[field])
      const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
      const are = names.length > 1 || fields[0] === "otherFixedCosts" ? "are" : "is"
      warnings.push(`${start}, because its own ${list} ${are} ${favourable} than Base's.`)
    }
  }
  return warnings
}
