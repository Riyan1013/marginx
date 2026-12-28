/**
 * Exchange-rate quotation: which way round the rate is written.
 *
 * The engine accepts the rate in either quote (see ExchangeRateQuote) and
 * reports break-even rates, cushions and sensitivity steps in the same quote,
 * so nothing here converts financial results. The only arithmetic is
 * re-writing a typed rate when the user flips how it is displayed.
 */

import type { ExchangeRateQuote } from "@/types/studio"
import { formatInputNumber, parseInputNumber } from "./format"

export const DEFAULT_QUOTE: ExchangeRateQuote = "source_per_target"

/** "1 {base} = rate {quoted}". */
export interface QuotePair {
  base: string
  quoted: string
}

export function quotePair(quote: ExchangeRateQuote, source: string, target: string): QuotePair {
  return quote === "source_per_target" ? { base: target, quoted: source } : { base: source, quoted: target }
}

/** "INR per USD". */
export function rateUnit(quote: ExchangeRateQuote, source: string, target: string): string {
  const { base, quoted } = quotePair(quote, source, target)
  return `${quoted} per ${base}`
}

/** "1 USD = 84 INR". */
export function rateSentence(quote: ExchangeRateQuote, source: string, target: string, rate: string): string {
  const { base, quoted } = quotePair(quote, source, target)
  return `1 ${base} = ${rate} ${quoted}`
}

/**
 * The way the rate moves against the seller (the source currency strengthening,
 * which makes source-currency costs dearer): "down" when the rate is source per
 * target, "up" when it is target per source. The engine's cushion is measured
 * in this direction.
 */
export function adverseDirection(quote: ExchangeRateQuote): "down" | "up" {
  return quote === "source_per_target" ? "down" : "up"
}

export function flipQuote(quote: ExchangeRateQuote): ExchangeRateQuote {
  return quote === "source_per_target" ? "target_per_source" : "source_per_target"
}

/**
 * Market convention for which currency is the base ("1 EUR = ... USD",
 * "1 USD = ... INR"): earlier in this list is the base. Unlisted codes rank last.
 */
const BASE_PRIORITY = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "CNY", "JPY", "INR"]

function priority(code: string): number {
  const index = BASE_PRIORITY.indexOf(code)
  return index === -1 ? BASE_PRIORITY.length : index
}

/** Whether "1 base = rate quoted" is the way the market writes this pair. */
export function isMarketDirection({ base, quoted }: QuotePair): boolean {
  return priority(base) <= priority(quoted)
}

/** The quote that writes the rate the way the market does for this pair. */
export function conventionalQuote(source: string, target: string): ExchangeRateQuote {
  return priority(target) <= priority(source) ? "source_per_target" : "target_per_source"
}

/**
 * The same rate written the other way round (1 / rate), for when the user flips
 * the quote. Uses the fewest significant digits whose reciprocal is within one
 * part in a billion of the typed rate, so results do not move and flipping back
 * gives the original ("84" -> "0.0119047619" -> "84"). Blank or unparseable text
 * is left as typed.
 */
export function invertRateText(text: string): string {
  const value = parseInputNumber(text)
  if (value === null || value <= 0) return text
  const exact = 1 / value
  let inverted = exact
  for (let digits = 2; digits <= 15; digits++) {
    const candidate = Number(exact.toPrecision(digits))
    if (Math.abs(1 / candidate - value) / value < 1e-9) {
      inverted = candidate
      break
    }
  }
  return formatInputNumber(inverted.toFixed(15), "rate") // toFixed: never exponent notation
}
